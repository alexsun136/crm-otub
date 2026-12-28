// Contracts: the data a contract file is filled with, supplementary agreements, invoices and uploaded files.
// Rows are read and written through the caller's session (row rules decide); only the stored files go through the service role.
import type { z } from "zod";
import type { Database, Json } from "@/integrations/supabase/types";
import { callerRole, documentBucket, fail, storeGeneratedFile, type Db } from "./crm.server";
import {
  addendumValues,
  defaultFileNames,
  missingContractData,
  type AddendumItem,
  type ContractFileKind,
  type ContractSource,
  type addendumSchema,
  type contractFlowSchema,
  type invoiceSchema,
} from "./contract";
import { canAccess, lineSchema, managesContractFiles, managesInvoices } from "./crm-rules";
import type { OrganizationSource } from "./organization";
import { missingMessage } from "./proposal";

type DocumentRow = Database["public"]["Tables"]["documents"]["Row"];
export async function readContractSource(
  db: Db,
  doc: DocumentRow,
  organization: OrganizationSource | null,
): Promise<ContractSource> {
  const [client, employee, link, contact, proposal] = await Promise.all([
    db
      .from("clients")
      .select(
        "type,name,short_name,person_name,name_genitive,inn,kpp,ogrn,address,actual_address,postal_address,bank,account,correspondent_account,bik,phones,email,general_director,director_genitive,director_position,director_position_genitive,acts_on_basis,poa_number,poa_date,passport_series,passport_number,passport_issued_by,passport_issue_date,passport_department_code,birth_date",
      )
      .eq("id", doc.client_id)
      .maybeSingle(),
    db
      .from("employees")
      .select("name,job_title,phone,email")
      .eq("id", doc.employee_id)
      .maybeSingle(),
    doc.contact_id
      ? db
          .from("client_contacts")
          .select("position")
          .eq("client_id", doc.client_id)
          .eq("contact_id", doc.contact_id)
          .maybeSingle()
      : null,
    doc.contact_id
      ? db.from("contacts").select("name,phone,email").eq("id", doc.contact_id).maybeSingle()
      : null,
    doc.proposal_id
      ? db.from("documents").select("number,date").eq("id", doc.proposal_id).maybeSingle()
      : null,
  ]);
  const lines = lineSchema.array().safeParse(doc.items);
  return {
    number: doc.number,
    date: doc.date,
    vat: doc.vat_text,
    paymentTerms: doc.payment_terms,
    comment: doc.comment,
    contractType: doc.contract_type,
    lines: lines.success ? lines.data : [],
    client: client.data ?? null,
    contact: contact?.data ? { ...contact.data, position: link?.data?.position ?? "" } : null,
    manager: employee.data ?? null,
    organization,
    proposal: proposal?.data ?? null,
  };
}
async function contractRow(db: Db, id: string) {
  const doc = await db.from("documents").select("*").eq("id", id).single();
  if (doc.error || !["Договор", "Контракт"].includes(doc.data.kind))
    throw new Error("Договор не найден или у вас нет к нему доступа");
  if (doc.data.demo) throw new Error("Демонстрационные записи доступны только для просмотра");
  return doc.data;
}
const ownPath = (documentId: string, path: string) =>
  path.startsWith(`contracts/${documentId}/`) || path.startsWith(`files/${documentId}/`);
async function removeStored(paths: string[]) {
  if (!paths.length) return;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const removed = await supabaseAdmin.storage.from(documentBucket).remove(paths);
  if (removed.error) console.error("[crm] stored file cleanup failed", removed.error.message);
}
const employeeName = async (db: Db, userId: string) =>
  (await db.from("employees").select("name").eq("user_id", userId).maybeSingle()).data?.name ?? "";

/** Позиции соглашения: новая получает свежий item_id, изменение ссылается на известную позицию
 *  и несёт только новую цену и/или добавленное количество. Известные id — позиции договора и всех его соглашений. */
async function normalizeAddendumItems(
  db: Db,
  doc: DocumentRow,
  items: AddendumItem[],
  excludeId?: string,
) {
  const known = new Set<string>();
  const base = lineSchema.array().safeParse(doc.items);
  if (base.success) for (const line of base.data) if (line.item_id) known.add(line.item_id);
  // Свои позиции соглашения исключаем: его новая позиция при повторном сохранении остаётся новой и сохраняет item_id.
  const others = await db.from("contract_addenda").select("id,items").eq("document_id", doc.id);
  for (const row of others.data ?? []) {
    if (excludeId && row.id === excludeId) continue;
    for (const it of Array.isArray(row.items) ? row.items : [])
      if (it && typeof (it as { item_id?: unknown }).item_id === "string")
        known.add((it as { item_id: string }).item_id);
  }
  return items.map((item): Record<string, Json> => {
    if (item.item_id && known.has(item.item_id)) {
      if (item.price === null && item.quantity <= 0)
        throw new Error("Изменение позиции должно содержать новую цену или добавленное количество");
      const change: Record<string, Json> = { item_id: item.item_id };
      if (item.price !== null) change["price"] = item.price;
      if (item.quantity > 0) change["quantity"] = item.quantity;
      return change;
    }
    if (!item.name.trim())
      throw new Error("У новой позиции соглашения укажите наименование услуги");
    const fresh: Record<string, Json> = {
      item_id: item.item_id ?? crypto.randomUUID(),
      name: item.name,
      doc: item.doc,
      hours: item.hours,
      quantity: item.quantity,
      price: item.price ?? 0,
      unit: item.unit,
      currency: item.currency,
    };
    if (item.service_id) fresh["service_id"] = item.service_id;
    if (item.direction_id) {
      fresh["direction_id"] = item.direction_id;
      if (item.direction_name !== undefined) fresh["direction_name"] = item.direction_name;
      if (item.direction_order !== undefined) fresh["direction_order"] = item.direction_order;
    }
    if (item.service_order !== undefined) fresh["service_order"] = item.service_order;
    return fresh;
  });
}
export async function saveAddendum(db: Db, userId: string, data: z.output<typeof addendumSchema>) {
  const doc = await contractRow(db, data.document_id);
  if (data.template_id) {
    const template = await db
      .from("document_templates")
      .select("category,domains")
      .eq("id", data.template_id)
      .maybeSingle();
    if (
      template.error ||
      !template.data ||
      template.data.category !== "Допсоглашение" ||
      !template.data.domains.includes(doc.domain)
    )
      throw new Error("Шаблон не подходит для дополнительного соглашения");
  }
  if (data.id) {
    const current = await db
      .from("contract_addenda")
      .select("signed_at")
      .eq("id", data.id)
      .eq("document_id", doc.id)
      .single();
    if (current.error) throw new Error("Соглашение не найдено или у вас нет к нему доступа");
    if (current.data.signed_at)
      throw new Error("Подписанное соглашение нельзя изменить: создайте новое");
  }
  const fields = {
    date: data.date,
    changes: data.changes,
    total: data.total,
    template_id: data.template_id,
    items: await normalizeAddendumItems(db, doc, data.items, data.id),
  };
  const result = data.id
    ? await db
        .from("contract_addenda")
        .update(fields)
        .eq("id", data.id)
        .eq("document_id", doc.id)
        .select("id")
        .single()
    : await db
        .from("contract_addenda")
        .insert({ ...fields, document_id: doc.id, created_by: userId })
        .select("id")
        .single();
  if (result.error) fail(result.error, "addendum save");
  return result.data;
}
/** Подписание — отдельное действие: дата ставится один раз, после чего соглашение неизменно. */
export async function signAddendum(db: Db, userId: string, id: string, date: string) {
  const addendum = await db
    .from("contract_addenda")
    .select("document_id,signed_at")
    .eq("id", id)
    .single();
  if (addendum.error) throw new Error("Соглашение не найдено или у вас нет к нему доступа");
  if (addendum.data.signed_at) throw new Error("Соглашение уже подписано");
  const doc = await contractRow(db, addendum.data.document_id);
  if (!canAccess(doc.owner_id, userId, await callerRole(db, userId)))
    throw new Error(
      "Подписывать соглашение может ответственный менеджер, руководитель или администратор",
    );
  const result = await db
    .from("contract_addenda")
    .update({ signed_at: date, updated_at: new Date().toISOString() })
    .eq("id", id)
    .select("id,signed_at")
    .single();
  if (result.error) fail(result.error, "addendum sign");
  return result.data;
}
/** Позиции договора с учётом подписанных соглашений; права наследуются через RLS (SECURITY INVOKER). */
export async function contractPositions(db: Db, documentId: string) {
  const result = await db.rpc("contract_positions", { p_document_id: documentId });
  if (result.error) fail(result.error, "contract positions");
  return result.data ?? [];
}
/** Builds the next version of an agreement's Word file from its own template and the data of its contract. */
export async function generateAddendum(db: Db, userId: string, id: string, facsimile = false) {
  const addendum = await db.from("contract_addenda").select("*").eq("id", id).single();
  if (addendum.error)
    throw new Error("Дополнительное соглашение не найдено или у вас нет к нему доступа");
  const doc = await contractRow(db, addendum.data.document_id);
  // Чтение допсоглашения доступно и бухгалтеру, но файл формирует только владелец договора, руководитель или администратор.
  if (!canAccess(doc.owner_id, userId, await callerRole(db, userId)))
    throw new Error(
      "Формировать соглашение может ответственный менеджер, руководитель или администратор",
    );
  if (!addendum.data.template_id) throw new Error("Выберите шаблон дополнительного соглашения");
  const template = await db
    .from("document_templates")
    .select("*")
    .eq("id", addendum.data.template_id)
    .single();
  if (template.error || !template.data.file_path)
    throw new Error("Шаблон недоступен. Выберите другой шаблон.");
  if (template.data.status !== "active")
    throw new Error("Шаблон не активен. Выберите активный шаблон.");
  const { readOrganizationSource, facsimileImages } = await import("./organization.server");
  const source = await readContractSource(db, doc, await readOrganizationSource());
  const filled = addendumValues(source, {
    number: addendum.data.number,
    date: addendum.data.date,
    changes: addendum.data.changes,
    total: addendum.data.total === null ? null : Number(addendum.data.total),
    items: (Array.isArray(addendum.data.items) ? addendum.data.items : []) as AddendumItem[],
  });
  const missing = missingContractData(source, template.data.required_vars, filled);
  if (missing.length) throw new Error(missingMessage(missing, "дополнительное соглашение"));
  const images = facsimile ? await facsimileImages(db, userId, template.data.variables) : [];
  return storeGeneratedFile({
    template: template.data,
    ...filled,
    images,
    documentId: doc.id,
    addendumId: id,
    userId,
    fallback: `Доп. соглашение ${addendum.data.number} к договору ${doc.number}`,
    pattern: defaultFileNames["Допсоглашение"],
  });
}
export async function deleteAddendum(db: Db, id: string) {
  const current = await db.from("contract_addenda").select("signed_at").eq("id", id).single();
  if (current.error) throw new Error("Соглашение не найдено или у вас нет к нему доступа");
  if (current.data.signed_at)
    throw new Error("Подписанное соглашение нельзя удалить: создайте новое");
  const [uploads, generated] = await Promise.all([
    db.from("contract_files").select("path,document_id").eq("addendum_id", id),
    db.from("document_files").select("file_path,document_id").eq("addendum_id", id),
  ]);
  const removed = await db.from("contract_addenda").delete().eq("id", id).select("id").single();
  if (removed.error) fail(removed.error, "addendum delete");
  await removeStored([
    ...(uploads.data ?? [])
      .filter((file) => ownPath(file.document_id, file.path))
      .map((file) => file.path),
    ...(generated.data ?? [])
      .filter((file) => ownPath(file.document_id, file.file_path))
      .map((file) => file.file_path),
  ]);
  return removed.data;
}
/**
 * The document flow of a contract: paper or EDI. A paper contract stores no EDI details, so switching
 * back clears them; the row itself is read as the caller, so row rules decide who may change it.
 */
export async function saveContractFlow(db: Db, data: z.output<typeof contractFlowSchema>) {
  const doc = await contractRow(db, data.document_id);
  const edo = data.document_flow === "ЭДО";
  const result = await db
    .from("documents")
    .update({
      document_flow: data.document_flow,
      edo_operator: edo ? data.edo_operator : "",
      edo_identifier: edo ? data.edo_identifier : "",
    })
    .eq("id", doc.id)
    .select("document_flow,edo_operator,edo_identifier")
    .single();
  if (result.error) fail(result.error, "contract flow save");
  return result.data;
}

export async function saveInvoice(db: Db, userId: string, data: z.output<typeof invoiceSchema>) {
  const doc = await contractRow(db, data.document_id);
  const result = await db
    .from("contract_invoices")
    .insert({
      ...data,
      document_id: doc.id,
      created_by: userId,
      created_by_name: await employeeName(db, userId),
    })
    .select("id")
    .single();
  if (result.error) fail(result.error, "invoice save");
  return result.data;
}
export async function deleteInvoice(db: Db, id: string) {
  const files = await db.from("contract_files").select("path,document_id").eq("invoice_id", id);
  const removed = await db.from("contract_invoices").delete().eq("id", id).select("id").single();
  if (removed.error) fail(removed.error, "invoice delete");
  await removeStored(
    (files.data ?? [])
      .filter((file) => ownPath(file.document_id, file.path))
      .map((file) => file.path),
  );
  return removed.data;
}
export type ContractUpload = {
  documentId: string;
  addendumId: string | null;
  invoiceId: string | null;
  requestId?: string | null;
  kind: ContractFileKind;
  file: File;
};
export async function storeContractFile(db: Db, userId: string, input: ContractUpload) {
  const doc = await contractRow(db, input.documentId);
  if (input.kind === "purchase" && doc.kind !== "Контракт")
    throw new Error("Файлы закупки прикрепляются только к контракту");
  let addendumId = input.addendumId;
  let kind = input.kind;
  // Скан заявки принадлежит заявке этого договора; загружает владелец договора или руководитель/админ.
  if (input.requestId) {
    const request = await db
      .from("requests")
      .select("id")
      .eq("id", input.requestId)
      .eq("document_id", doc.id)
      .single();
    if (request.error) throw new Error("Заявка не найдена или у вас нет к ней доступа");
    addendumId = null;
  }
  // A file of an invoice follows that invoice, whatever the browser sent.
  if (input.invoiceId) {
    const invoice = await db
      .from("contract_invoices")
      .select("addendum_id")
      .eq("id", input.invoiceId)
      .eq("document_id", doc.id)
      .single();
    if (invoice.error) throw new Error("Счёт не найден");
    addendumId = invoice.data.addendum_id;
    kind = "invoice";
  }
  // Те же права, что в RLS: файл счёта добавляет бухгалтер или администратор, прочий файл — владелец договора или администратор.
  // Запись идёт сервисной ролью (0024), поэтому проверка здесь обязательна.
  const role = await callerRole(db, userId);
  if (input.invoiceId || kind === "invoice") {
    if (!managesInvoices(role))
      throw new Error("Файлы счёта добавляет бухгалтер или администратор");
  } else if (!managesContractFiles(doc.owner_id, userId, role))
    throw new Error(
      "Файлы договора загружает ответственный менеджер, руководитель или администратор",
    );
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const path = `contracts/${doc.id}/${crypto.randomUUID()}`;
  const uploaded = await supabaseAdmin.storage
    .from(documentBucket)
    .upload(path, input.file, { contentType: input.file.type || "application/octet-stream" });
  if (uploaded.error) {
    console.error("[crm] contract file upload failed", uploaded.error.message);
    throw new Error("Не удалось загрузить файл. Повторите попытку.");
  }
  // The row is written by the server only (no insert right for employees): its path is later trusted for signing and removal.
  const saved = await supabaseAdmin
    .from("contract_files")
    .insert({
      document_id: doc.id,
      addendum_id: addendumId,
      invoice_id: input.invoiceId,
      request_id: input.requestId ?? null,
      kind,
      name: input.file.name.trim().slice(0, 250) || "Файл",
      path,
      size: input.file.size,
      mime: input.file.type,
      uploaded_by: userId,
      uploaded_by_name: await employeeName(db, userId),
    })
    .select("id")
    .single();
  if (saved.error) {
    await removeStored([path]);
    fail(saved.error, "contract file save");
  }
  return saved.data;
}
export async function contractFileLink(db: Db, id: string) {
  const file = await db
    .from("contract_files")
    .select("name,path,document_id")
    .eq("id", id)
    .single();
  if (file.error || !ownPath(file.data.document_id, file.data.path))
    throw new Error("Файл не найден или у вас нет к нему доступа");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const signed = await supabaseAdmin.storage
    .from(documentBucket)
    .createSignedUrl(file.data.path, 60);
  if (signed.error) {
    console.error("[crm] contract file link failed", signed.error.message);
    throw new Error("Не удалось открыть файл. Повторите попытку.");
  }
  return { url: signed.data.signedUrl, name: file.data.name };
}
export async function deleteContractFile(db: Db, id: string) {
  const removed = await db
    .from("contract_files")
    .delete()
    .eq("id", id)
    .select("path,document_id")
    .single();
  if (removed.error) fail(removed.error, "contract file delete");
  if (ownPath(removed.data.document_id, removed.data.path)) await removeStored([removed.data.path]);
  return { id };
}
