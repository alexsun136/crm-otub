import { frameworkGroups } from "@/lib/framework-groups";
import { DateField } from "./date-field";
import { SearchSelect } from "./search-select";
import { ServiceSelection } from "./service-selection";
import { appendServices, directionSnapshot, restoreDirections } from "@/lib/service-selection";
import { useRef, useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Plus, Trash2, LoaderCircle, LockKeyhole, Download, Printer, FileText } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import {
  directoryValues,
  money,
  proposalTotal,
  todayDate,
  lineSchema,
  friendlyError,
  selectableServices,
  seesAllEmployees,
} from "@/lib/crm-rules";
import { saveRecord, saveSchema } from "@/lib/crm.functions";
import type { Client, CrmPart, Deal, Document, Line, Task } from "@/lib/crm-types";
import { useCrm } from "./store";
import { useCrmAuth } from "./auth";
import { ClientForm } from "./client-form";
import { documentVersions, useProposalFiles } from "./proposal-actions";
import { DocumentSheet } from "./document-sheet";
import {
  defaultValidDays,
  defaultVat,
  vatOptions,
  missingMessage,
  missingProposalData,
} from "@/lib/proposal";
import {
  contractTypesFor,
  frameworkLines,
  frameworkType,
  paymentModeNames,
  paymentModes,
  paymentOptions,
  templateFits,
} from "@/lib/contract";
import { tenderStatuses } from "@/lib/tender";
export type FormKind = "client" | "deal" | "task" | "document" | "interaction";
/** Что перезагрузить после сохранения записи: её раздел и сводку, если она меняется. */
const scopesByKind: Record<FormKind, CrmPart[]> = {
  client: ["clients", "overview"],
  deal: ["work", "overview"],
  task: ["work", "overview"],
  document: ["documents", "overview"],
  interaction: ["clients"],
};
export type FormState = {
  kind: FormKind;
  id?: string;
  clientId?: string;
  domain?: "training" | "safety";
  documentKind?: "Предложение" | "Договор" | "Контракт";
  proposalId?: string;
  /** Строка из постраничного списка: запись может не попасть в снимок, но форма должна её открыть. */
  record?: Client | Deal | Task | Document;
  /** КП из постраничного списка, по которому создаётся договор (может не быть в снимке). */
  proposal?: Document;
};
const titles: Record<FormKind, string> = {
  client: "Новый контрагент",
  deal: "Новая сделка",
  task: "Новая задача",
  document: "Новый документ",
  interaction: "Запись об общении",
};
export function RecordDialog({ form, onClose }: { form: FormState | null; onClose: () => void }) {
  const { user } = useCrmAuth();
  return (
    <Dialog
      open={!!form}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="form-dialog">
        {form &&
          (user ? (
            form.kind === "client" ? (
              <ClientForm
                key={form.id ?? "new"}
                {...(form.id ? { id: form.id } : {})}
                onClose={onClose}
              />
            ) : (
              <RecordForm key={`${form.kind}-${form.id ?? "new"}`} form={form} onClose={onClose} />
            )
          ) : (
            <>
              <DialogTitle className="flex items-center gap-2">
                <LockKeyhole size={20} />
                Вход в рабочее пространство
              </DialogTitle>
              <DialogDescription>
                Войдите, чтобы добавлять клиентов, создавать документы и сохранять изменения.
              </DialogDescription>
              <Button asChild>
                <Link to="/auth" onClick={onClose}>
                  Войти в CRM
                </Link>
              </Button>
            </>
          ))}
      </DialogContent>
    </Dialog>
  );
}
function RecordForm({ form, onClose }: { form: FormState; onClose: () => void }) {
  const { data, refresh } = useCrm();
  const { user } = useCrmAuth();
  const save = useServerFn(saveRecord);
  // Запись из постраничного списка важнее снимка: список может показать строку за пределами лимита части.
  const existing =
    form.record ??
    (form.id
      ? form.kind === "client"
        ? data?.clients.find((c) => c.id === form.id)
        : form.kind === "deal"
          ? data?.deals.find((c) => c.id === form.id)
          : form.kind === "task"
            ? data?.tasks.find((c) => c.id === form.id)
            : data?.documents.find((c) => c.id === form.id)
      : undefined);
  const defaultEmployee =
    data?.employees.find((e) => e.user_id === user?.id)?.id ?? data?.employees[0]?.id ?? "";
  const entries = data?.directories ?? [];
  const clientStatusOptions = directoryValues(entries, "client_status");
  const dealStageOptions = directoryValues(entries, "deal_stage");
  const taskStatusOptions = directoryValues(entries, "task_status");
  const documentStatusOptions = directoryValues(entries, "document_status");
  const contractStatusOptions = directoryValues(entries, "contract_status");
  // A contract made from a proposal starts as its copy; the proposal itself is only referenced.
  const proposalSource =
    !form.id && form.proposalId
      ? (form.proposal ??
        data?.documents.find((d) => d.id === form.proposalId && d.kind === "Предложение"))
      : undefined;
  const clientType = (clientId: string) => data?.clients.find((c) => c.id === clientId)?.type;
  const fitting = (kind: string, domain: string, clientId: string, contractType: string) =>
    kind === "Контракт"
      ? []
      : (data?.templates ?? []).filter((t) =>
          templateFits(t, {
            category: kind === "Договор" ? "Договор" : "Предложение",
            domain,
            clientType: clientType(clientId),
            contractType: contractType || undefined,
          }),
        );
  const pickTemplate = (kind: string, domain: string, clientId: string, contractType: string) =>
    fitting(kind, domain, clientId, contractType)[0]?.id ?? "";
  const clientSourceOptions = directoryValues(entries, "client_source");
  const [values, setValues] = useState<Record<string, string>>(() => {
    const v: Record<string, string> = {
      employee_id: defaultEmployee,
      client_id: form.clientId ?? "",
      deal_id: "",
      contact_id: "",
      status:
        form.kind === "document"
          ? (documentStatusOptions[0] ?? "Черновик")
          : form.kind === "task"
            ? (taskStatusOptions[0] ?? "Новая")
            : (clientStatusOptions[0] ?? "Новый"),
      stage: dealStageOptions[0] ?? "Новая заявка",
      priority: "Обычный",
      due_date: todayDate(),
      close_date: todayDate(),
      date: todayDate(),
      due_time: "12:00",
      kind: form.kind === "interaction" ? "Звонок" : (form.documentKind ?? "Предложение"),
      domain: form.domain ?? "training",
      payment_terms: "100% предоплата",
      payment_mode: "",
      amount: "0",
      number: "",
      template_id: "",
      valid_days: String(defaultValidDays),
      vat_text: defaultVat,
      contract_type: "",
      services_mode: "copy",
      service_start: "",
      service_end: "",
      purchase_number: "",
      purchase_url: "",
      purchase_subject: "",
    };
    if (existing)
      for (const [k, val] of Object.entries(existing))
        if (val !== null && typeof val !== "object") v[k] = String(val);
    // A new document starts with the first active template of its section, so the manager only confirms it.
    if (proposalSource)
      Object.assign(v, {
        kind: "Договор",
        proposal_id: proposalSource.id,
        client_id: proposalSource.client_id,
        contact_id: proposalSource.contact_id ?? "",
        deal_id: proposalSource.deal_id ?? "",
        employee_id: proposalSource.employee_id,
        domain: proposalSource.domain,
        vat_text: proposalSource.vat_text,
        payment_terms: proposalSource.payment_terms,
      });
    if (form.kind === "document" && !existing) {
      if (v["kind"] === "Контракт") v["status"] = tenderStatuses[0];
      if (v["kind"] === "Договор") v["status"] = contractStatusOptions[0] ?? "Черновик";
      v["template_id"] = pickTemplate(v["kind"] ?? "", v["domain"] ?? "", v["client_id"] ?? "", "");
    }
    return v;
  });
  const [items, setItems] = useState<Line[]>(() =>
    existing && "items" in existing
      ? restoreDirections(
          parseLines(existing.items),
          data?.services ?? [],
          data?.serviceDirections ?? [],
        )
      : proposalSource
        ? copyProposalLines(proposalSource.items)
        : [
            {
              name: "",
              doc: "",
              hours: 0,
              quantity: 1,
              price: 0,
              unit: "Человек",
              currency: "Рубль",
            },
          ],
  );
  const [docTab, setDocTab] = useState<"general" | "purchase" | "services">("general");
  const invalidSeen = useRef(false);
  const [selectingServices, setSelectingServices] = useState(false);
  const [error, setError] = useState("");
  const mutation = useMutation({
    mutationFn: (input: unknown) => save({ data: input }),
    onSuccess: () => {
      void refresh(...scopesByKind[form.kind]);
      toast.success(form.id ? "Изменения сохранены" : "Запись создана");
      onClose();
    },
    onError: (e) => setError(friendlyError(e)),
  });
  if (!data) return <LoaderCircle className="animate-spin" />;
  const role = data.roles.find((r) => r.user_id === user?.id)?.role;
  const employees = seesAllEmployees(role)
    ? data.employees
    : data.employees.filter((e) => e.user_id === user?.id);
  const blankLine = (quantity: number): Line => ({
    name: "",
    doc: "",
    hours: 0,
    quantity,
    price: 0,
    unit: "Услуга",
    currency: "Рубль",
  });
  // A framework contract keeps names and prices only; services of the source proposal are copied that way or left out.
  const reshape = (kind: string, before: string, type: string, mode: string) => {
    const wasFramework = before === frameworkType;
    const nowFramework = kind === "Договор" && type === frameworkType;
    const source = proposalSource ? copyProposalLines(proposalSource.items) : null;
    if (nowFramework)
      setItems((current) =>
        source
          ? mode === "none"
            ? []
            : frameworkLines(restoreDirections(source, data.services, data.serviceDirections))
          : frameworkLines(
              restoreDirections(
                current.filter((line) => line.name.trim() !== ""),
                data.services,
                data.serviceDirections,
              ),
            ),
      );
    else if (wasFramework)
      setItems(
        (current) =>
          source ??
          (current.length ? current.map((line) => ({ ...line, quantity: 1 })) : [blankLine(1)]),
      );
  };
  const update = (name: string, value: string) => {
    const next: Record<string, string> = {
      ...values,
      [name]: value,
      ...(name === "client_id" ? { deal_id: "", contact_id: "", proposal_id: "" } : {}),
    };
    if (name === "kind") {
      next["status"] =
        (value === "Контракт"
          ? tenderStatuses[0]
          : value === "Договор"
            ? contractStatusOptions[0]
            : documentStatusOptions[0]) ?? "Черновик";
      if (value !== "Договор") {
        next["proposal_id"] = "";
        next["contract_type"] = "";
      }
    }
    // A framework contract is not made with a person, so the kind is chosen again for such a customer.
    if (
      name === "client_id" &&
      !form.id &&
      next["contract_type"] === frameworkType &&
      clientType(value) === "Физическое лицо"
    )
      next["contract_type"] = "";
    // Templates differ by customer type and contract kind, so a change of either may need another template.
    if (
      form.kind === "document" &&
      (name === "kind" || name === "client_id" || name === "contract_type") &&
      (name === "kind" ||
        !fitting(
          next["kind"] ?? "",
          next["domain"] ?? "",
          next["client_id"] ?? "",
          next["contract_type"] ?? "",
        ).some((t) => t.id === next["template_id"]))
    )
      next["template_id"] = pickTemplate(
        next["kind"] ?? "",
        next["domain"] ?? "",
        next["client_id"] ?? "",
        next["contract_type"] ?? "",
      );
    if (
      form.kind === "document" &&
      !form.id &&
      (next["contract_type"] !== values["contract_type"] ||
        next["services_mode"] !== values["services_mode"])
    )
      reshape(
        next["kind"] ?? "",
        values["contract_type"] ?? "",
        next["contract_type"] ?? "",
        next["services_mode"] ?? "copy",
      );
    setError("");
    setValues(next);
  };
  const input = (name: string, label: string, type = "text", required = false, full = false) => (
    <label className={`form-field ${full ? "full" : ""}`}>
      {label}
      {required ? " *" : ""}
      {type === "date" ? (
        <DateField
          name={name}
          value={values[name] ?? ""}
          required={required}
          onChange={(value) => update(name, value)}
        />
      ) : (
        <input
          className="field-input"
          name={name}
          type={type}
          value={values[name] ?? ""}
          onChange={(e) => update(name, e.target.value)}
          required={required}
          maxLength={
            name === "number"
              ? 80
              : name === "purchase_number"
                ? 120
                : name === "purchase_url"
                  ? 1000
                  : name === "inn"
                    ? 12
                    : name === "phone"
                      ? 40
                      : 250
          }
          min={type === "number" ? 0 : undefined}
        />
      )}
    </label>
  );
  const select = (
    name: string,
    label: string,
    options: { value: string; label: string }[],
    required = false,
  ) => (
    <label className="form-field">
      {label}
      {required ? " *" : ""}
      <select
        className="field-input"
        name={name}
        value={values[name] ?? ""}
        required={required}
        onChange={(e) => update(name, e.target.value)}
      >
        <option value="">Не выбрано</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
  const simpleSelect = (name: string, label: string, options: readonly string[]) =>
    select(
      name,
      label,
      options.map((s) => ({ value: s, label: s })),
      true,
    );
  const note = (name: string, label: string) => (
    <label className="form-field full">
      {label}
      <textarea
        className="field-input"
        value={values[name] ?? ""}
        onChange={(e) => update(name, e.target.value)}
        maxLength={3000}
      />
    </label>
  );
  const responsible = select(
    "employee_id",
    "Ответственный сотрудник",
    employees.map((e) => ({ value: e.id, label: e.name })),
    true,
  );
  // The client list grows with the base, so typing narrows it instead of a long native select; ИНН is searchable too.
  const clientOptions = data.clients.map((c) => ({
    value: c.id,
    label: c.name,
    hint: c.inn ? `ИНН ${c.inn}` : "",
  }));
  const clientSelect = (required: boolean) => (
    <SearchSelect
      label="Контрагент"
      name="client_id"
      required={required}
      value={values["client_id"] ?? ""}
      onChange={(value) => update("client_id", value)}
      options={clientOptions}
    />
  );
  const client = clientSelect(true);
  const deal = select(
    "deal_id",
    "Связанная сделка",
    data.deals
      .filter((d) => d.client_id === values["client_id"])
      .map((d) => ({ value: d.id, label: d.title })),
  );
  const contactOptions = data.clientContacts
    .filter((l) => l.client_id === values["client_id"])
    .flatMap((l) => {
      const c = data.contacts.find((x) => x.id === l.contact_id);
      return c ? [{ value: c.id, label: l.position ? `${c.name} · ${l.position}` : c.name }] : [];
    });
  const participant = select(
    "contact_id",
    form.kind === "document" ? "Получатель (контактное лицо)" : "Участник со стороны контрагента",
    contactOptions,
  );
  const suitable = fitting(
    values["kind"] ?? "",
    values["domain"] ?? "",
    values["client_id"] ?? "",
    values["contract_type"] ?? "",
  );
  const framework = values["kind"] === "Договор" && values["contract_type"] === frameworkType;
  const typeOptions = contractTypesFor(clientType(values["client_id"] ?? ""));
  const templates = data.templates.filter(
    (t) => t.id === values["template_id"] || suitable.includes(t),
  );
  const linked = data.documents.find((d) => d.id === values["proposal_id"]);
  const tender = values["kind"] === "Контракт";
  const template = data.templates.find((t) => t.id === values["template_id"]);
  const proposal = values["kind"] === "Предложение";
  const available = selectableServices(data.serviceDirections, data.services);
  // A required field on the hidden tab cannot be focused by the browser, so the form opens that tab itself.
  const invalid = (event: FormEvent) => {
    if (invalidSeen.current) return;
    invalidSeen.current = true;
    window.setTimeout(() => {
      invalidSeen.current = false;
    }, 0);
    const panel =
      event.target instanceof HTMLElement ? event.target.closest<HTMLElement>("[data-tab]") : null;
    const key = panel?.dataset["tab"];
    if (key === "general" || key === "purchase" || key === "services") {
      setDocTab(key);
      setError(
        `Заполните обязательные поля на вкладке «${key === "general" ? (tender ? "Основные сведения" : "Общие сведения") : key === "purchase" ? "Сведения о закупке" : "Услуги"}»`,
      );
    }
  };
  const displayItems = framework
    ? frameworkGroups(items.map((line, index) => ({ ...line, index }))).flatMap(
        (group, groupIndex) =>
          group.lines.map((line, position) => ({
            item: items[line.index]!,
            index: line.index,
            heading: position === 0 ? `${groupIndex + 1}. ${group.name}` : "",
          })),
      )
    : items.map((item, index) => ({ item, index, heading: "" }));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setError("");
    // The picker is not a native control, so its required value is checked here and reported in Russian.
    if ((form.kind === "deal" || form.kind === "document") && !values["client_id"]) {
      setError("Выберите контрагента");
      if (form.kind === "document") setDocTab("general");
      return;
    }
    const common = {
      ...values,
      entity: form.kind,
      ...(form.id ? { id: form.id } : {}),
      client_id: values["client_id"] || null,
      deal_id: values["deal_id"] || null,
      contact_id: values["contact_id"] || null,
      ...(form.kind === "document"
        ? {
            items,
            service_start: tender ? values["service_start"] || null : null,
            service_end: tender ? values["service_end"] || null : null,
            template_id: values["template_id"] || null,
            proposal_id: values["proposal_id"] || null,
          }
        : {}),
    };
    const parsed = saveSchema.safeParse(common);
    if (!parsed.success) {
      setError(parsed.error.issues.map((i) => i.message).join("; "));
      return;
    }
    mutation.mutate(parsed.data);
  };
  const title = form.id
    ? "Редактирование"
    : form.kind === "document"
      ? tender
        ? "Новый контракт"
        : values["kind"] === "Договор"
          ? "Новый договор"
          : "Коммерческое предложение"
      : titles[form.kind];
  return (
    <>
      <DialogTitle>{title}</DialogTitle>
      <DialogDescription>
        {form.kind === "document" ? "Услуги, стоимость и условия" : "Основные сведения"}
      </DialogDescription>
      {existing?.demo && (
        <div className="form-error">Демонстрационная запись доступна только для просмотра.</div>
      )}
      {form.kind === "document" && (
        <div className="tabs-bar" role="tablist" aria-label="Разделы документа">
          {(tender
            ? ([
                ["general", "Основные сведения"],
                ["purchase", "Сведения о закупке"],
                ["services", "Услуги"],
              ] as const)
            : ([
                ["general", "Общие сведения"],
                ["services", "Услуги"],
              ] as const)
          ).map(([key, label]) => (
            <Button
              key={key}
              type="button"
              role="tab"
              aria-selected={docTab === key}
              variant="ghost"
              className={docTab === key ? "selected" : ""}
              onClick={() => setDocTab(key)}
            >
              {label}
              {key === "services" && items.length > 0 && <b>{items.length}</b>}
            </Button>
          ))}
        </div>
      )}
      <form onSubmit={submit} onInvalidCapture={invalid}>
        {error && (
          <div className="form-error" role="alert">
            {error}
          </div>
        )}
        <div
          className="form-grid"
          {...(form.kind === "document"
            ? { role: "tabpanel", "data-tab": "general", hidden: docTab !== "general" }
            : {})}
        >
          {form.kind === "deal" && (
            <>
              {input("title", "Название сделки", "text", true, true)}
              {client}
              {participant}
              {responsible}
              {input("amount", "Сумма, ₽", "number", true)}
              {simpleSelect("stage", "Этап сделки", dealStageOptions)}
              {input("close_date", "Плановая дата завершения", "date", true)}
              {note("comment", "Комментарий")}
            </>
          )}
          {form.kind === "task" && (
            <>
              {input("title", "Название задачи", "text", true, true)}
              {responsible}
              {simpleSelect("priority", "Приоритет", ["Обычный", "Высокий", "Низкий"])}
              {input("due_date", "Срок выполнения", "date", true)}
              {input("due_time", "Время", "time", true)}
              {clientSelect(false)}
              {deal}
              {simpleSelect("status", "Статус", taskStatusOptions)}
              {note("comment", "Описание задачи")}
            </>
          )}
          {form.kind === "document" && (
            <>
              {tender ? (
                input("number", "Номер контракта", "text", true)
              ) : (
                <label className="form-field">
                  Номер
                  <input
                    className="field-input"
                    value={form.id ? (values["number"] ?? "") : "Присвоится автоматически"}
                    disabled
                  />
                </label>
              )}
              {input("date", tender ? "Дата заключения" : "Дата", "date", true)}
              {!form.id &&
                !tender &&
                simpleSelect("kind", "Тип документа", ["Предложение", "Договор"])}
              {values["kind"] === "Договор" && (
                <label className="form-field">
                  Вид договора *
                  <select
                    className="field-input"
                    name="contract_type"
                    value={values["contract_type"] ?? ""}
                    required
                    disabled={!!form.id}
                    onChange={(e) => update("contract_type", e.target.value)}
                  >
                    <option value="">Не выбрано</option>
                    {typeOptions.map((o) => (
                      <option key={o} value={o}>
                        {o}
                      </option>
                    ))}
                  </select>
                  <span className="form-notice">
                    {form.id
                      ? "Вид выбирается при создании и не меняется."
                      : typeOptions.length === 1
                        ? "С физическим лицом заключается только договор с фиксированной стоимостью."
                        : "Рамочный — без количества и общей суммы; после сохранения вид изменить нельзя."}
                  </span>
                </label>
              )}
              {responsible}
              {client}
              {participant}
              {tender && (
                <>
                  {input("service_start", "Начало оказания услуг", "date", true)}
                  {input("service_end", "Окончание оказания услуг", "date", true)}
                </>
              )}
              {!tender && (
                <label className="form-field">
                  Шаблон документа
                  <select
                    className="field-input"
                    name="template_id"
                    value={values["template_id"] ?? ""}
                    onChange={(e) => update("template_id", e.target.value)}
                  >
                    <option value="">Без шаблона</option>
                    {templates.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                        {t.status !== "active" ? " (не активен)" : ""}
                      </option>
                    ))}
                  </select>
                  {template?.description ? (
                    <span className="form-notice">{template.description}</span>
                  ) : (
                    templates.length === 0 && (
                      <span className="form-notice">
                        Для этого раздела нет активных шаблонов: администратор добавляет их в
                        «Настройки» → «Шаблоны».
                      </span>
                    )
                  )}
                </label>
              )}
              {!tender && deal}
              {simpleSelect(
                "status",
                "Статус",
                tender ? tenderStatuses : proposal ? documentStatusOptions : contractStatusOptions,
              )}
              {proposal && input("valid_days", "Срок действия, календарных дней", "number", true)}
              <label className="form-field">
                Текст об НДС
                <input
                  className="field-input"
                  list="vat-options"
                  value={values["vat_text"] ?? ""}
                  onChange={(e) => update("vat_text", e.target.value)}
                  maxLength={200}
                />
                <datalist id="vat-options">
                  {vatOptions.map((o) => (
                    <option key={o} value={o} />
                  ))}
                </datalist>
              </label>
              <div className="form-field">
                <span>Новый клиент</span>
                <Button type="button" variant="outline" asChild>
                  <Link to="/clients" onClick={onClose}>
                    <Plus />
                    Перейти к контрагентам
                  </Link>
                </Button>
              </div>
              {!tender && (
                <label className="form-field full">
                  Условия оплаты *
                  <input
                    className="field-input"
                    list="payment-options"
                    value={values["payment_terms"] ?? ""}
                    onChange={(e) => update("payment_terms", e.target.value)}
                    required
                    maxLength={250}
                  />
                  <datalist id="payment-options">
                    {paymentOptions.map((o) => (
                      <option key={o} value={o} />
                    ))}
                  </datalist>
                </label>
              )}
              {values["kind"] === "Договор" && (
                <label className="form-field">
                  Режим оплаты
                  <select
                    className="field-input"
                    name="payment_mode"
                    value={values["payment_mode"] ?? ""}
                    onChange={(e) => update("payment_mode", e.target.value)}
                  >
                    <option value="">Не указан</option>
                    {paymentModes.map((m) => (
                      <option key={m} value={m}>
                        {paymentModeNames[m]}
                      </option>
                    ))}
                  </select>
                  <span className="form-notice">
                    Обязателен перед переводом договора в «Подписан».
                  </span>
                </label>
              )}
              {note(
                "comment",
                tender
                  ? "Комментарий"
                  : proposal
                    ? "Дополнительный текст в КП"
                    : "Дополнительные условия и комментарии",
              )}
              {!tender && (
                <p className="form-notice form-field full">
                  «Отправлено клиенту» — ручная отметка сотрудника. CRM не отправляет документ
                  автоматически.
                </p>
              )}
            </>
          )}
          {form.kind === "interaction" && (
            <>
              {simpleSelect("kind", "Тип общения", ["Звонок", "Письмо", "Встреча", "Заметка"])}
              {note("text", "Содержание общения")}
            </>
          )}
        </div>
        {form.kind === "document" && tender && (
          <div
            className="form-grid"
            role="tabpanel"
            data-tab="purchase"
            hidden={docTab !== "purchase"}
          >
            {input("purchase_number", "Номер закупки")}
            {input("purchase_url", "Ссылка на закупку", "url")}
            {note("purchase_subject", "Предмет закупки")}
            <p className="form-notice form-field full">
              Файлы закупки можно загрузить после сохранения контракта, на вкладке «Сведения о
              закупке» его карточки.
            </p>
          </div>
        )}
        {form.kind === "document" && (
          <div
            className="form-grid"
            role="tabpanel"
            data-tab="services"
            hidden={docTab !== "services"}
          >
            {linked && framework && !form.id && (
              <label className="form-field full">
                Услуги из КП № {linked.number}
                <select
                  className="field-input"
                  name="services_mode"
                  value={values["services_mode"] ?? "copy"}
                  onChange={(e) => update("services_mode", e.target.value)}
                >
                  <option value="copy">
                    Перенести наименования и цены (без количества и суммы)
                  </option>
                  <option value="none">Не переносить услуги</option>
                </select>
              </label>
            )}
            {linked && (
              <div className="form-field full form-notice">
                Договор создаётся на основании КП № {linked.number}:{" "}
                {framework
                  ? "в рамочный договор переносятся только наименования услуг и цены."
                  : "заказчик, услуги и цены перенесены из него."}{" "}
                Если КП изменится, договор сам не поменяется.{" "}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="mt-2"
                  onClick={() =>
                    setItems(
                      framework
                        ? frameworkLines(
                            restoreDirections(
                              copyProposalLines(linked.items),
                              data.services,
                              data.serviceDirections,
                            ),
                          )
                        : copyProposalLines(linked.items),
                    )
                  }
                >
                  Подставить услуги из КП заново
                </Button>
              </div>
            )}
            {framework && (
              <p className="form-field full form-notice">
                Рамочный договор: услуги указываются без количества и суммы, список можно оставить
                пустым.
              </p>
            )}
            <div className="document-lines">
              <div className="service-picker">
                <Button type="button" variant="outline" onClick={() => setSelectingServices(true)}>
                  <Plus />
                  Выбрать услуги
                </Button>
                <p className="form-notice">
                  Выберите несколько услуг галочками или добавьте целое направление с
                  поднаправлениями.
                </p>
              </div>
              {available.length === 0 && (
                <p className="form-notice mt-2">
                  В справочнике пока нет услуг: администратор добавляет их в «Настройки» → «Услуги».
                  Позиции можно заполнить вручную.
                </p>
              )}
              <div className="line-grid line-labels">
                <span>Наименование услуги</span>
                <span>Часы</span>
                <span>{values["domain"] === "training" ? "Слушат." : "Кол-во"}</span>
                <span className="line-unit">Ед. изм.</span>
                <span>Цена</span>
                <span className="line-sum">Сумма</span>
                <span />
              </div>
              {displayItems.map(({ item, index, heading }) => (
                <div key={index}>
                  {heading && <div className="framework-group">{heading}</div>}
                  <div className="line-grid">
                    {framework && (
                      <label className="form-field line-doc">
                        Направление услуги {index + 1} *
                        <select
                          className="field-input"
                          aria-label={`Направление услуги ${index + 1}`}
                          required
                          value={item.direction_id ?? ""}
                          onChange={(e) =>
                            setItems(
                              items.map((l, i) =>
                                i === index
                                  ? {
                                      ...l,
                                      service_id: undefined,
                                      direction_id: undefined,
                                      direction_name: undefined,
                                      direction_order: undefined,
                                      ...directionSnapshot(e.target.value, data.serviceDirections),
                                      service_order: 2147483647,
                                    }
                                  : l,
                              ),
                            )
                          }
                        >
                          <option value="">Выберите направление</option>
                          {data.serviceDirections
                            .filter((d) => d.status === "active" || d.id === item.direction_id)
                            .map((d) => (
                              <option key={d.id} value={d.id}>
                                {d.name}
                              </option>
                            ))}
                        </select>
                      </label>
                    )}
                    <input
                      aria-label={`Услуга ${index + 1}`}
                      className="field-input"
                      value={item.name}
                      required
                      maxLength={1000}
                      onChange={(e) =>
                        setItems(
                          items.map((l, i) => (i === index ? { ...l, name: e.target.value } : l)),
                        )
                      }
                    />
                    {(["hours", "quantity"] as const).map((key) =>
                      framework && key === "quantity" ? (
                        <input
                          key={key}
                          aria-label={`Количество ${index + 1}`}
                          className="field-input"
                          value="—"
                          disabled
                          readOnly
                        />
                      ) : (
                        <input
                          key={key}
                          aria-label={`${key === "hours" ? "Часы" : "Количество"} ${index + 1}`}
                          className="field-input"
                          type="number"
                          min={key === "hours" ? 0 : 1}
                          value={item[key]}
                          required
                          onChange={(e) =>
                            setItems(
                              items.map((l, i) =>
                                i === index ? { ...l, [key]: Number(e.target.value) } : l,
                              ),
                            )
                          }
                        />
                      ),
                    )}
                    <input
                      aria-label={`Единица измерения ${index + 1}`}
                      className="field-input line-unit"
                      value={item.unit}
                      maxLength={40}
                      onChange={(e) =>
                        setItems(
                          items.map((l, i) => (i === index ? { ...l, unit: e.target.value } : l)),
                        )
                      }
                    />
                    <input
                      aria-label={`Цена ${index + 1}`}
                      className="field-input"
                      type="number"
                      min={0}
                      value={item.price}
                      required
                      onChange={(e) =>
                        setItems(
                          items.map((l, i) =>
                            i === index ? { ...l, price: Number(e.target.value) } : l,
                          ),
                        )
                      }
                    />
                    <span className="line-sum text-xs">
                      {framework ? "—" : money(item.quantity * item.price)}
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      title="Удалить позицию"
                      disabled={!framework && items.length === 1}
                      onClick={() => setItems(items.filter((_, i) => i !== index))}
                    >
                      <Trash2 size={14} />
                    </Button>
                    {values["domain"] === "training" && (
                      <input
                        aria-label={`Выдаваемый документ ${index + 1}`}
                        placeholder="Выдаваемый документ"
                        className="field-input line-doc"
                        value={item.doc}
                        maxLength={600}
                        onChange={(e) =>
                          setItems(
                            items.map((l, i) => (i === index ? { ...l, doc: e.target.value } : l)),
                          )
                        }
                      />
                    )}
                  </div>
                </div>
              ))}
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-3"
                onClick={() => setItems([...items, blankLine(framework ? 0 : 1)])}
              >
                <Plus />
                Добавить позицию вручную
              </Button>
              <p className="form-notice mt-2">
                Позиция, добавленная вручную, и изменённая цена остаются только в этом документе:
                справочник услуг не меняется. Новую услугу в справочник добавляет администратор в
                «Настройки» → «Услуги».
              </p>
              <div className="document-total">
                Итоговая сумма
                <strong>{framework ? "Не фиксируется" : money(proposalTotal(items))}</strong>
              </div>
            </div>
          </div>
        )}
        <div className="form-footer">
          <Button type="button" variant="outline" onClick={onClose}>
            Отмена
          </Button>
          <Button disabled={mutation.isPending || existing?.demo} type="submit">
            {mutation.isPending && <LoaderCircle className="animate-spin" />}
            {form.id ? "Сохранить изменения" : "Сохранить"}
          </Button>
        </div>
      </form>
      {selectingServices && (
        <ServiceSelection
          directions={data.serviceDirections}
          services={data.services}
          items={items}
          onAdd={(services) => {
            setItems((current) =>
              appendServices(current, services, framework, data.serviceDirections),
            );
            setError("");
          }}
          onClose={() => setSelectingServices(false)}
        />
      )}
    </>
  );
}
export function parseLines(value: unknown): Line[] {
  const parsed = lineSchema.array().safeParse(value);
  return parsed.success ? parsed.data : [];
}
/** Копия позиций КП для нового договора: item_id сбрасывается, сервер присвоит новые постоянные идентификаторы. */
export function copyProposalLines(value: unknown): Line[] {
  return parseLines(value).map((line) => ({ ...line, item_id: undefined }));
}
export function DocumentPreview({
  document,
  onClose,
}: {
  document: Document | null;
  onClose: () => void;
}) {
  const { data } = useCrm();
  const files = useProposalFiles();
  if (!document) return null;
  const client = data?.clients.find((c) => c.id === document.client_id);
  const employee = data?.employees.find((e) => e.id === document.employee_id);
  const lines = parseLines(document.items);
  const template = data?.templates.find((t) => t.id === document.template_id);
  const versions = data ? documentVersions(data, document.id) : [];
  const link = data?.clientContacts.find(
    (l) => l.client_id === document.client_id && l.contact_id === document.contact_id,
  );
  const person = data?.contacts.find((c) => c.id === document.contact_id);
  const missing = template
    ? missingProposalData(
        {
          number: document.number,
          date: document.date,
          validDays: document.valid_days,
          vat: document.vat_text,
          extra: document.comment,
          lines,
          client: client ?? null,
          contact: person
            ? {
                name: person.name,
                phone: person.phone,
                email: person.email,
                position: link?.position ?? "",
              }
            : null,
          manager: employee ?? null,
        },
        template.required_vars,
      )
    : [];
  const plain = (
    <div className="print-document">
      <BrandText />
      <h2 className="mt-5 font-bold text-lg">
        {document.kind === "Договор" ? "Договор оказания услуг" : "Коммерческое предложение"}
      </h2>
      <p className="mt-2 text-muted-foreground">
        № {document.number} от {new Date(document.date).toLocaleDateString("ru-RU")}
      </p>
      <p className="mt-5">
        Заказчик: <strong>{client?.name}</strong>
      </p>
      {person && (
        <p>
          Получатель: {person.name}
          {link?.position ? `, ${link.position}` : ""}
        </p>
      )}
      <div className="table-wrap mt-5">
        <table className="crm-table">
          <thead>
            <tr>
              <th>Услуга</th>
              <th>Часы</th>
              <th>Кол-во</th>
              <th>Ед. изм.</th>
              <th>Цена</th>
              <th>Сумма</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={i}>
                <td>
                  {l.name}
                  {l.doc && <small className="block text-muted-foreground">{l.doc}</small>}
                </td>
                <td>{l.hours || "—"}</td>
                <td>{l.quantity}</td>
                <td>{l.unit}</td>
                <td>{money(l.price)}</td>
                <td>{money(l.quantity * l.price)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="document-total">
        Итого<strong>{money(document.total)}</strong>
      </div>
      {document.kind === "Предложение" && (
        <p>
          Срок действия: {document.valid_days} дн. · {document.vat_text}
        </p>
      )}
      <p>Условия оплаты: {document.payment_terms}</p>
      <p className="mt-3">{document.comment}</p>
      <p className="mt-6 text-muted-foreground">Ответственный менеджер: {employee?.name}</p>
    </div>
  );
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
    >
      <DialogContent
        className={template && !document.demo ? "form-dialog sheet-dialog" : "form-dialog"}
      >
        <DialogTitle className="flex gap-2 items-center">
          <FileText />
          {document.kind} № {document.number}
        </DialogTitle>
        <DialogDescription>{client?.name}</DialogDescription>
        {template && !document.demo ? (
          <DocumentSheet
            key={`${document.id}:${document.updated_at}`}
            documentId={document.id}
            templateId={template.id}
            stamp={document.updated_at}
            fallback={plain}
          />
        ) : (
          plain
        )}
        {!document.demo && (
          <section className="mt-5">
            <h3 className="text-sm font-bold">Файлы документа</h3>
            {!template ? (
              <p className="form-notice">
                Чтобы видеть документ в оформлении шаблона и сформировать файл Word, выберите шаблон
                в карточке документа.
              </p>
            ) : (
              <p className="form-notice">
                Шаблон: {template.name}, версия {template.version}. Каждое формирование сохраняет
                новую версию файла; прежние версии не меняются.
              </p>
            )}
            {missing.length > 0 && (
              <div className="missing-list" role="alert">
                {missingMessage(missing)}
              </div>
            )}
            <div className="version-list">
              {versions.map((f) => (
                <div className="version-row" key={f.id}>
                  <div>
                    <strong>Версия {f.version}</strong> ·{" "}
                    {new Date(f.created_at).toLocaleString("ru-RU", {
                      day: "2-digit",
                      month: "2-digit",
                      year: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                      timeZone: "Europe/Moscow",
                    })}
                    <small>
                      {f.file_name} · шаблон «{f.template_name}», версия {f.template_version}
                    </small>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={files.pending}
                    onClick={() => files.download.mutate(f.id)}
                  >
                    <Download />
                    DOCX
                  </Button>
                </div>
              ))}
            </div>
          </section>
        )}
        <div className="form-footer">
          <Button variant="outline" onClick={() => window.print()}>
            <Printer />
            Печать
          </Button>
          {!document.demo && (
            <Button
              disabled={!template || missing.length > 0 || files.pending}
              onClick={() => files.generate.mutate({ id: document.id })}
            >
              {files.generate.isPending ? <LoaderCircle className="animate-spin" /> : <FileText />}
              {versions.length ? "Сформировать новую версию" : "Сформировать документ"}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
function BrandText() {
  return <div className="font-bold">Учебный центр «Управление Безопасности»</div>;
}
