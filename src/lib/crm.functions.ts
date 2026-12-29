import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { crmParts } from "./crm-types";
import { listQuerySchema } from "./crm-list";
import { readCrmList } from "./crm-list.server";
import {
  publicClient,
  readCrmPart,
  requireAdmin,
  requireDirectoryValue,
  saveClientRecord,
  findDuplicates,
  changeContactRecord,
  storeClientFile,
  clientFileAction,
  saveTemplateRecord,
  templateAction,
  generateProposal,
  proposalFileUrl,
  proposalPreview,
} from "./crm.server";
import {
  lineSchema,
  friendlyError,
  directionSchema,
  serviceSchema,
  clientSchema,
  contactActionSchema,
  duplicateProbeSchema,
  missingEmployeeCardColumns,
  todayDate,
} from "./crm-rules";
import {
  contractTypes,
  frameworkLines,
  frameworkType,
  lineProblems,
  paymentModes,
} from "./contract";
import { documentStatusKind, tenderFields, tenderProblems, tenderStatuses } from "./tender";
const text = z.string().trim().max(3000).default("");
const directoryValue = z.string().trim().min(1, "Выберите значение из справочника").max(120);
const email = z.union([z.email(), z.literal("")]).default("");
const id = z.uuid().optional();
const assigned = { id, employee_id: z.uuid() };
const dealInput = z.object({
  entity: z.literal("deal"),
  ...assigned,
  client_id: z.uuid(),
  contact_id: z.uuid().nullable().default(null),
  title: z.string().trim().min(1).max(250),
  amount: z.coerce.number().min(0).max(1e12),
  stage: directoryValue,
  close_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  comment: text,
});
const taskInput = z.object({
  entity: z.literal("task"),
  ...assigned,
  client_id: z.uuid().nullable(),
  deal_id: z.uuid().nullable(),
  title: z.string().trim().min(1).max(250),
  due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  due_time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  status: directoryValue,
  priority: z.enum(["Обычный", "Высокий", "Низкий"]),
  comment: text,
});
const documentInput = z
  .object({
    entity: z.literal("document"),
    ...assigned,
    client_id: z.uuid(),
    deal_id: z.uuid().nullable(),
    contact_id: z.uuid().nullable().default(null),
    kind: z.enum(["Предложение", "Договор", "Контракт"]),
    ...tenderFields,
    domain: z.enum(["training", "safety"]),
    template_id: z.uuid().nullable().default(null),
    proposal_id: z.uuid().nullable().default(null),
    contract_type: z.enum(["", ...contractTypes]).default(""),
    valid_days: z.coerce
      .number()
      .int("Срок действия — целое число дней")
      .min(1, "Срок действия — не меньше 1 дня")
      .max(3650)
      .default(60),
    vat_text: z.string().trim().max(200).default("в том числе НДС 5%"),
    number: z.string().trim().max(80).default(""),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    status: directoryValue,
    payment_terms: text,
    payment_mode: z.enum(["", ...paymentModes]).default(""),
    comment: text,
    items: z.array(lineSchema).max(100),
  })
  .superRefine((doc, ctx) => {
    for (const issue of tenderProblems(doc))
      ctx.addIssue({ code: "custom", message: issue.message, path: [issue.field] });
    // A framework contract may have no services and carries no quantities; every other document needs both.
    if (doc.kind === "Договор" && doc.contract_type === "")
      ctx.addIssue({ code: "custom", message: "Выберите вид договора", path: ["contract_type"] });
    if (doc.kind === "Договор" && doc.status === "Подписан" && !doc.payment_mode)
      ctx.addIssue({
        code: "custom",
        message: "Укажите режим оплаты перед подписанием договора",
        path: ["payment_mode"],
      });
    if (doc.kind === "Договор" && doc.contract_type === frameworkType)
      doc.items.forEach((item, index) => {
        if (!item.direction_id)
          ctx.addIssue({
            code: "custom",
            message: `Выберите направление услуги ${index + 1}`,
            path: ["items", index, "direction_id"],
          });
      });
    for (const message of lineProblems(
      doc.kind === "Договор" && doc.contract_type === frameworkType,
      doc.items,
    ))
      ctx.addIssue({ code: "custom", message, path: ["items"] });
  });
const interactionInput = z.object({
  entity: z.literal("interaction"),
  id,
  client_id: z.uuid(),
  text: z.string().trim().min(1).max(3000),
  kind: z.enum(["Звонок", "Письмо", "Встреча", "Заметка"]),
});
export const saveSchema = z.discriminatedUnion("entity", [
  dealInput,
  taskInput,
  documentInput,
  interactionInput,
]);
export type SaveInput = z.input<typeof saveSchema>;
export const getCrmPart = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((part: unknown) => z.enum(crmParts).parse(part))
  .handler(({ context, data }) => readCrmPart(context.supabase, context.userId, data));
/** Постраничные списки: поиск и фильтры выполняются в БД под RLS вызывающего (этап 2.2). */
export const listCrm = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((query: unknown) => listQuerySchema.parse(query))
  .handler(({ context, data }) => readCrmList(context.supabase, data));
export const saveRecord = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => saveSchema.parse(input))
  .handler(async ({ data, context }) => {
    const db = context.supabase;
    const supervisorResult = await db.rpc("is_supervisor");
    if (supervisorResult.error) throw new Error(friendlyError(supervisorResult.error));
    const supervisor = supervisorResult.data === true;
    let owner = context.userId;
    if ("employee_id" in data) {
      const employee = await db
        .from("employees")
        .select("user_id")
        .eq("id", data.employee_id)
        .single();
      if (employee.error) throw new Error("Ответственный сотрудник недоступен");
      if (employee.data.user_id && employee.data.user_id !== context.userId && !supervisor)
        throw new Error("Можно назначить только себя");
      owner = employee.data.user_id ?? context.userId;
    }
    if ("client_id" in data && data.client_id) {
      const client = await db
        .from("clients")
        .select("id,demo,owner_id")
        .eq("id", data.client_id)
        .single();
      if (client.error) throw new Error("Клиент недоступен");
      if (data.entity === "interaction" && client.data.demo)
        throw new Error("Демонстрационные карточки доступны только для просмотра");
      if (data.entity === "interaction") owner = client.data.owner_id ?? context.userId;
    }
    if ("contact_id" in data && data.contact_id) {
      const link = await db
        .from("client_contacts")
        .select("id")
        .eq("client_id", data.client_id)
        .eq("contact_id", data.contact_id)
        .maybeSingle();
      if (link.error || !link.data)
        throw new Error("Участник должен быть контактом выбранного контрагента");
    }
    if ("deal_id" in data && data.deal_id) {
      const deal = await db.from("deals").select("client_id").eq("id", data.deal_id).single();
      if (deal.error || deal.data.client_id !== data.client_id)
        throw new Error("Сделка не относится к выбранному клиенту");
    }
    if (data.entity === "deal") await requireDirectoryValue(db, "deal_stage", data.stage);
    if (data.entity === "task") await requireDirectoryValue(db, "task_status", data.status);
    if (data.entity === "document") {
      // Proposals and contracts both get their number from the database; each kind has its own list of statuses.
      await requireDirectoryValue(db, documentStatusKind(data.kind), data.status);
      if (data.template_id) {
        const [template, customer] = await Promise.all([
          db
            .from("document_templates")
            .select("category,domains,client_types,contract_types")
            .eq("id", data.template_id)
            .maybeSingle(),
          db.from("clients").select("type").eq("id", data.client_id).maybeSingle(),
        ]);
        if (
          template.error ||
          !template.data ||
          template.data.category !== data.kind ||
          !template.data.domains.includes(data.domain)
        )
          throw new Error("Шаблон не подходит для этого документа");
        if (
          template.data.client_types.length &&
          !template.data.client_types.includes(customer.data?.type ?? "")
        )
          throw new Error("Шаблон не предназначен для этого типа заказчика");
        if (
          data.kind === "Договор" &&
          template.data.contract_types.length &&
          !template.data.contract_types.includes(data.contract_type)
        )
          throw new Error("Шаблон не предназначен для этого вида договора");
      }
      if (data.kind === "Договор" && data.contract_type === frameworkType) {
        const customer = await db
          .from("clients")
          .select("type")
          .eq("id", data.client_id)
          .maybeSingle();
        if (customer.data?.type === "Физическое лицо")
          throw new Error(
            "Рамочный договор заключается только с организацией или индивидуальным предпринимателем",
          );
      }
      if (data.proposal_id) {
        if (data.kind !== "Договор") throw new Error("На основании КП создаётся только договор");
        const proposal = await db
          .from("documents")
          .select("kind,client_id")
          .eq("id", data.proposal_id)
          .maybeSingle();
        if (
          proposal.error ||
          !proposal.data ||
          proposal.data.kind !== "Предложение" ||
          proposal.data.client_id !== data.client_id
        )
          throw new Error("КП не относится к выбранному заказчику");
      }
    }
    const { entity, id: recordId, ...values } = data;
    const common = { owner_id: owner, demo: false, updated_at: new Date().toISOString() };
    let result;
    switch (entity) {
      case "deal": {
        const v = dealInput.parse(data);
        const { entity: _e, id: _i, ...fields } = v;
        result = recordId
          ? await db
              .from("deals")
              .update({ ...fields, ...common })
              .eq("id", recordId)
              .select("id")
              .single()
          : await db
              .from("deals")
              .insert({ ...fields, ...common })
              .select("id")
              .single();
        break;
      }
      case "task": {
        const v = taskInput.parse(data);
        const { entity: _e, id: _i, ...fields } = v;
        result = recordId
          ? await db
              .from("tasks")
              .update({ ...fields, ...common })
              .eq("id", recordId)
              .select("id")
              .single()
          : await db
              .from("tasks")
              .insert({ ...fields, ...common })
              .select("id")
              .single();
        break;
      }
      case "document": {
        const v = documentInput.parse(data);
        const { entity: _e, id: _i, ...rest } = v;
        const framework = rest.kind === "Договор" && rest.contract_type === frameworkType;
        // Постоянный item_id: существующие сохраняются, новым позициям присваивается uuid (КП→Договор приходит уже без item_id).
        const items = (framework ? frameworkLines(rest.items) : rest.items).map((line) =>
          line.item_id ? line : { ...line, item_id: crypto.randomUUID() },
        );
        const fields = {
          ...rest,
          ...(rest.kind !== "Контракт"
            ? {
                service_start: null,
                service_end: null,
                purchase_number: "",
                purchase_url: "",
                purchase_subject: "",
              }
            : {}),
          contract_type: rest.kind === "Договор" ? rest.contract_type : "",
          payment_mode: rest.payment_mode || null,
          items,
          number: rest.number || "авто",
        };
        result = recordId
          ? await db
              .from("documents")
              .update({ ...fields, ...common })
              .eq("id", recordId)
              .select("id")
              .single()
          : await db
              .from("documents")
              .insert({ ...fields, ...common })
              .select("id")
              .single();
        break;
      }
      case "interaction": {
        const v = interactionInput.parse(data);
        const { entity: _e, id: _i, ...fields } = v;
        result = await db
          .from("interactions")
          .insert({ ...fields, owner_id: owner })
          .select("id")
          .single();
        if (!result.error)
          await db.from("clients").update({ last_contact: todayDate() }).eq("id", fields.client_id);
        break;
      }
    }
    void values;
    if (result.error) {
      console.error("[crm] save failed", result.error.message);
      throw new Error(friendlyError(result.error));
    }
    return result.data;
  });
export const changeState = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .discriminatedUnion("entity", [
        z.object({ entity: z.literal("deal"), id: z.uuid(), state: directoryValue }),
        z.object({ entity: z.literal("task"), id: z.uuid(), state: directoryValue }),
        z.object({ entity: z.literal("document"), id: z.uuid(), state: directoryValue }),
      ])
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const db = context.supabase;
    const stamp = { updated_at: new Date().toISOString() };
    let directory:
      "deal_stage" | "task_status" | "document_status" | "contract_status" | "tender_status" =
      data.entity === "deal"
        ? "deal_stage"
        : data.entity === "task"
          ? "task_status"
          : "document_status";
    if (data.entity === "document") {
      const doc = await db.from("documents").select("kind,payment_mode").eq("id", data.id).single();
      if (doc.error) throw new Error(friendlyError(doc.error));
      directory = documentStatusKind(doc.data.kind);
      if (doc.data.kind === "Контракт" && !tenderStatuses.some((status) => status === data.state))
        throw new Error("Выберите статус контракта: Действует или Исполнен");
      if (doc.data.kind === "Договор" && data.state === "Подписан" && !doc.data.payment_mode)
        throw new Error("Укажите режим оплаты перед подписанием договора");
    }
    await requireDirectoryValue(db, directory, data.state);
    const result =
      data.entity === "deal"
        ? await db
            .from("deals")
            .update({ stage: data.state, ...stamp })
            .eq("id", data.id)
            .select("id")
            .single()
        : data.entity === "task"
          ? await db
              .from("tasks")
              .update({ status: data.state, ...stamp })
              .eq("id", data.id)
              .select("id")
              .single()
          : await db
              .from("documents")
              .update({ status: data.state, ...stamp })
              .eq("id", data.id)
              .select("id")
              .single();
    if (result.error) throw new Error(friendlyError(result.error));
    return result.data;
  });
export const saveProfile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({ display_name: z.string().trim().min(1).max(120), phone: z.string().max(40) })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const result = await context.supabase.from("profiles").update(data).eq("id", context.userId);
    if (result.error) throw new Error(friendlyError(result.error));
    const e = await context.supabase
      .from("employees")
      .update({ name: data.display_name, phone: data.phone })
      .eq("user_id", context.userId);
    if (e.error) throw new Error(friendlyError(e.error));
    return { success: true };
  });
export const employeeRoles = ["manager", "accountant", "methodist", "leader", "admin"] as const;
export const changeRole = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ user_id: z.uuid(), role: z.enum(employeeRoles) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    await requireAdmin(context.supabase, context.userId);
    if (data.user_id === context.userId) throw new Error("Нельзя изменить собственную роль");
    const r = await context.supabase
      .from("user_roles")
      .update({ role: data.role })
      .eq("user_id", data.user_id)
      .select("id")
      .single();
    if (r.error) throw new Error(friendlyError(r.error));
    return { success: true };
  });
export const getLogo = createServerFn({ method: "GET" }).handler(async () => {
  const r = await publicClient()
    .from("app_settings")
    .select("logo_url")
    .eq("id", true)
    .maybeSingle();
  return { logo: r.data?.logo_url ?? null };
});
export const saveLogo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        logo: z
          .string()
          .max(700000)
          .regex(/^data:image\/(png|jpeg|webp|svg\+xml);base64,/, "Неподдерживаемый формат")
          .nullable(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await requireAdmin(context.supabase, context.userId);
    const r = await context.supabase
      .from("app_settings")
      .update({ logo_url: data.logo, updated_at: new Date().toISOString() })
      .eq("id", true)
      .select("id")
      .single();
    if (r.error) throw new Error(friendlyError(r.error));
    return { success: true };
  });
export const directorySchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("add"),
    kind: z.enum([
      "client_status",
      "deal_stage",
      "task_status",
      "document_status",
      "contract_status",
      "client_source",
    ]),
    value: directoryValue,
  }),
  z.object({ action: z.literal("rename"), id: z.uuid(), value: directoryValue }),
  z.object({ action: z.literal("delete"), id: z.uuid() }),
]);
export type DirectoryInput = z.input<typeof directorySchema>;
export const changeDirectory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => directorySchema.parse(input))
  .handler(async ({ data, context }) => {
    await requireAdmin(context.supabase, context.userId);
    const result =
      data.action === "add"
        ? await context.supabase.rpc("manage_directory", {
            _action: data.action,
            _kind: data.kind,
            _value: data.value,
          })
        : data.action === "rename"
          ? await context.supabase.rpc("manage_directory", {
              _action: data.action,
              _id: data.id,
              _value: data.value,
            })
          : await context.supabase.rpc("manage_directory", { _action: data.action, _id: data.id });
    if (result.error) {
      console.error("[crm] directory change failed", result.error.message);
      throw new Error(friendlyError(result.error));
    }
    return { id: result.data };
  });
// The employee sets the password personally through a one-time link sent to their e-mail; nobody else ever knows it.
const appOrigin = z
  .url()
  .max(200)
  .refine((value) => /^https?:\/\/[^/]+$/.test(value), "Неверный адрес приложения");
const employeeDate = z
  .union([z.iso.date("Укажите дату в формате ДД.ММ.ГГГГ"), z.literal("")])
  .default("");
// Поля карточки сотрудника одинаковы при создании и при правке: они и проверяются один раз.
const employeeCard = {
  name: z.string().trim().min(1, "Укажите имя и фамилию").max(120),
  job_title: z.string().trim().max(120).default("Менеджер"),
  phone: z.string().trim().max(40, "Телефон — не длиннее 40 символов").default(""),
  extension: z.string().trim().max(20, "Добавочный номер — не длиннее 20 символов").default(""),
  birth_date: employeeDate,
  hired_at: employeeDate,
};
const birthBeforeHire = (
  employee: { birth_date: string; hired_at: string },
  ctx: z.RefinementCtx,
) => {
  if (employee.birth_date && employee.hired_at && employee.birth_date > employee.hired_at) {
    ctx.addIssue({
      code: "custom",
      path: ["birth_date"],
      message: "Дата рождения не может быть позже даты приёма на работу",
    });
  }
};
export const employeeSchema = z
  .object({
    ...employeeCard,
    email: z.email("Укажите корректную электронную почту").max(255),
    role: z.enum(employeeRoles),
    origin: appOrigin,
  })
  .superRefine(birthBeforeHire);
/** Правка существующей карточки: почта и роль меняются отдельно — здесь только личные данные и должность. */
export const employeeEditSchema = z
  .object({ id: z.uuid(), ...employeeCard })
  .superRefine(birthBeforeHire);
// Accounts are created only here: public sign-up is disabled, so the admin check below is the single entry point for new employees.
export const createEmployee = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => employeeSchema.parse(input))
  .handler(async ({ data, context }) => {
    await requireAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const created = await supabaseAdmin.auth.admin.inviteUserByEmail(data.email, {
      data: { display_name: data.name },
      redirectTo: `${data.origin}/reset-password?setup=1`,
    });
    if (created.error || !created.data.user) {
      const m = created.error?.message ?? "";
      console.error("[crm] create employee failed", m);
      throw new Error(
        /already|registered|exists/i.test(m)
          ? "Сотрудник с такой почтой уже есть"
          : /rate limit/i.test(m)
            ? "Слишком много писем за час. Повторите попытку позже."
            : "Не удалось создать учётную запись. Повторите попытку.",
      );
    }
    const uid = created.data.user.id;
    const e = await supabaseAdmin
      .from("employees")
      .update({
        job_title: data.job_title || "Менеджер",
        phone: data.phone,
        extension: data.extension,
        birth_date: data.birth_date || null,
        hired_at: data.hired_at || null,
      })
      .eq("user_id", uid);
    // Пока миграция карточки не применена, приглашение не должно срываться: сотрудника создаём с должностью,
    // а телефон и даты просим внести после миграции.
    const extras = !e.error;
    if (e.error && !missingEmployeeCardColumns(e.error)) throw new Error(friendlyError(e.error));
    if (!extras) {
      const minimal = await supabaseAdmin
        .from("employees")
        .update({ job_title: data.job_title || "Менеджер" })
        .eq("user_id", uid);
      if (minimal.error) throw new Error(friendlyError(minimal.error));
    }
    if (data.role !== "manager") {
      const r = await supabaseAdmin
        .from("user_roles")
        .update({ role: data.role })
        .eq("user_id", uid);
      if (r.error) throw new Error(friendlyError(r.error));
    }
    return { success: true, extras };
  });
export const saveEmployee = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => employeeEditSchema.parse(input))
  .handler(async ({ data, context }) => {
    await requireAdmin(context.supabase, context.userId);
    const { id: employeeId, ...card } = data;
    // У роли authenticated есть UPDATE только на name и phone (0005_employee_access_hardening): должность,
    // добавочный и даты идут сервисной ролью, поэтому проверка администратора выше — единственный вход сюда.
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const saved = await supabaseAdmin
      .from("employees")
      .update({
        name: card.name,
        job_title: card.job_title || "Менеджер",
        phone: card.phone,
        extension: card.extension,
        birth_date: card.birth_date || null,
        hired_at: card.hired_at || null,
      })
      .eq("id", employeeId)
      .eq("demo", false)
      .select("user_id")
      .maybeSingle();
    if (saved.error) throw new Error(friendlyError(saved.error));
    if (!saved.data) throw new Error("Сотрудник не найден");
    // Имя в шапке берётся из профиля: держим его таким же, как в карточке. Карточка уже сохранена, поэтому сбой профиля только пишем в лог.
    if (saved.data.user_id) {
      const profile = await supabaseAdmin
        .from("profiles")
        .update({ display_name: card.name })
        .eq("id", saved.data.user_id);
      if (profile.error) console.error("[crm] profile rename failed", profile.error.message);
    }
    return { success: true };
  });
export const sendPasswordLink = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ user_id: z.uuid(), origin: appOrigin }).parse(input),
  )
  .handler(async ({ data, context }) => {
    await requireAdmin(context.supabase, context.userId);
    const employee = await context.supabase
      .from("employees")
      .select("email,active")
      .eq("user_id", data.user_id)
      .single();
    if (employee.error || !employee.data.email) throw new Error("Сотрудник не найден");
    if (!employee.data.active)
      throw new Error("Доступ сотрудника заблокирован. Сначала верните доступ.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const sent = await supabaseAdmin.auth.resetPasswordForEmail(employee.data.email, {
      redirectTo: `${data.origin}/reset-password?setup=1`,
    });
    if (sent.error) {
      console.error("[crm] password link failed", sent.error.message);
      throw new Error(
        /rate limit/i.test(sent.error.message)
          ? "Слишком много писем за час. Повторите попытку позже."
          : "Не удалось отправить письмо. Повторите попытку.",
      );
    }
    return { success: true };
  });
/**
 * Администратор задаёт сотруднику новый пароль. Пароль не сохраняется в CRM и не пишется в логи:
 * он сразу уходит в Supabase Auth через сервисную роль. Свой пароль здесь менять нельзя — для этого
 * в настройках профиля есть форма со сменой текущего пароля.
 */
export const setEmployeePassword = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        user_id: z.uuid(),
        password: z
          .string()
          .min(8, "Пароль должен быть не короче 8 символов")
          .max(64, "Пароль — не длиннее 64 символов"),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await requireAdmin(context.supabase, context.userId);
    if (data.user_id === context.userId)
      throw new Error("Свой пароль меняйте в настройках профиля");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const employee = await supabaseAdmin
      .from("employees")
      .select("active,demo")
      .eq("user_id", data.user_id)
      .maybeSingle();
    if (employee.error) throw new Error(friendlyError(employee.error));
    if (!employee.data || employee.data.demo) throw new Error("Сотрудник не найден");
    if (!employee.data.active)
      throw new Error("Доступ сотрудника заблокирован. Сначала верните доступ.");
    const updated = await supabaseAdmin.auth.admin.updateUserById(data.user_id, {
      password: data.password,
    });
    if (updated.error) {
      console.error("[crm] set employee password failed", updated.error.message);
      throw new Error(
        /weak|pwned|leaked|strength/i.test(updated.error.message)
          ? "Пароль слишком простой, выберите другой"
          : /same|different/i.test(updated.error.message)
            ? "Новый пароль должен отличаться от текущего"
            : "Не удалось изменить пароль. Повторите попытку.",
      );
    }
    return { success: true };
  });
/** Lets an employee build documents with the signature and stamp. Admins always can, so their row is left alone; the role trigger also refuses a change of one's own row. */
export const setFacsimileAccess = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ user_id: z.uuid(), allowed: z.boolean() }).parse(input),
  )
  .handler(async ({ data, context }) => {
    await requireAdmin(context.supabase, context.userId);
    if (data.user_id === context.userId)
      throw new Error("Администратор всегда может формировать документы с подписью и печатью");
    const r = await context.supabase
      .from("user_roles")
      .update({ facsimile: data.allowed })
      .eq("user_id", data.user_id)
      .select("id")
      .single();
    if (r.error) {
      console.error("[crm] facsimile access failed", r.error.message);
      throw new Error(friendlyError(r.error));
    }
    return { success: true };
  });
export const setEmployeeAccess = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ user_id: z.uuid(), active: z.boolean() }).parse(input),
  )
  .handler(async ({ data, context }) => {
    await requireAdmin(context.supabase, context.userId);
    if (data.user_id === context.userId) throw new Error("Нельзя заблокировать собственный доступ");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const banned = await supabaseAdmin.auth.admin.updateUserById(data.user_id, {
      ban_duration: data.active ? "none" : "876000h",
    });
    if (banned.error) {
      console.error("[crm] access change failed", banned.error.message);
      throw new Error("Не удалось изменить доступ. Повторите попытку.");
    }
    const e = await supabaseAdmin
      .from("employees")
      .update({ active: data.active })
      .eq("user_id", data.user_id);
    if (e.error) throw new Error(friendlyError(e.error));
    // The ban stops new sign-ins and token renewal; an already issued token is cut off by crm_is_active() in every table rule and in readCrmPart (core).
    return { success: true };
  });
export const catalogSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("direction_save"), direction: directionSchema }),
  z.object({ action: z.literal("direction_delete"), id: z.uuid() }),
  z.object({ action: z.literal("service_save"), service: serviceSchema }),
  z.object({ action: z.literal("service_delete"), id: z.uuid() }),
  z.object({
    action: z.literal("service_import"),
    services: z
      .array(serviceSchema)
      .min(1, "В файле нет услуг для загрузки")
      .max(1000, "За один раз можно загрузить не больше 1000 услуг"),
  }),
]);
export type CatalogInput = z.input<typeof catalogSchema>;
// The service catalog is admin-only; the same rule is repeated in the table policies for direct requests.
export const changeCatalog = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => catalogSchema.parse(input))
  .handler(async ({ data, context }) => {
    await requireAdmin(context.supabase, context.userId);
    const db = context.supabase;
    const fail = (error: { message?: string; code?: string }) => {
      console.error("[crm] catalog change failed", error.message);
      return new Error(
        error.code === "23505" ? "Направление с таким названием уже есть" : friendlyError(error),
      );
    };
    if (data.action === "direction_save") {
      const { id: directionId, ...fields } = data.direction;
      const result = directionId
        ? await db
            .from("service_directions")
            .update(fields)
            .eq("id", directionId)
            .select("id")
            .single()
        : await db.from("service_directions").insert(fields).select("id").single();
      if (result.error) throw fail(result.error);
      return { id: result.data.id };
    }
    if (data.action === "direction_delete") {
      const used = await db
        .from("services")
        .select("id", { count: "exact", head: true })
        .eq("direction_id", data.id);
      if (used.error) throw fail(used.error);
      const children = await db
        .from("service_directions")
        .select("id", { count: "exact", head: true })
        .eq("parent_id", data.id);
      if (children.error) throw fail(children.error);
      if ((children.count ?? 0) > 0)
        throw new Error("В направлении есть поднаправления. Сначала удалите или перенесите их.");
      if ((used.count ?? 0) > 0)
        throw new Error(
          "В направлении есть услуги. Удалите их или переведите направление в архив.",
        );
      const result = await db
        .from("service_directions")
        .delete()
        .eq("id", data.id)
        .select("id")
        .single();
      if (result.error) throw fail(result.error);
      return { id: result.data.id };
    }
    // The database trigger sets the card kind from the direction, so a forged kind cannot add hours or documents outside training.
    const serviceFields = (service: z.output<typeof serviceSchema>) => ({
      direction_id: service.direction_id,
      kind: service.kind,
      name: service.name,
      description: service.description,
      price: service.price,
      currency: service.currency,
      unit: service.unit,
      hours: service.kind === "training" ? service.hours : null,
      issued_documents: service.kind === "training" ? [...service.issued_documents] : [],
      characteristics: service.characteristics,
      status: service.status,
    });
    if (data.action === "service_save") {
      const service = data.service;
      const fields = serviceFields(service);
      const result = service.id
        ? await db.from("services").update(fields).eq("id", service.id).select("id").single()
        : await db.from("services").insert(fields).select("id").single();
      if (result.error) throw fail(result.error);
      return { id: result.data.id };
    }
    if (data.action === "service_import") {
      const result = await db
        .from("services")
        .insert(data.services.map(serviceFields))
        .select("id");
      if (result.error) throw fail(result.error);
      return { id: result.data[0]?.id ?? "" };
    }
    const result = await db.from("services").delete().eq("id", data.id).select("id").single();
    if (result.error) throw fail(result.error);
    return { id: result.data.id };
  });
export const saveClient = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => clientSchema.parse(input))
  .handler(({ data, context }) => saveClientRecord(context.supabase, context.userId, data));
export const checkClientDuplicates = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => duplicateProbeSchema.parse(input))
  .handler(({ data, context }) => findDuplicates(context.supabase, data));
export const changeContact = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => contactActionSchema.parse(input))
  .handler(({ data, context }) => changeContactRecord(context.supabase, data));
const maxFileSize = 10 * 1024 * 1024;
export const uploadClientFile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => {
    if (!(input instanceof FormData)) throw new Error("Выберите файл");
    const file = input.get("file");
    const clientId = z.uuid().parse(input.get("client_id"));
    if (!(file instanceof File) || file.size === 0) throw new Error("Выберите файл");
    if (file.size > maxFileSize) throw new Error("Файл больше 10 МБ");
    return { clientId, file };
  })
  .handler(({ data, context }) =>
    storeClientFile(context.supabase, context.userId, data.clientId, data.file),
  );
export const changeClientFile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ action: z.enum(["url", "delete"]), id: z.uuid() }).parse(input),
  )
  .handler(({ data, context }) => clientFileAction(context.supabase, data.action, data.id));

export const templateSchema = z.object({
  id: z.uuid().optional(),
  name: z.string().trim().min(1, "Укажите название шаблона").max(200),
  description: z.string().trim().max(1000).default(""),
  category: z.enum(["Предложение", "Договор", "Допсоглашение"]),
  domains: z.array(z.enum(["training", "safety"])).min(1, "Выберите хотя бы один раздел"),
  client_types: z
    .array(z.enum(["Организация", "Индивидуальный предприниматель", "Физическое лицо"]))
    .max(3)
    .default([]),
  contract_types: z.array(z.enum(contractTypes)).max(2).default([]),
  status: z.enum(["draft", "active", "archived"]),
  required_vars: z.array(z.string().max(60)).max(60).default([]),
  file_name_pattern: z.string().trim().max(200).default(""),
});
export type TemplateFields = z.input<typeof templateSchema>;
const maxTemplateSize = 20 * 1024 * 1024;
export const saveTemplate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => {
    if (!(input instanceof FormData)) throw new Error("Заполните карточку шаблона");
    let raw: unknown;
    try {
      raw = JSON.parse(String(input.get("fields") ?? ""));
    } catch {
      throw new Error("Заполните карточку шаблона");
    }
    const parsed = templateSchema.safeParse(raw);
    if (!parsed.success)
      throw new Error(parsed.error.issues.map((issue) => issue.message).join("; "));
    const file = input.get("file");
    const upload = file instanceof File && file.size > 0 ? file : null;
    if (upload && upload.size > maxTemplateSize) throw new Error("Файл больше 20 МБ");
    if (upload && !/\.docx$/i.test(upload.name))
      throw new Error("Загрузите документ Word в формате .docx");
    return { ...parsed.data, file: upload };
  })
  .handler(({ data, context }) => saveTemplateRecord(context.supabase, context.userId, data));
export const changeTemplate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ action: z.enum(["url", "delete"]), id: z.uuid() }).parse(input),
  )
  .handler(({ data, context }) =>
    templateAction(context.supabase, context.userId, data.action, data.id),
  );
export const generateDocument = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ id: z.uuid(), facsimile: z.boolean().default(false) }).parse(input),
  )
  .handler(({ data, context }) =>
    generateProposal(context.supabase, context.userId, data.id, data.facsimile),
  );
export const documentPreview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ id: z.uuid(), facsimile: z.boolean().default(false) }).parse(input),
  )
  .handler(({ data, context }) =>
    proposalPreview(context.supabase, context.userId, data.id, data.facsimile),
  );
export const documentFileLink = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.uuid() }).parse(input))
  .handler(({ data, context }) => proposalFileUrl(context.supabase, context.userId, data.id));
