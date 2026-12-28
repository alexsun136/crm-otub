import type { SupabaseClient } from "@supabase/supabase-js";
import type { z } from "zod";
import type { Database } from "@/integrations/supabase/types";
import { friendlyError } from "./crm-rules";
import { requireAdmin } from "./crm.server";
import { isCompletePng, type TemplateImage } from "./docx-template";
import {
  facsimileAllowed,
  facsimileKindNames,
  facsimileKinds,
  facsimileMaxSize,
  facsimileProblem,
  type FacsimileKind,
  type OrganizationSource,
  type accountSchema,
  type licenseSchema,
  type organizationSchema,
} from "./organization";

type Db = SupabaseClient<Database>;
function fail(error: { message?: string; code?: string }, scope: string): never {
  console.error(`[crm] ${scope} failed`, error.message);
  throw new Error(friendlyError(error));
}
// Licence copies share the private documents bucket, which has no storage policies: only this server code reaches it.
const bucket = "crm-documents";

/** Values for documents. Uses the service role, so call it only after the caller's access to the document is confirmed. */
export async function readOrganizationSource(): Promise<OrganizationSource> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const [organization, accounts, licenses] = await Promise.all([
    supabaseAdmin
      .from("organization")
      .select(
        "full_name,short_name,inn,kpp,ogrn,legal_address,actual_address,postal_address,phone,email,website,director_position,director_name,director_position_genitive,director_genitive,acts_on_basis",
      )
      .maybeSingle(),
    supabaseAdmin
      .from("organization_accounts")
      .select("bank,bik,account,correspondent_account,is_primary,status")
      .order("created_at")
      .limit(100),
    supabaseAdmin
      .from("organization_licenses")
      .select("number,issued_on,authority,status,is_default")
      .order("created_at")
      .limit(200),
  ]);
  for (const result of [organization, accounts, licenses])
    if (result.error) fail(result.error, "organization read");
  return {
    organization: organization.data,
    accounts: accounts.data ?? [],
    licenses: licenses.data ?? [],
  };
}
export async function saveOrganizationRecord(
  db: Db,
  userId: string,
  data: z.output<typeof organizationSchema>,
) {
  await requireAdmin(db, userId);
  const result = await db
    .from("organization")
    .update({ ...data, updated_at: new Date().toISOString() })
    .eq("id", true)
    .select("id")
    .single();
  if (result.error) fail(result.error, "organization save");
  return { success: true };
}
export type AccountAction =
  { action: "save"; account: z.output<typeof accountSchema> } | { action: "delete"; id: string };
export async function organizationAccountAction(db: Db, userId: string, input: AccountAction) {
  await requireAdmin(db, userId);
  if (input.action === "delete") {
    const removed = await db
      .from("organization_accounts")
      .delete()
      .eq("id", input.id)
      .select("id")
      .single();
    if (removed.error) fail(removed.error, "account delete");
    return { id: removed.data.id };
  }
  const { id, ...fields } = input.account;
  // An archived account is not offered to documents, so it cannot stay the main one.
  const row = { ...fields, is_primary: fields.status === "active" && fields.is_primary };
  const result = id
    ? await db.from("organization_accounts").update(row).eq("id", id).select("id").single()
    : await db.from("organization_accounts").insert(row).select("id").single();
  if (result.error) fail(result.error, "account save");
  return { id: result.data.id };
}
export type LicenseAction =
  { action: "save"; license: z.output<typeof licenseSchema> } | { action: "delete"; id: string };
export async function organizationLicenseAction(db: Db, userId: string, input: LicenseAction) {
  await requireAdmin(db, userId);
  if (input.action === "delete") {
    const files = await db
      .from("organization_license_files")
      .select("path")
      .eq("license_id", input.id);
    if (files.error) fail(files.error, "license files read");
    const removed = await db
      .from("organization_licenses")
      .delete()
      .eq("id", input.id)
      .select("id")
      .single();
    if (removed.error) fail(removed.error, "license delete");
    if (files.data.length) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      await supabaseAdmin.storage.from(bucket).remove(files.data.map((file) => file.path));
    }
    return { id: removed.data.id };
  }
  const { id, ...fields } = input.license;
  const result = id
    ? await db.from("organization_licenses").update(fields).eq("id", id).select("id").single()
    : await db.from("organization_licenses").insert(fields).select("id").single();
  if (result.error) fail(result.error, "license save");
  return { id: result.data.id };
}
export async function storeLicenseFile(db: Db, userId: string, licenseId: string, file: File) {
  await requireAdmin(db, userId);
  const license = await db.from("organization_licenses").select("id").eq("id", licenseId).single();
  if (license.error) throw new Error("Лицензия не найдена");
  const author = await db.from("profiles").select("display_name").eq("id", userId).maybeSingle();
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const path = `licenses/${licenseId}/${crypto.randomUUID()}`;
  const uploaded = await supabaseAdmin.storage
    .from(bucket)
    .upload(path, file, { contentType: file.type || "application/octet-stream" });
  if (uploaded.error) {
    console.error("[crm] license file upload failed", uploaded.error.message);
    throw new Error("Не удалось загрузить файл. Повторите попытку.");
  }
  const saved = await db
    .from("organization_license_files")
    .insert({
      license_id: licenseId,
      name: file.name.trim().slice(0, 250) || "Файл",
      path,
      size: file.size,
      mime: file.type,
      uploaded_by: userId,
      uploaded_by_name: author.data?.display_name ?? "",
    })
    .select("id")
    .single();
  if (saved.error) {
    await supabaseAdmin.storage.from(bucket).remove([path]);
    fail(saved.error, "license file save");
  }
  return saved.data;
}
export async function licenseFileAction(
  db: Db,
  userId: string,
  action: "url" | "delete",
  id: string,
) {
  await requireAdmin(db, userId);
  const file = await db
    .from("organization_license_files")
    .select("id,name,path")
    .eq("id", id)
    .single();
  if (file.error) throw new Error("Файл не найден");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  if (action === "url") {
    const signed = await supabaseAdmin.storage.from(bucket).createSignedUrl(file.data.path, 60);
    if (signed.error) {
      console.error("[crm] license file link failed", signed.error.message);
      throw new Error("Не удалось открыть файл. Повторите попытку.");
    }
    return { url: signed.data.signedUrl, name: file.data.name };
  }
  const removed = await db
    .from("organization_license_files")
    .delete()
    .eq("id", id)
    .select("id")
    .single();
  if (removed.error) fail(removed.error, "license file delete");
  await supabaseAdmin.storage.from(bucket).remove([file.data.path]);
  return { url: null, name: "" };
}

/** The signature and stamp are given only to an employee an administrator allowed; the row is read as the caller, so a blocked employee gets nothing. */
export async function requireFacsimile(
  db: Db,
  userId: string,
  message = "У вас нет права формировать документы с подписью и печатью. Его выдаёт администратор в разделе «Сотрудники».",
) {
  const row = await db
    .from("user_roles")
    .select("role,facsimile")
    .eq("user_id", userId)
    .maybeSingle();
  if (row.error || !facsimileAllowed(row.data)) throw new Error(message);
}
// Which pictures the template asks for. Service role: call only after requireFacsimile and after the document row was read as the caller.
async function facsimileFiles(templateVariables: string[]) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const card = await supabaseAdmin
    .from("organization")
    .select("signature_path,stamp_path,signature_width_mm,stamp_width_mm")
    .maybeSingle();
  if (card.error) fail(card.error, "facsimile read");
  const problem = facsimileProblem(templateVariables, {
    signature: !!card.data?.signature_path,
    stamp: !!card.data?.stamp_path,
  });
  if (problem) throw new Error(problem);
  const files = facsimileKindNames
    .filter((kind) => templateVariables.includes(facsimileKinds[kind].variable))
    .map((kind) => ({
      key: facsimileKinds[kind].variable,
      path: card.data?.[facsimileKinds[kind].path] ?? "",
      widthMm: card.data?.[facsimileKinds[kind].width] ?? 40,
      rise: facsimileKinds[kind].rise,
    }));
  return { supabaseAdmin, files };
}
/** The pictures that go into a generated file. */
export async function facsimileImages(
  db: Db,
  userId: string,
  templateVariables: string[],
): Promise<TemplateImage[]> {
  await requireFacsimile(db, userId);
  const { supabaseAdmin, files } = await facsimileFiles(templateVariables);
  return Promise.all(
    files.map(async (file) => {
      const stored = await supabaseAdmin.storage.from(bucket).download(file.path);
      if (stored.error) {
        console.error("[crm] facsimile download failed", stored.error.message);
        throw new Error("Не удалось прочитать изображение подписи или печати. Повторите попытку.");
      }
      return {
        key: file.key,
        data: new Uint8Array(await stored.data.arrayBuffer()),
        widthMm: file.widthMm,
        rise: file.rise,
      };
    }),
  );
}
/** Short-lived links to the same pictures for the preview in the browser. */
export async function facsimileLinks(db: Db, userId: string, templateVariables: string[]) {
  await requireFacsimile(db, userId);
  const { supabaseAdmin, files } = await facsimileFiles(templateVariables);
  return Promise.all(
    files.map(async (file) => {
      const signed = await supabaseAdmin.storage.from(bucket).createSignedUrl(file.path, 60);
      if (signed.error) {
        console.error("[crm] facsimile link failed", signed.error.message);
        throw new Error("Не удалось открыть изображение подписи или печати. Повторите попытку.");
      }
      return { key: file.key, url: signed.data.signedUrl, widthMm: file.widthMm, rise: file.rise };
    }),
  );
}
export async function storeFacsimile(db: Db, userId: string, kind: FacsimileKind, file: File) {
  await requireAdmin(db, userId);
  if (file.size > facsimileMaxSize) throw new Error("Изображение больше 2 МБ");
  const data = new Uint8Array(await file.arrayBuffer());
  if (!isCompletePng(data))
    throw new Error(
      "Файл не читается как изображение PNG. Загрузите PNG, лучше с прозрачным фоном.",
    );
  const column = facsimileKinds[kind].path;
  const current = await db
    .from("organization")
    .select("signature_path,stamp_path")
    .eq("id", true)
    .single();
  if (current.error) fail(current.error, "facsimile card read");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const path = `facsimile/${kind}-${crypto.randomUUID()}.png`;
  const uploaded = await supabaseAdmin.storage
    .from(bucket)
    .upload(path, data, { contentType: "image/png" });
  if (uploaded.error) {
    console.error("[crm] facsimile upload failed", uploaded.error.message);
    throw new Error("Не удалось загрузить изображение. Повторите попытку.");
  }
  const saved = await db
    .from("organization")
    .update(kind === "signature" ? { signature_path: path } : { stamp_path: path })
    .eq("id", true)
    .select("id")
    .single();
  if (saved.error) {
    await supabaseAdmin.storage.from(bucket).remove([path]);
    fail(saved.error, "facsimile save");
  }
  // Issued files keep their own copy of the picture, so the replaced one is not needed any more.
  const old = current.data[column];
  if (old.startsWith("facsimile/")) await supabaseAdmin.storage.from(bucket).remove([old]);
  return { success: true };
}
export type FacsimileAction =
  | { action: "url" | "delete"; kind: FacsimileKind }
  | { action: "width"; kind: FacsimileKind; width: number };
export async function facsimileAction(db: Db, userId: string, input: FacsimileAction) {
  await requireAdmin(db, userId);
  const kind = input.kind;
  const column = facsimileKinds[kind].path;
  if (input.action === "width") {
    const saved = await db
      .from("organization")
      .update(
        kind === "signature"
          ? { signature_width_mm: input.width }
          : { stamp_width_mm: input.width },
      )
      .eq("id", true)
      .select("id")
      .single();
    if (saved.error) fail(saved.error, "facsimile width");
    return { url: null as string | null };
  }
  const card = await db
    .from("organization")
    .select("signature_path,stamp_path")
    .eq("id", true)
    .single();
  if (card.error) fail(card.error, "facsimile card read");
  const path = card.data[column];
  if (!path.startsWith("facsimile/")) throw new Error("Изображение не загружено");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  if (input.action === "url") {
    const signed = await supabaseAdmin.storage.from(bucket).createSignedUrl(path, 300);
    if (signed.error) {
      console.error("[crm] facsimile link failed", signed.error.message);
      throw new Error("Не удалось открыть изображение. Повторите попытку.");
    }
    return { url: signed.data.signedUrl as string | null };
  }
  const cleared = await db
    .from("organization")
    .update(kind === "signature" ? { signature_path: "" } : { stamp_path: "" })
    .eq("id", true)
    .select("id")
    .single();
  if (cleared.error) fail(cleared.error, "facsimile delete");
  await supabaseAdmin.storage.from(bucket).remove([path]);
  return { url: null as string | null };
}
