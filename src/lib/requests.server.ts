import { callerRole, documentBucket, fail, type Db } from "./crm.server";
import { canAccess } from "./crm-rules";
import type { MethodistRequest, Request, RequestInput } from "./requests";

type RegisterInput = { id: string; reg_number: string; reg_year: number };

async function contractForRequest(db: Db, documentId: string) {
  const doc = await db
    .from("documents")
    .select("id,kind,status,owner_id,demo,contract_type")
    .eq("id", documentId)
    .single();
  if (doc.error || !["Договор", "Контракт"].includes(doc.data.kind))
    throw new Error("Договор или контракт не найден или у вас нет к нему доступа");
  if (doc.data.demo) throw new Error("Демонстрационные записи доступны только для просмотра");
  return doc.data;
}

/** Создание/правка черновика заявки. Названия, цены и сумму считает база (contract_positions). */
export async function saveRequest(db: Db, userId: string, data: RequestInput) {
  const doc = await contractForRequest(db, data.document_id);
  if (!canAccess(doc.owner_id, userId, await callerRole(db, userId)))
    throw new Error("Заявки ведёт ответственный менеджер, руководитель или администратор");
  if (data.id) {
    const current = await db
      .from("requests")
      .select("status,document_id")
      .eq("id", data.id)
      .single();
    if (current.error) throw new Error("Заявка не найдена или у вас нет к ней доступа");
    if (current.data.status !== "draft")
      throw new Error("Заявка уже отправлена: состав и количество меняются только в черновике");
    if (current.data.document_id !== data.document_id)
      throw new Error("Заявка относится к другому договору");
  } else {
    const required = doc.kind === "Контракт" ? "Действует" : "Подписан";
    if (doc.status !== required)
      throw new Error(
        doc.kind === "Контракт"
          ? "Заявка создаётся только по контракту в статусе «Действует»"
          : "Заявка создаётся только по договору в статусе «Подписан»",
      );
  }
  const fields = {
    item_id: data.item_id,
    learners_count: data.learners_count,
    desired_start: data.desired_start ?? null,
    comment: data.comment ?? "",
    invoice_id: data.invoice_id ?? null,
  };
  const result = data.id
    ? await db
        .from("requests")
        .update({ ...fields, updated_at: new Date().toISOString() })
        .eq("id", data.id)
        .eq("document_id", data.document_id)
        .select("id")
        .single()
    : await db
        .from("requests")
        .insert({ ...fields, document_id: data.document_id, status: "draft", created_by: userId })
        .select("id")
        .single();
  if (result.error) fail(result.error, "request save");
  const requestId = result.data.id;
  const removed = await db.from("request_services").delete().eq("request_id", requestId);
  if (removed.error) fail(removed.error, "request services clear");
  if (data.services.length) {
    const added = await db.from("request_services").insert(
      data.services.map((service) => ({
        request_id: requestId,
        item_id: service.item_id,
        quantity: service.quantity,
      })),
    );
    if (added.error) fail(added.error, "request services save");
  }
  const fresh = await db.from("requests").select("*").eq("id", requestId).single();
  if (fresh.error) fail(fresh.error, "request reload");
  return fresh.data as Request;
}

/** Перевод заявки в submitted (скан проверяет база) или cancelled. */
export async function setRequestStatus(db: Db, id: string, status: "submitted" | "cancelled") {
  const result = await db
    .from("requests")
    .update({ status, updated_at: new Date().toISOString() })
    .eq("id", id)
    .select("*")
    .single();
  if (result.error) fail(result.error, "request status");
  return result.data as Request;
}

export async function deleteRequest(db: Db, id: string) {
  const current = await db.from("requests").select("status").eq("id", id).single();
  if (current.error) throw new Error("Заявка не найдена или у вас нет к ней доступа");
  if (current.data.status !== "draft") throw new Error("Удалить можно только черновик заявки");
  const removed = await db.from("requests").delete().eq("id", id).select("id").single();
  if (removed.error) fail(removed.error, "request delete");
  return { id: removed.data.id };
}

/** Регистрация методистом (или руководителем/админом): только из submitted, с reg-номером и годом. */
export async function registerRequest(db: Db, data: RegisterInput) {
  const result = await db.rpc("register_request", {
    p_id: data.id,
    p_reg_number: data.reg_number,
    p_reg_year: data.reg_year,
  });
  if (result.error) fail(result.error, "request register");
  return (result.data ?? [])[0] ?? null;
}

/** Окно методиста: все заявки без цен (компания, программа, количество, статус, скан). */
export async function methodistRequests(db: Db): Promise<MethodistRequest[]> {
  const result = await db.rpc("methodist_requests");
  if (result.error) fail(result.error, "methodist requests");
  return (result.data ?? []) as MethodistRequest[];
}

/** Ссылка на скан заявки: владелец/бухгалтер через RLS, методист — через сервисную роль после проверки роли. */
export async function requestScanLink(db: Db, userId: string, fileId: string) {
  const role = await callerRole(db, userId);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const reader = role === "methodist" ? supabaseAdmin : db;
  const file = await reader
    .from("contract_files")
    .select("name,path,request_id")
    .eq("id", fileId)
    .single();
  if (file.error || !file.data.request_id)
    throw new Error("Скан заявки не найден или у вас нет к нему доступа");
  const signed = await supabaseAdmin.storage
    .from(documentBucket)
    .createSignedUrl(file.data.path, 60);
  if (signed.error) {
    console.error("[crm] request scan link failed", signed.error.message);
    throw new Error("Не удалось открыть файл. Повторите попытку.");
  }
  return { url: signed.data.signedUrl, name: file.data.name };
}
