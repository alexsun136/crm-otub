import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import type { z } from "zod";
import type {
  CrmData,
  DirectoryEntry,
  DirectoryKind,
  DuplicateMatch,
  Overview,
  Service,
  ServiceDirection,
} from "./crm-types";
import {
  accessClosed,
  canAccess,
  directoryBehaviorValues,
  directoryValueByBehavior,
  duplicateClients,
  friendlyError,
  loadFailed,
  todayDate,
  type DuplicateProbe,
  type clientSchema,
  type contactActionSchema,
} from "./crm-rules";
import { shortPersonName } from "./declension";
import { lineSchema } from "./crm-rules";
import { fillDocx, fillFileName, inspectTemplate, type TemplateImage } from "./docx-template";
import {
  defaultFileName,
  missingMessage,
  missingProposalData,
  proposalValues,
  type ProposalSource,
} from "./proposal";
import {
  contractValues,
  defaultFileNames,
  missingContractData,
  type TemplateCategory,
} from "./contract";

const demoDirectorySeed: ReadonlyArray<readonly [DirectoryKind, string, number, string | null]> = [
  ["client_status", "Новый", 10, null],
  ["client_status", "В работе", 20, null],
  ["client_status", "Активный", 30, "active"],
  ["client_status", "Неактивный", 40, null],
  ["deal_stage", "Новая заявка", 10, null],
  ["deal_stage", "Переговоры", 20, null],
  ["deal_stage", "Предложение", 30, null],
  ["deal_stage", "Договор", 40, null],
  ["deal_stage", "Успешно", 50, "won"],
  ["deal_stage", "Отказ", 60, "lost"],
  ["task_status", "Новая", 10, null],
  ["task_status", "В работе", 20, null],
  ["task_status", "Выполнена", 30, "completed"],
  ["document_status", "Черновик", 10, null],
  ["document_status", "Подготовлено", 20, null],
  ["document_status", "Отправлено клиенту", 30, null],
  ["document_status", "Согласовано", 40, null],
  ["document_status", "Отклонено", 50, null],
  ["client_source", "Сайт", 10, null],
  ["client_source", "Входящий звонок", 20, null],
  ["client_source", "Рекомендация", 30, null],
  ["client_source", "Выставка", 40, null],
  ["client_source", "Другое", 50, null],
];
const demoDirectories: DirectoryEntry[] = demoDirectorySeed.map(
  ([kind, value, position, behavior], index) => ({
    id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
    kind,
    value,
    position,
    behavior,
  }),
);

const demoStamp = "2026-01-12T09:00:00.000Z";
const demoDirectionId = (index: number) =>
  `00000000-0000-4000-9000-${String(index).padStart(12, "0")}`;
const demoServiceDirections: ServiceDirection[] = ["Обучение", "Охрана труда", "Экология"].map(
  (name, index) => ({
    id: demoDirectionId(index + 1),
    number: index + 1,
    name,
    description: "",
    status: "active",
    parent_id: null,
    training: index === 0,
    created_at: demoStamp,
    updated_at: demoStamp,
  }),
);
const demoServiceSeed: ReadonlyArray<
  readonly [number, "training" | "other", string, number, number | null, string[]]
> = [
  [
    1,
    "training",
    "Обучение по охране труда (программа А)",
    2500,
    16,
    ["Протокол проверки знания требований ОТ"],
  ],
  [
    1,
    "training",
    "Пожарная безопасность для руководителей",
    3500,
    72,
    ["Удостоверение о повышении квалификации"],
  ],
  [2, "other", "Оценка профессиональных рисков", 30000, null, []],
  [3, "other", "Разработка паспорта отходов", 12000, null, []],
];
const demoServices: Service[] = demoServiceSeed.map(
  ([direction, kind, name, price, hours, issued], index) => ({
    id: `00000000-0000-4000-a000-${String(index + 1).padStart(12, "0")}`,
    number: index + 1,
    direction_id: demoDirectionId(direction),
    kind,
    name,
    description: "",
    price,
    currency: "Рубль",
    unit: kind === "training" ? "Человек" : "Услуга",
    hours,
    issued_documents: issued,
    characteristics: [],
    status: "active",
    created_at: demoStamp,
    updated_at: demoStamp,
  }),
);

export async function requireAdmin(db: SupabaseClient<Database>, userId: string) {
  const r = await db.rpc("has_role", { _user_id: userId, _role: "admin" });
  if (r.error || r.data !== true) throw new Error("Это действие доступно только администратору");
}
/** Роль вызывающего сотрудника: свою строку user_roles он читает сам (политика roles_read). При ошибке чтения — отказ, а не роль по умолчанию. */
export async function callerRole(db: Db, userId: string): Promise<string> {
  const r = await db.from("user_roles").select("role").eq("user_id", userId).maybeSingle();
  if (r.error) fail(r.error, "role read");
  return r.data?.role ?? "manager";
}
export async function requireDirectoryValue(
  db: SupabaseClient<Database>,
  kind: DirectoryKind,
  value: string,
  allowBlank = false,
) {
  if (allowBlank && !value) return;
  const result = await db
    .from("directories")
    .select("id")
    .eq("kind", kind)
    .eq("value", value)
    .maybeSingle();
  if (result.error) {
    console.error("[crm] directory validation failed", result.error.message);
    throw new Error(friendlyError(result.error));
  }
  if (!result.data) throw new Error("Выбранное значение отсутствует в справочнике");
}
export function publicClient() {
  const url = process.env["SUPABASE_URL"];
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key) throw new Error("Хранилище недоступно");
  return createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input, init) => {
        const h = new Headers(init?.headers);
        if (key.startsWith("sb_") && h.get("Authorization") === `Bearer ${key}`)
          h.delete("Authorization");
        h.set("apikey", key);
        return fetch(input, { ...init, headers: h });
      },
    },
  });
}
function makeDemoOverview(
  clients: CrmData["clients"],
  deals: CrmData["deals"],
  tasks: CrmData["tasks"],
  documents: CrmData["documents"],
): Overview {
  const activeStatus = directoryValueByBehavior(
    demoDirectories,
    "client_status",
    "active",
    "Активный",
  );
  const closedStages = directoryBehaviorValues(demoDirectories, "deal_stage", ["won", "lost"]);
  const completedStatus = directoryValueByBehavior(
    demoDirectories,
    "task_status",
    "completed",
    "Выполнена",
  );
  const openDeals = deals.filter((deal) => !closedStages.includes(deal.stage));
  const openTasks = tasks.filter((task) => task.status !== completedStatus);
  const today = todayDate();
  return {
    active_clients: clients.filter((client) => client.status === activeStatus).length,
    open_deals: openDeals.length,
    open_amount: openDeals.reduce((sum, deal) => sum + deal.amount, 0),
    today_tasks: openTasks.filter((task) => task.due_date === today).length,
    overdue_tasks: openTasks.filter((task) => task.due_date < today).length,
    clients_count: clients.length,
    documents_count: documents.length,
  };
}

export async function readCrm(
  db: SupabaseClient<Database>,
  userId: string | null,
): Promise<CrmData> {
  // A blocked employee may still hold a valid token: stop here so the browser ends that session.
  if (userId) {
    const active = await db.rpc("crm_is_active");
    if (active.error || active.data !== true) throw new Error(accessClosed);
  }
  const directoriesRequest = userId
    ? db.from("directories").select("*").order("position").limit(500)
    : null;
  const overviewRequest = userId ? db.rpc("crm_overview") : null;
  const catalogRequest = userId
    ? Promise.all([
        db.from("service_directions").select("*").order("number").limit(500),
        db.from("services").select("*").order("name").limit(2000),
      ])
    : null;
  const filesRequest = userId
    ? db.from("client_files").select("*").order("created_at", { ascending: false }).limit(1000)
    : null;
  const templatesRequest = userId
    ? Promise.all([
        db.from("document_templates").select("*").order("name").limit(300),
        db
          .from("document_files")
          .select(
            "id,document_id,addendum_id,version,template_id,template_name,template_version,file_path,file_name,facsimile,created_by,created_at",
          )
          .order("version", { ascending: false })
          .limit(3000),
      ])
    : null;
  const contractRequest = userId
    ? Promise.all([
        db.from("contract_addenda").select("*").order("number").limit(2000),
        db.from("contract_invoices").select("*").order("date", { ascending: false }).limit(3000),
        db.from("contract_files").select("*").order("created_at", { ascending: false }).limit(5000),
        db.from("requests").select("*").order("created_at", { ascending: false }).limit(3000),
        db.from("request_services").select("*").limit(10000),
      ])
    : null;
  // Row rules return these only to an administrator; everyone else gets an empty card.
  const organizationRequest = userId
    ? Promise.all([
        db.from("organization").select("*").maybeSingle(),
        db.from("organization_accounts").select("*").order("created_at").limit(100),
        db.from("organization_licenses").select("*").order("created_at").limit(200),
        db.from("organization_license_files").select("*").order("created_at").limit(1000),
      ])
    : null;
  const [clients, deals, tasks, documents, employees, contacts, interactions, clientContacts] =
    await Promise.all([
      db.from("clients").select("*").order("updated_at", { ascending: false }).limit(500),
      db.from("deals").select("*").order("updated_at", { ascending: false }).limit(500),
      db.from("tasks").select("*").order("due_date").limit(500),
      db.from("documents").select("*").order("updated_at", { ascending: false }).limit(500),
      db.from("employees").select("*").order("name").limit(200),
      db.from("contacts").select("*").order("created_at", { ascending: false }).limit(500),
      db.from("interactions").select("*").order("created_at", { ascending: false }).limit(500),
      db.from("client_contacts").select("*").order("created_at").limit(2000),
    ]);
  const files = filesRequest ? await filesRequest : { data: [], error: null };
  const directories = directoriesRequest
    ? await directoriesRequest
    : { data: demoDirectories, error: null };
  const overview = overviewRequest
    ? await overviewRequest
    : {
        data: makeDemoOverview(
          clients.data ?? [],
          deals.data ?? [],
          tasks.data ?? [],
          documents.data ?? [],
        ),
        error: null,
      };
  const [serviceDirections, services] = catalogRequest
    ? await catalogRequest
    : [
        { data: demoServiceDirections, error: null },
        { data: demoServices, error: null },
      ];
  const [templates, documentFiles] = templatesRequest
    ? await templatesRequest
    : [
        { data: [], error: null },
        { data: [], error: null },
      ];
  const [addenda, invoices, contractFiles, requests, requestServices] = contractRequest
    ? await contractRequest
    : [
        { data: [], error: null },
        { data: [], error: null },
        { data: [], error: null },
        { data: [], error: null },
        { data: [], error: null },
      ];
  const [organization, organizationAccounts, organizationLicenses, licenseFiles] =
    organizationRequest
      ? await organizationRequest
      : [
          { data: null, error: null },
          { data: [], error: null },
          { data: [], error: null },
          { data: [], error: null },
        ];
  for (const result of [
    clients,
    deals,
    tasks,
    documents,
    employees,
    contacts,
    interactions,
    clientContacts,
    files,
    directories,
    overview,
    serviceDirections,
    services,
    templates,
    documentFiles,
    addenda,
    invoices,
    contractFiles,
    requests,
    requestServices,
    organization,
    organizationAccounts,
    organizationLicenses,
    licenseFiles,
  ])
    if (result.error) {
      console.error("[crm] load failed", result.error.message);
      throw new Error(friendlyError(result.error, loadFailed));
    }
  let profile = null;
  let roles: CrmData["roles"] = [];
  if (userId) {
    const [p, r] = await Promise.all([
      db.from("profiles").select("*").eq("id", userId).single(),
      db.from("user_roles").select("user_id,role,facsimile").limit(200),
    ]);
    if (p.error) {
      console.error("[crm] profile load failed", p.error.message);
      throw new Error(friendlyError(p.error, loadFailed));
    }
    profile = p.data;
    roles = r.data ?? [];
  }
  return {
    clients: clients.data ?? [],
    deals: deals.data ?? [],
    tasks: tasks.data ?? [],
    documents: documents.data ?? [],
    employees: employees.data ?? [],
    contacts: contacts.data ?? [],
    clientContacts: clientContacts.data ?? [],
    files: files.data ?? [],
    interactions: interactions.data ?? [],
    directories: directories.data ?? [],
    serviceDirections: serviceDirections.data ?? [],
    services: services.data ?? [],
    templates: templates.data ?? [],
    documentFiles: documentFiles.data ?? [],
    addenda: addenda.data ?? [],
    invoices: invoices.data ?? [],
    contractFiles: contractFiles.data ?? [],
    requests: (requests.data ?? []) as import("./requests").Request[],
    requestServices: (requestServices.data ?? []) as import("./requests").RequestService[],
    organization: organization.data ?? null,
    organizationAccounts: organizationAccounts.data ?? [],
    organizationLicenses: organizationLicenses.data ?? [],
    licenseFiles: licenseFiles.data ?? [],
    overview: overview.data as Overview,
    profile,
    roles,
    userId,
  };
}

export type Db = SupabaseClient<Database>;
export function fail(error: { message?: string; code?: string }, scope: string): never {
  console.error(`[crm] ${scope} failed`, error.message);
  throw new Error(friendlyError(error));
}

export async function saveClientRecord(
  db: Db,
  userId: string,
  data: z.output<typeof clientSchema>,
) {
  const employee = await db.from("employees").select("user_id").eq("id", data.employee_id).single();
  if (employee.error) throw new Error("Ответственный сотрудник недоступен");
  await Promise.all([
    requireDirectoryValue(db, "client_status", data.status),
    requireDirectoryValue(db, "client_source", data.source, true),
  ]);
  const { id, ...fields } = data;
  const row: Database["public"]["Tables"]["clients"]["Insert"] = {
    ...fields,
    short_name:
      fields.short_name || (fields.type === "Физическое лицо" ? shortPersonName(fields.name) : ""),
    phone: fields.phones[0] ?? "",
    owner_id: employee.data.user_id ?? userId,
    demo: false,
    updated_at: new Date().toISOString(),
  };
  const result = id
    ? await db.from("clients").update(row).eq("id", id).select("id").single()
    : await db.from("clients").insert(row).select("id").single();
  if (result.error) fail(result.error, "client save");
  return result.data;
}

/** Looks through every employee's clients, so a manager is warned about a card they cannot open. */
export async function findDuplicates(db: Db, probe: DuplicateProbe): Promise<DuplicateMatch[]> {
  // The search below bypasses row rules, so a blocked employee with a still-valid session is stopped here.
  const active = await db.rpc("crm_is_active");
  if (active.error || active.data !== true) throw new Error(accessClosed);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const columns = "id,number,name,short_name,inn,kpp,ogrn,phones,email,employee_id";
  const base = () => supabaseAdmin.from("clients").select(columns).eq("demo", false).limit(20);
  const requests = [];
  if (probe.type === "Физическое лицо") {
    if (probe.phones.length) requests.push(base().overlaps("phones", probe.phones));
    if (probe.email) requests.push(base().ilike("email", probe.email.replace(/[\\%_]/g, "\\$&")));
  } else {
    if (probe.inn) requests.push(base().eq("inn", probe.inn));
    if (probe.type === "Индивидуальный предприниматель" && probe.ogrn)
      requests.push(base().eq("ogrn", probe.ogrn));
  }
  if (!requests.length) return [];
  const results = await Promise.all(requests);
  const found = new Map<string, NonNullable<(typeof results)[number]["data"]>[number]>();
  for (const result of results) {
    if (result.error) fail(result.error, "duplicate search");
    for (const row of result.data) found.set(row.id, row);
  }
  const matches = duplicateClients([...found.values()], probe);
  if (!matches.length) return [];
  const [visible, employees] = await Promise.all([
    db
      .from("clients")
      .select("id")
      .in(
        "id",
        matches.map((match) => match.id),
      ),
    supabaseAdmin
      .from("employees")
      .select("id,name")
      .in(
        "id",
        matches.map((match) => match.employee_id),
      ),
  ]);
  const open = new Set((visible.data ?? []).map((row) => row.id));
  return matches.map((match) => ({
    id: match.id,
    number: match.number,
    title: match.short_name || match.name,
    employee: employees.data?.find((row) => row.id === match.employee_id)?.name ?? "",
    accessible: open.has(match.id),
  }));
}

export async function changeContactRecord(db: Db, data: z.output<typeof contactActionSchema>) {
  const link = () => db.from("client_contacts").select("id").eq("client_id", data.client_id);
  if (data.action === "unlink") {
    const removed = await db
      .from("client_contacts")
      .delete()
      .eq("client_id", data.client_id)
      .eq("contact_id", data.contact_id)
      .select("id")
      .single();
    if (removed.error) fail(removed.error, "contact unlink");
    return { id: data.contact_id };
  }
  if (data.action === "link") {
    const added = await db
      .from("client_contacts")
      .insert({
        client_id: data.client_id,
        contact_id: data.contact_id,
        position: data.position,
        status: data.status,
      })
      .select("id")
      .single();
    if (added.error) {
      if (added.error.code === "23505") throw new Error("Этот контакт уже связан с контрагентом");
      fail(added.error, "contact link");
    }
    return { id: data.contact_id };
  }
  if (data.action === "from_client") {
    const client = await db
      .from("clients")
      .select("id,type,name,person_name,phones,email,demo")
      .eq("id", data.client_id)
      .single();
    if (client.error) throw new Error("Контрагент недоступен");
    if (client.data.type === "Организация")
      throw new Error(
        "Контакт из контрагента создаётся для физических лиц и индивидуальных предпринимателей",
      );
    const existing = await db
      .from("contacts")
      .select("id")
      .eq("person_client_id", data.client_id)
      .maybeSingle();
    if (existing.error) fail(existing.error, "person contact lookup");
    let contactId = existing.data?.id;
    if (contactId) {
      const present = await link().eq("contact_id", contactId).maybeSingle();
      if (!present.data) {
        const added = await db
          .from("client_contacts")
          .insert({ client_id: data.client_id, contact_id: contactId })
          .select("id")
          .single();
        if (added.error) fail(added.error, "person contact link");
      }
    } else {
      const person = (
        client.data.type === "Индивидуальный предприниматель" && client.data.person_name.trim()
          ? client.data.person_name
          : client.data.name
      )
        .trim()
        .slice(0, 120);
      const created = await db
        .from("contacts")
        .insert({
          client_id: data.client_id,
          person_client_id: data.client_id,
          name: person,
          phones: client.data.phones,
          phone: client.data.phones[0] ?? "",
          emails: client.data.email ? [client.data.email] : [],
          email: client.data.email,
        })
        .select("id")
        .single();
      if (created.error) fail(created.error, "person contact create");
      contactId = created.data.id;
    }
    const primary = await db
      .from("client_contacts")
      .update({ is_primary: true })
      .eq("client_id", data.client_id)
      .eq("contact_id", contactId)
      .select("id")
      .single();
    if (primary.error) fail(primary.error, "person contact primary");
    return { id: contactId };
  }
  const person = {
    name: data.name,
    phones: data.phones,
    phone: data.phones[0] ?? "",
    emails: data.emails,
    email: data.emails[0] ?? "",
  };
  let contactId: string;
  if (data.action === "create") {
    const created = await db
      .from("contacts")
      .insert({ ...person, client_id: data.client_id, position: data.position })
      .select("id")
      .single();
    if (created.error) fail(created.error, "contact create");
    contactId = created.data.id;
  } else {
    contactId = data.contact_id;
    const current = await db
      .from("contacts")
      .select("id,person_client_id")
      .eq("id", contactId)
      .single();
    if (current.error) throw new Error("Контакт недоступен");
    // A contact made from a person-client mirrors that card, so its personal data is edited there.
    if (!current.data.person_client_id) {
      const updated = await db
        .from("contacts")
        .update(person)
        .eq("id", contactId)
        .select("id")
        .single();
      if (updated.error) fail(updated.error, "contact update");
    }
  }
  const linked = await db
    .from("client_contacts")
    .update({ position: data.position, is_primary: data.is_primary, status: data.status })
    .eq("client_id", data.client_id)
    .eq("contact_id", contactId)
    .select("id")
    .single();
  if (linked.error) fail(linked.error, "contact link update");
  return { id: contactId };
}

const fileBucket = "client-files";
export async function storeClientFile(db: Db, userId: string, clientId: string, file: File) {
  const client = await db.from("clients").select("id,demo").eq("id", clientId).single();
  if (client.error) throw new Error("Контрагент недоступен");
  if (client.data.demo) throw new Error("Демонстрационные карточки доступны только для просмотра");
  const path = `${clientId}/${crypto.randomUUID()}`;
  const uploaded = await db.storage
    .from(fileBucket)
    .upload(path, file, { contentType: file.type || "application/octet-stream" });
  if (uploaded.error) {
    console.error("[crm] file upload failed", uploaded.error.message);
    throw new Error("Не удалось загрузить файл. Повторите попытку.");
  }
  const saved = await db
    .from("client_files")
    .insert({
      client_id: clientId,
      name: file.name.trim().slice(0, 250) || "Файл",
      path,
      size: file.size,
      mime: file.type,
      uploaded_by: userId,
    })
    .select("id")
    .single();
  if (saved.error) {
    await db.storage.from(fileBucket).remove([path]);
    fail(saved.error, "file save");
  }
  return saved.data;
}
export async function clientFileAction(db: Db, action: "url" | "delete", id: string) {
  const file = await db.from("client_files").select("id,name,path").eq("id", id).single();
  if (file.error) throw new Error("Файл не найден или у вас нет к нему доступа");
  if (action === "url") {
    const signed = await db.storage
      .from(fileBucket)
      .createSignedUrl(file.data.path, 60, { download: file.data.name });
    if (signed.error) {
      console.error("[crm] file link failed", signed.error.message);
      throw new Error("Не удалось открыть файл. Повторите попытку.");
    }
    return { url: signed.data.signedUrl };
  }
  const removed = await db.from("client_files").delete().eq("id", id).select("id").single();
  if (removed.error) fail(removed.error, "file delete");
  await db.storage.from(fileBucket).remove([file.data.path]);
  return { url: null };
}

// Templates and generated proposals live in a private bucket that only server code reaches (service role),
// always after the caller's own row access has been confirmed through their session client.
export const documentBucket = "crm-documents";
export const docxMime = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
export type TemplateInput = {
  id?: string | undefined;
  name: string;
  description: string;
  category: TemplateCategory;
  domains: ("training" | "safety")[];
  client_types: string[];
  contract_types: string[];
  status: "draft" | "active" | "archived";
  required_vars: string[];
  file_name_pattern: string;
  file: File | null;
};
export async function saveTemplateRecord(db: Db, userId: string, input: TemplateInput) {
  await requireAdmin(db, userId);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const current = input.id
    ? await db
        .from("document_templates")
        .select("version,file_path,variables")
        .eq("id", input.id)
        .single()
    : null;
  if (current?.error) throw new Error("Шаблон не найден");
  let filePatch: {
    file_path: string;
    file_name: string;
    variables: string[];
    version: number;
  } | null = null;
  if (input.file) {
    const bytes = new Uint8Array(await input.file.arrayBuffer());
    const check = inspectTemplate(bytes);
    if (!check.ok) throw new Error(check.error);
    const path = `templates/${crypto.randomUUID()}.docx`;
    const uploaded = await supabaseAdmin.storage
      .from(documentBucket)
      .upload(path, bytes, { contentType: docxMime });
    if (uploaded.error) {
      console.error("[crm] template upload failed", uploaded.error.message);
      throw new Error("Не удалось загрузить файл шаблона. Повторите попытку.");
    }
    // Every new file is a new template version, so a generated proposal can name the variant it came from.
    filePatch = {
      file_path: path,
      file_name: input.file.name.trim().slice(0, 200) || "Шаблон.docx",
      variables: check.variables,
      version: current?.data.file_path ? current.data.version + 1 : 1,
    };
  }
  const variables = filePatch?.variables ?? current?.data.variables ?? [];
  const cleanup = async () => {
    if (filePatch) await supabaseAdmin.storage.from(documentBucket).remove([filePatch.file_path]);
  };
  if (input.status === "active" && !filePatch && !current?.data.file_path)
    throw new Error("Загрузите файл шаблона, прежде чем делать его активным");
  const row = {
    name: input.name,
    description: input.description,
    category: input.category,
    domains: input.domains,
    client_types: input.client_types,
    contract_types: input.category === "Договор" ? input.contract_types : [],
    status: input.status,
    required_vars: input.required_vars.filter((v) => variables.includes(v)),
    file_name_pattern: input.file_name_pattern,
    updated_at: new Date().toISOString(),
    ...(filePatch ?? {}),
  };
  const result = input.id
    ? await db.from("document_templates").update(row).eq("id", input.id).select("id").single()
    : await db.from("document_templates").insert(row).select("id").single();
  if (result.error) {
    await cleanup();
    fail(result.error, "template save");
  }
  if (filePatch && current?.data.file_path)
    await supabaseAdmin.storage.from(documentBucket).remove([current.data.file_path]);
  return result.data;
}
export async function templateAction(db: Db, userId: string, action: "url" | "delete", id: string) {
  await requireAdmin(db, userId);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const template = await db
    .from("document_templates")
    .select("id,file_path,file_name")
    .eq("id", id)
    .single();
  if (template.error) throw new Error("Шаблон не найден");
  if (action === "url") {
    if (!template.data.file_path) throw new Error("У шаблона ещё нет файла");
    const signed = await supabaseAdmin.storage
      .from(documentBucket)
      .createSignedUrl(template.data.file_path, 60);
    if (signed.error) {
      console.error("[crm] template link failed", signed.error.message);
      throw new Error("Не удалось открыть файл. Повторите попытку.");
    }
    return { url: signed.data.signedUrl, name: template.data.file_name };
  }
  const removed = await db.from("document_templates").delete().eq("id", id).select("id").single();
  if (removed.error) fail(removed.error, "template delete");
  if (template.data.file_path)
    await supabaseAdmin.storage.from(documentBucket).remove([template.data.file_path]);
  return { url: null, name: "" };
}
type TemplateRow = Database["public"]["Tables"]["document_templates"]["Row"];
type Filled = {
  values: Record<string, string>;
  rows: Record<string, string>[];
  dpzRows?: Record<string, string>[];
};
/** Reads a document with its template and the values that go into the file, through the caller's session. */
async function documentContext(db: Db, documentId: string) {
  const doc = await db.from("documents").select("*").eq("id", documentId).single();
  if (doc.error) throw new Error("Документ не найден или у вас нет к нему доступа");
  if (doc.data.kind === "Контракт")
    throw new Error("Контракт заказчика загружается файлом на вкладке «Файлы и сканы»");
  if (!doc.data.template_id)
    throw new Error("Выберите шаблон в карточке документа, чтобы увидеть его в оформлении шаблона");
  const template = await db
    .from("document_templates")
    .select("*")
    .eq("id", doc.data.template_id)
    .single();
  if (template.error || !template.data.file_path)
    throw new Error("Шаблон недоступен. Выберите другой шаблон в карточке документа.");
  // The organisation card is closed to managers, so its values are read by the server; the document row above was read as the caller.
  const { readOrganizationSource } = await import("./organization.server");
  const organization = await readOrganizationSource();
  if (doc.data.kind === "Договор") {
    // A template may have been re-marked for another contract kind after this contract chose it.
    if (
      template.data.contract_types.length &&
      !template.data.contract_types.includes(doc.data.contract_type)
    )
      throw new Error(
        "Шаблон не предназначен для этого вида договора. Выберите другой шаблон в карточке договора.",
      );
    const { readContractSource } = await import("./contract.server");
    const source = await readContractSource(db, doc.data, organization);
    return {
      doc: doc.data,
      template: template.data,
      ...contractValues(source),
      missing: missingContractData(source, template.data.required_vars),
      what: "договор",
      fallback: `Договор ${doc.data.number}`,
      pattern: defaultFileNames["Договор"],
    };
  }
  const [client, employee, link] = await Promise.all([
    db
      .from("clients")
      .select(
        "type,name,short_name,inn,actual_address,passport_series,passport_number,passport_issued_by,passport_issue_date,passport_department_code,birth_date",
      )
      .eq("id", doc.data.client_id)
      .maybeSingle(),
    db
      .from("employees")
      .select("name,job_title,phone,email")
      .eq("id", doc.data.employee_id)
      .maybeSingle(),
    doc.data.contact_id
      ? db
          .from("client_contacts")
          .select("position")
          .eq("client_id", doc.data.client_id)
          .eq("contact_id", doc.data.contact_id)
          .maybeSingle()
      : null,
  ]);
  const contact = doc.data.contact_id
    ? await db
        .from("contacts")
        .select("name,phone,email")
        .eq("id", doc.data.contact_id)
        .maybeSingle()
    : null;
  const lines = lineSchema.array().safeParse(doc.data.items);
  const source: ProposalSource = {
    number: doc.data.number,
    date: doc.data.date,
    validDays: doc.data.valid_days,
    vat: doc.data.vat_text,
    extra: doc.data.comment,
    lines: lines.success ? lines.data : [],
    client: client.data ?? null,
    contact: contact?.data ? { ...contact.data, position: link?.data?.position ?? "" } : null,
    manager: employee.data ?? null,
    organization,
  };
  return {
    doc: doc.data,
    template: template.data,
    ...proposalValues(source),
    missing: missingProposalData(source, template.data.required_vars),
    what: "КП",
    fallback: `КП ${doc.data.number}`,
    pattern: defaultFileName,
  };
}
/** What the browser needs to show a document the way its template looks: the template file and the current values. Nothing is stored. */
export async function proposalPreview(
  db: Db,
  userId: string,
  documentId: string,
  facsimile = false,
) {
  const { template, values, rows } = await documentContext(db, documentId);
  // Pictures of the signature and stamp go to the browser only on request and only for an employee allowed to use them.
  const images = facsimile
    ? await (await import("./organization.server")).facsimileLinks(db, userId, template.variables)
    : [];
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const signed = await supabaseAdmin.storage
    .from(documentBucket)
    .createSignedUrl(template.file_path, 60);
  if (signed.error) {
    console.error("[crm] preview link failed", signed.error.message);
    throw new Error("Не удалось открыть шаблон. Повторите попытку.");
  }
  return { url: signed.data.signedUrl, templateVersion: template.version, values, rows, images };
}
/** Fills the template and stores the result as the next version of the document's (or the agreement's) file. Callers have already read the rows as the user. */
export async function storeGeneratedFile(
  input: Filled & {
    template: TemplateRow;
    documentId: string;
    addendumId: string | null;
    userId: string;
    fallback: string;
    pattern: string;
    images?: TemplateImage[];
  },
) {
  const { template, values, rows, documentId, addendumId } = input;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const file = await supabaseAdmin.storage.from(documentBucket).download(template.file_path);
  if (file.error) {
    console.error("[crm] template download failed", file.error.message);
    throw new Error("Не удалось прочитать файл шаблона. Повторите попытку.");
  }
  let filled: Uint8Array;
  try {
    filled = fillDocx(
      new Uint8Array(await file.data.arrayBuffer()),
      values,
      rows,
      input.images ?? [],
      input.dpzRows ? { dpz: input.dpzRows } : {},
    );
  } catch (error) {
    console.error("[crm] template fill failed", error);
    throw new Error("Не удалось заполнить шаблон. Проверьте файл шаблона.");
  }
  const versions = supabaseAdmin
    .from("document_files")
    .select("version")
    .eq("document_id", documentId);
  const last = await (
    addendumId ? versions.eq("addendum_id", addendumId) : versions.is("addendum_id", null)
  )
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (last.error) fail(last.error, "file version");
  const version = (last.data?.version ?? 0) + 1;
  const path = `files/${documentId}/${crypto.randomUUID()}.docx`;
  const base = fillFileName(template.file_name_pattern || input.pattern, values, input.fallback);
  const uploaded = await supabaseAdmin.storage
    .from(documentBucket)
    .upload(path, filled, { contentType: docxMime });
  if (uploaded.error) {
    console.error("[crm] file upload failed", uploaded.error.message);
    throw new Error("Не удалось сохранить документ. Повторите попытку.");
  }
  const saved = await supabaseAdmin
    .from("document_files")
    .insert({
      document_id: documentId,
      addendum_id: addendumId,
      version,
      template_id: template.id,
      template_name: template.name,
      template_version: template.version,
      file_path: path,
      file_name: `${base}${version > 1 ? ` (версия ${version})` : ""}.docx`,
      data: { values, rows, ...(input.dpzRows ? { dpzRows: input.dpzRows } : {}) },
      facsimile: (input.images ?? []).length > 0,
      created_by: input.userId,
    })
    .select("id,version")
    .single();
  if (saved.error) {
    await supabaseAdmin.storage.from(documentBucket).remove([path]);
    fail(saved.error, "file save");
  }
  return saved.data;
}
/** Builds a new version of a proposal or contract file. The stored file and its data snapshot never change afterwards. */
export async function generateProposal(
  db: Db,
  userId: string,
  documentId: string,
  facsimile = false,
) {
  const context = await documentContext(db, documentId);
  if (context.doc.demo) throw new Error("Демонстрационные записи доступны только для просмотра");
  // Бухгалтер читает все документы, но файл формирует только владелец, руководитель или администратор:
  // строка выше прочитана сеансом пользователя, а запись в document_files идёт сервисной ролью.
  if (!canAccess(context.doc.owner_id, userId, await callerRole(db, userId)))
    throw new Error(
      "Формировать файл документа может ответственный менеджер, руководитель или администратор",
    );
  if (context.template.status !== "active")
    throw new Error("Шаблон не активен. Выберите активный шаблон в карточке документа.");
  if (context.missing.length) throw new Error(missingMessage(context.missing, context.what));
  const images = facsimile
    ? await (
        await import("./organization.server")
      ).facsimileImages(db, userId, context.template.variables)
    : [];
  return storeGeneratedFile({
    template: context.template,
    values: context.values,
    rows: context.rows,
    documentId,
    addendumId: null,
    userId,
    fallback: context.fallback,
    pattern: context.pattern,
    images,
  });
}
export async function proposalFileUrl(db: Db, userId: string, fileId: string) {
  // Read through the caller's session: the row is visible only with access to the document itself.
  const file = await db
    .from("document_files")
    .select("file_path,file_name,facsimile")
    .eq("id", fileId)
    .single();
  if (file.error) throw new Error("Файл не найден или у вас нет к нему доступа");
  // A stamped file carries the signature and stamp pictures inside, so it is given out under the same right as the pictures.
  if (file.data.facsimile)
    await (
      await import("./organization.server")
    ).requireFacsimile(
      db,
      userId,
      "Файл сформирован с подписью и печатью. Скачать его может сотрудник, которому администратор дал это право в разделе «Сотрудники».",
    );
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const signed = await supabaseAdmin.storage
    .from(documentBucket)
    .createSignedUrl(file.data.file_path, 60);
  if (signed.error) {
    console.error("[crm] proposal link failed", signed.error.message);
    throw new Error("Не удалось открыть файл. Повторите попытку.");
  }
  return { url: signed.data.signedUrl, name: file.data.file_name };
}
