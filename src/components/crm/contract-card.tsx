import { tenderStatuses } from "@/lib/tender";
import { frameworkGroups } from "@/lib/framework-groups";
import { DateField } from "./date-field";
import { useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  CircleAlert,
  CircleCheck,
  Download,
  FileText,
  LoaderCircle,
  Pencil,
  Plus,
  Send,
  Trash2,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  addendumSchema,
  contractFileKinds,
  documentFlows,
  edoOperators,
  frameworkType,
  invoiceSchema,
  missingContractData,
  paymentModeLabel,
  templateFits,
  type ContractFileKind,
} from "@/lib/contract";
import {
  changeContract,
  getContractPositions,
  saveContractAddendum,
  saveContractInvoice,
  setContractFlow,
  signContractAddendum,
  uploadContractFile,
  type ContractAction,
} from "@/lib/contract.functions";
import { ServiceSelection } from "./service-selection";
import { appendServices } from "@/lib/service-selection";
import {
  canAccess,
  directoryValues,
  friendlyError,
  fullDate,
  isInvoiceFile,
  managesContractFiles,
  managesInvoices,
  money,
  todayDate,
} from "@/lib/crm-rules";
import { imageVariables } from "@/lib/docx-template";
import { facsimileAllowed } from "@/lib/organization";
import { missingMessage } from "@/lib/proposal";
import type { ContractAddendum, ContractFile, CrmData, Document } from "@/lib/crm-types";
import { DocumentPreviewDialog } from "./document-sheet";
import { parseLines, type FormState } from "./forms";
import { documentVersions, saveFile, useProposalFiles } from "./proposal-actions";
import { useCrm, useStateChange } from "./store";
import {
  positionRemainder,
  requestPreviewAmount,
  requestStatusLabel,
  reservedByPosition,
  type Request,
} from "@/lib/requests";
import {
  cancelTrainingRequest,
  deleteTrainingRequest,
  saveTrainingRequest,
  submitTrainingRequest,
} from "@/lib/requests.functions";

type UploadInput = {
  documentId: string;
  addendumId?: string | null;
  invoiceId?: string | null;
  requestId?: string | null;
  kind: ContractFileKind;
  file: File;
};
const stamp = (value: string) =>
  new Date(value).toLocaleString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Moscow",
  });
const isFileKind = (value: string): value is ContractFileKind => value in contractFileKinds;
const facsimileNote = " · с подписью и печатью";
/** The choice is made for each file: nothing is stamped unless the employee asks for it here. */
function FacsimileChoice({
  value,
  onChange,
  ready,
}: {
  value: boolean;
  onChange: (value: boolean) => void;
  ready: boolean;
}) {
  return (
    <div className="facsimile-choice">
      <label className="form-field">
        Подпись и печать учебного центра
        <select
          className="field-input"
          aria-label="Подпись и печать учебного центра"
          value={value ? "yes" : "no"}
          onChange={(event) => onChange(event.target.value === "yes")}
        >
          <option value="no">Без подписи и печати</option>
          <option value="yes">С подписью и печатью</option>
        </select>
      </label>
      <p className="form-notice">
        {!ready
          ? "В выбранном шаблоне нет мест для подписи и печати: администратор добавляет в шаблон {{uc.signature}} и {{uc.stamp}}."
          : value
            ? "Изображения попадут в просмотр и в новый файл. Это не подписание: статус договора не меняется."
            : "По умолчанию документ формируется без подписи и печати."}
      </p>
    </div>
  );
}
const notConnected = () =>
  toast.info("Отправка из CRM пока не подключена. Скачайте файл и отправьте его клиенту вручную.");

/** Actions shared by every part of the card: small server actions, uploads and the generated Word files. */
function useContractTools() {
  const { refresh } = useCrm();
  const call = useServerFn(changeContract);
  const upload = useServerFn(uploadContractFile);
  const files = useProposalFiles();
  const fail = (error: Error) => toast.error(friendlyError(error), { duration: 9000 });
  const act = useMutation({
    mutationFn: async (input: ContractAction) => {
      const result = await call({ data: input });
      if (result.url) await saveFile(result.url, result.name);
      return result;
    },
    onSuccess: (result, input) => {
      if (input.action === "file_url") return;
      refresh("documents");
      if (input.action === "addendum_generate") {
        toast.success(
          `Соглашение сформировано${input.facsimile ? " с подписью и печатью" : ""}: версия ${result.version}`,
        );
        if (result.fileId) files.download.mutate(result.fileId);
      } else toast.success("Удалено");
    },
    onError: fail,
  });
  const send = useMutation({
    mutationFn: (input: UploadInput) => {
      const body = new FormData();
      body.set("file", input.file);
      body.set("document_id", input.documentId);
      body.set("kind", input.kind);
      if (input.addendumId) body.set("addendum_id", input.addendumId);
      if (input.invoiceId) body.set("invoice_id", input.invoiceId);
      if (input.requestId) body.set("request_id", input.requestId);
      return upload({ data: body });
    },
    onSuccess: () => {
      refresh("documents");
      toast.success("Файл загружен");
    },
    onError: fail,
  });
  return { act, send, files, busy: act.isPending || send.isPending || files.pending };
}
type Tools = ReturnType<typeof useContractTools>;

function UploadButton({
  label,
  disabled,
  onPick,
}: {
  label: string;
  disabled: boolean;
  onPick: (file: File) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={disabled}
        onClick={() => input.current?.click()}
      >
        <Upload />
        {label}
      </Button>
      <input
        ref={input}
        type="file"
        hidden
        aria-label={label}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (!file) return;
          if (file.size > 20 * 1024 * 1024) {
            toast.error("Файл больше 20 МБ");
            return;
          }
          onPick(file);
        }}
      />
    </>
  );
}
function FileRows({
  files,
  tools,
  canDelete,
}: {
  files: ContractFile[];
  tools: Tools;
  canDelete: (file: ContractFile) => boolean;
}) {
  if (!files.length) return null;
  return (
    <div className="version-list">
      {files.map((file) => (
        <div className="version-row" key={file.id}>
          <div>
            <strong>{file.name}</strong>
            <small>
              {isFileKind(file.kind) ? contractFileKinds[file.kind] : file.kind} ·{" "}
              {Math.max(1, Math.round(file.size / 1024))} КБ · загружен {stamp(file.created_at)}
              {file.uploaded_by_name ? ` · ${file.uploaded_by_name}` : ""}
            </small>
          </div>
          <Button
            variant="ghost"
            size="icon"
            title={`Скачать ${file.name}`}
            disabled={tools.busy}
            onClick={() => tools.act.mutate({ action: "file_url", id: file.id })}
          >
            <Download size={15} />
          </Button>
          {canDelete(file) && (
            <Button
              variant="ghost"
              size="icon"
              title={`Удалить ${file.name}`}
              disabled={tools.busy}
              onClick={() => {
                if (window.confirm(`Удалить файл «${file.name}»?`))
                  tools.act.mutate({ action: "file_delete", id: file.id });
              }}
            >
              <Trash2 size={15} />
            </Button>
          )}
        </div>
      ))}
    </div>
  );
}
/** Права на карточке договора совпадают с RLS: правка — владелец/руководитель/админ, счета — бухгалтер/админ, файлы — владелец/руководитель/админ. */
type ContractAccess = { edit: boolean; invoices: boolean; files: boolean };
const contractAccess = (data: CrmData, contract: Document): ContractAccess => {
  const role = data.roles.find((item) => item.user_id === data.userId)?.role;
  return {
    edit: canAccess(contract.owner_id, data.userId ?? "", role ?? ""),
    invoices: managesInvoices(role),
    files: managesContractFiles(contract.owner_id, data.userId, role),
  };
};

/** Paper or EDI exchange under the contract: the row above the invoices of the accounting tab. */
function ContractFlow({ contract, editable }: { contract: Document; editable: boolean }) {
  const { refresh } = useCrm();
  const call = useServerFn(setContractFlow);
  // Пустая строка, если карточка пришла до миграции: контрол не должен становиться неуправляемым.
  const [flow, setFlow] = useState(contract.document_flow ?? "");
  const [operator, setOperator] = useState(contract.edo_operator ?? "");
  const [identifier, setIdentifier] = useState(contract.edo_identifier ?? "");
  const [error, setError] = useState("");
  const saved =
    flow === (contract.document_flow ?? "") &&
    operator === (contract.edo_operator ?? "") &&
    identifier === (contract.edo_identifier ?? "");
  // У нового договора все три поля пусты: «Сохранено» здесь означало бы, что выбор уже сделан.
  const configured = Boolean(
    contract.document_flow || contract.edo_operator || contract.edo_identifier,
  );
  const mutation = useMutation({
    mutationFn: (input: unknown) => call({ data: input as never }),
    onSuccess: (row: { document_flow: string; edo_operator: string; edo_identifier: string }) => {
      refresh("documents");
      setFlow(row.document_flow);
      setOperator(row.edo_operator);
      setIdentifier(row.edo_identifier);
      toast.success("Документооборот сохранён");
    },
    onError: (error: Error) => setError(friendlyError(error)),
  });
  const save = () => {
    setError("");
    if (flow === "ЭДО" && !operator) {
      setError("Выберите оператора ЭДО");
      return;
    }
    mutation.mutate({
      document_id: contract.id,
      document_flow: flow,
      edo_operator: operator,
      edo_identifier: identifier,
    });
  };
  return (
    <section className="contract-block" aria-label="Документооборот">
      <div className="contract-block-head">
        <h3>Документооборот</h3>
        <span className="form-notice">Бумажный обмен или ЭДО — одно значение на договор</span>
      </div>
      {error && (
        <div className="form-error" role="alert">
          {error}
        </div>
      )}
      <div className="form-grid">
        <label className="form-field">
          Вид документооборота
          <select
            className="field-input"
            value={flow}
            disabled={!editable}
            onChange={(event) => {
              setFlow(event.target.value);
              setError("");
            }}
          >
            <option value="">Не указано</option>
            {documentFlows.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
        {flow === "ЭДО" && (
          <>
            <label className="form-field">
              Оператор ЭДО *
              <select
                className="field-input"
                value={operator}
                disabled={!editable}
                onChange={(event) => setOperator(event.target.value)}
              >
                <option value="">Выберите оператора</option>
                {edoOperators.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </label>
            <label className="form-field">
              Идентификатор ЭДО
              <input
                className="field-input"
                value={identifier}
                disabled={!editable}
                onChange={(event) => setIdentifier(event.target.value)}
                maxLength={200}
                placeholder="Номер ящика, код участника или ИНН и КПП"
              />
            </label>
          </>
        )}
      </div>
      {editable ? (
        <div className="contract-actions">
          <Button type="button" size="sm" disabled={saved || mutation.isPending} onClick={save}>
            {mutation.isPending && <LoaderCircle className="animate-spin" />}
            {saved && configured ? "Сохранено" : "Сохранить"}
          </Button>
        </div>
      ) : (
        <p className="form-notice">
          Документооборот меняет ответственный менеджер или руководитель.
        </p>
      )}
    </section>
  );
}

/** Invoices of the contract itself (addendumId = null) or of one supplementary agreement. */
function Invoices({
  data,
  documentId,
  addendumId,
  tools,
  manage,
}: {
  data: CrmData;
  documentId: string;
  addendumId: string | null;
  tools: Tools;
  manage: boolean;
}) {
  const { refresh } = useCrm();
  const save = useServerFn(saveContractInvoice);
  const empty = { number: "", date: todayDate(), amount: "", comment: "" };
  const [adding, setAdding] = useState(false);
  const [values, setValues] = useState(empty);
  const [error, setError] = useState("");
  const mutation = useMutation({
    mutationFn: (input: unknown) => save({ data: input as never }),
    onSuccess: () => {
      refresh("documents");
      toast.success("Счёт добавлен");
      setValues(empty);
      setAdding(false);
    },
    onError: (e) => setError(friendlyError(e)),
  });
  const invoices = data.invoices.filter(
    (invoice) => invoice.document_id === documentId && invoice.addendum_id === addendumId,
  );
  const set = (key: keyof typeof empty) => (event: { target: { value: string } }) =>
    setValues((current) => ({ ...current, [key]: event.target.value }));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    event.stopPropagation();
    setError("");
    const parsed = invoiceSchema.safeParse({
      ...values,
      document_id: documentId,
      addendum_id: addendumId,
    });
    if (!parsed.success) {
      setError(parsed.error.issues.map((issue) => issue.message).join("; "));
      return;
    }
    mutation.mutate(parsed.data);
  };
  return (
    <div className="contract-block">
      <div className="contract-block-head">
        <h3>Счета{invoices.length ? ` · ${invoices.length}` : ""}</h3>
        {!adding && manage && (
          <Button type="button" variant="outline" size="sm" onClick={() => setAdding(true)}>
            <Plus />
            Добавить счёт
          </Button>
        )}
      </div>
      {adding && (
        <form onSubmit={submit} className="contract-inline">
          {error && (
            <div className="form-error" role="alert">
              {error}
            </div>
          )}
          <div className="form-grid">
            <label className="form-field">
              Номер счёта *
              <input
                className="field-input"
                value={values.number}
                onChange={set("number")}
                required
                maxLength={80}
              />
            </label>
            <label className="form-field">
              Дата счёта *
              <DateField
                value={values.date}
                onChange={(value) => setValues((current) => ({ ...current, date: value }))}
                required
              />
            </label>
            <label className="form-field">
              Сумма, ₽ *
              <input
                className="field-input"
                type="number"
                min={0}
                step="0.01"
                value={values.amount}
                onChange={set("amount")}
                required
              />
            </label>
            <label className="form-field">
              Комментарий или назначение
              <input
                className="field-input"
                value={values.comment}
                onChange={set("comment")}
                maxLength={1000}
              />
            </label>
          </div>
          <div className="form-footer">
            <Button type="button" variant="outline" size="sm" onClick={() => setAdding(false)}>
              Отмена
            </Button>
            <Button type="submit" size="sm" disabled={mutation.isPending}>
              {mutation.isPending && <LoaderCircle className="animate-spin" />}Сохранить счёт
            </Button>
          </div>
        </form>
      )}
      {!invoices.length && !adding && (
        <p className="form-notice">
          {manage
            ? "Счетов пока нет. Добавьте счёт и прикрепите к нему скан или электронную копию."
            : "Счетов пока нет. Счета ведёт бухгалтер."}
        </p>
      )}
      <div className="license-list">
        {invoices.map((invoice) => (
          <div className="license-card" key={invoice.id}>
            <div className="license-top">
              <div className="flex-1 min-w-0">
                <strong>
                  Счёт № {invoice.number} от {fullDate(invoice.date)}
                </strong>{" "}
                · {money(Number(invoice.amount))}
                <small className="block text-muted-foreground">
                  {invoice.comment ? `${invoice.comment} · ` : ""}добавлен{" "}
                  {stamp(invoice.created_at)}
                  {invoice.created_by_name ? ` · ${invoice.created_by_name}` : ""}
                </small>
              </div>
              {manage && (
                <UploadButton
                  label="Файл счёта"
                  disabled={tools.busy}
                  onPick={(file) =>
                    tools.send.mutate({ documentId, invoiceId: invoice.id, kind: "invoice", file })
                  }
                />
              )}
              {manage && (
                <Button
                  variant="ghost"
                  size="icon"
                  title={`Удалить счёт ${invoice.number}`}
                  disabled={tools.busy}
                  onClick={() => {
                    if (window.confirm(`Удалить счёт № ${invoice.number} вместе с его файлами?`))
                      tools.act.mutate({ action: "invoice_delete", id: invoice.id });
                  }}
                >
                  <Trash2 size={15} />
                </Button>
              )}
            </div>
            <FileRows
              files={data.contractFiles.filter((file) => file.invoice_id === invoice.id)}
              tools={tools}
              canDelete={() => manage}
            />
          </div>
        ))}
      </div>
    </div>
  );
}

/** Сохранённая позиция соглашения может быть неполной (изменение несёт только item_id + цену/количество). */
type StoredItem = {
  item_id?: string;
  name?: string;
  doc?: string;
  hours?: number;
  quantity?: number;
  price?: number | null;
  unit?: string;
  currency?: string;
  service_id?: string;
  direction_id?: string;
  direction_name?: string;
  direction_order?: number;
  service_order?: number;
};
type AddendumRow = {
  key: string;
  mode: "new" | "change";
  item_id?: string | undefined;
  name: string;
  doc: string;
  hours: number;
  quantity: number;
  price: string;
  unit: string;
  currency: string;
  service_id?: string | undefined;
  direction_id?: string | undefined;
  direction_name?: string | undefined;
  direction_order?: number | undefined;
  service_order?: number | undefined;
};
const rowKey = () => crypto.randomUUID();
function initAddendumRows(addendum: ContractAddendum | null): AddendumRow[] {
  const items = Array.isArray(addendum?.items) ? (addendum?.items as unknown as StoredItem[]) : [];
  return items.map((it) => ({
    key: it.item_id ?? rowKey(),
    mode: it.name ? "new" : "change",
    item_id: it.item_id,
    name: it.name ?? "",
    doc: it.doc ?? "",
    hours: it.hours ?? 0,
    quantity: it.quantity ?? 0,
    price: it.price === null || it.price === undefined ? "" : String(it.price),
    unit: it.unit ?? "Услуга",
    currency: it.currency ?? "Рубль",
    service_id: it.service_id,
    direction_id: it.direction_id,
    direction_name: it.direction_name,
    direction_order: it.direction_order,
    service_order: it.service_order,
  }));
}
function AddendumForm({
  data,
  contract,
  addendum,
  onClose,
}: {
  data: CrmData;
  contract: Document;
  addendum: ContractAddendum | null;
  onClose: () => void;
}) {
  const { refresh } = useCrm();
  const save = useServerFn(saveContractAddendum);
  const getPositions = useServerFn(getContractPositions);
  const clientType = data.clients.find((client) => client.id === contract.client_id)?.type;
  const templates = data.templates.filter(
    (template) =>
      template.id === addendum?.template_id ||
      templateFits(template, { category: "Допсоглашение", domain: contract.domain, clientType }),
  );
  const positions = useQuery({
    queryKey: ["contract-positions", contract.id],
    queryFn: () => getPositions({ data: { document_id: contract.id } }),
  });
  const [date, setDate] = useState(addendum?.date ?? todayDate());
  const [changes, setChanges] = useState(addendum?.changes ?? "");
  const [total, setTotal] = useState(
    addendum?.total === null || addendum?.total === undefined ? "" : String(addendum.total),
  );
  const [templateId, setTemplateId] = useState(
    addendum ? (addendum.template_id ?? "") : (templates[0]?.id ?? ""),
  );
  const [error, setError] = useState("");
  const [rows, setRows] = useState<AddendumRow[]>(() => initAddendumRows(addendum));
  const [picking, setPicking] = useState(false);
  const mutation = useMutation({
    mutationFn: (input: unknown) => save({ data: input as never }),
    onSuccess: () => {
      refresh("documents");
      toast.success(addendum ? "Соглашение сохранено" : "Дополнительное соглашение создано");
      onClose();
    },
    onError: (e) => setError(friendlyError(e)),
  });
  const setRow = (key: string, patch: Partial<AddendumRow>) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const removeRow = (key: string) => setRows((rs) => rs.filter((r) => r.key !== key));
  const addNew = () =>
    setRows((rs) => [
      ...rs,
      {
        key: rowKey(),
        mode: "new",
        name: "",
        doc: "",
        hours: 0,
        quantity: 0,
        price: "",
        unit: "Услуга",
        currency: "Рубль",
      },
    ]);
  const addChange = () =>
    setRows((rs) => [
      ...rs,
      {
        key: rowKey(),
        mode: "change",
        item_id: positions.data?.[0]?.item_id,
        name: "",
        doc: "",
        hours: 0,
        quantity: 0,
        price: "",
        unit: "Услуга",
        currency: "Рубль",
      },
    ]);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    event.stopPropagation();
    setError("");
    const items = rows.map((r) =>
      r.mode === "change"
        ? {
            item_id: r.item_id,
            price: r.price.trim() === "" ? null : Number(r.price),
            quantity: r.quantity,
          }
        : {
            item_id: r.item_id,
            name: r.name,
            doc: r.doc,
            hours: r.hours,
            quantity: r.quantity,
            price: r.price.trim() === "" ? 0 : Number(r.price),
            unit: r.unit,
            currency: r.currency,
            service_id: r.service_id,
            direction_id: r.direction_id,
            direction_name: r.direction_name,
            direction_order: r.direction_order,
            service_order: r.service_order,
          },
    );
    const parsed = addendumSchema.safeParse({
      ...(addendum ? { id: addendum.id } : {}),
      document_id: contract.id,
      date,
      changes,
      total: total.trim() === "" ? null : total,
      template_id: templateId || null,
      items,
    });
    if (!parsed.success) {
      setError(parsed.error.issues.map((issue) => issue.message).join("; "));
      return;
    }
    mutation.mutate(parsed.data);
  };
  return (
    <form onSubmit={submit} className="contract-inline">
      {error && (
        <div className="form-error" role="alert">
          {error}
        </div>
      )}
      <div className="form-grid">
        <label className="form-field">
          Номер
          <input
            className="field-input"
            value={addendum ? String(addendum.number) : "Присвоится автоматически"}
            disabled
          />
        </label>
        <label className="form-field">
          Дата соглашения *<DateField value={date} onChange={setDate} required />
        </label>
        <label className="form-field full">
          Основание или описание изменений
          <textarea
            className="field-input"
            value={changes}
            onChange={(event) => setChanges(event.target.value)}
            maxLength={5000}
          />
        </label>
        <label className="form-field">
          Новая или дополнительная стоимость, ₽
          <input
            className="field-input"
            type="number"
            min={0}
            step="0.01"
            value={total}
            onChange={(event) => setTotal(event.target.value)}
          />
        </label>
        <label className="form-field">
          Шаблон соглашения
          <select
            className="field-input"
            value={templateId}
            onChange={(event) => setTemplateId(event.target.value)}
          >
            <option value="">Без шаблона</option>
            {templates.map((template) => (
              <option key={template.id} value={template.id}>
                {template.name}
                {template.status !== "active" ? " (не активен)" : ""}
              </option>
            ))}
          </select>
          {templates.length === 0 && (
            <span className="form-notice">
              Шаблонов дополнительного соглашения пока нет: администратор добавляет их в «Настройки»
              → «Шаблоны».
            </span>
          )}
        </label>
      </div>
      <div className="contract-block">
        <div className="contract-block-head">
          <h3>Позиции соглашения</h3>
          <div className="row-actions">
            <Button type="button" variant="outline" size="sm" onClick={addNew}>
              <Plus />
              Новая позиция
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => setPicking(true)}>
              Выбрать из справочника
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={addChange}
              disabled={!positions.data?.length}
              title={positions.data?.length ? undefined : "В договоре пока нет позиций"}
            >
              <Pencil />
              Изменить позицию
            </Button>
          </div>
        </div>
        <p className="form-notice">
          Новая позиция получает постоянный item_id. Изменение ссылается на позицию договора и несёт
          новую цену и/или добавленное количество. В позициях договора соглашение учитывается только
          после подписания.
        </p>
        {rows.length === 0 && (
          <p className="form-notice">Позиций нет: соглашение меняет только текст или стоимость.</p>
        )}
        {rows.map((r) => (
          <div className="contract-inline" key={r.key}>
            <div className="form-grid">
              {r.mode === "new" ? (
                <>
                  <label className="form-field full">
                    Наименование услуги *
                    <input
                      className="field-input"
                      value={r.name}
                      onChange={(e) => setRow(r.key, { name: e.target.value })}
                      maxLength={1000}
                      required
                    />
                  </label>
                  <label className="form-field">
                    Часы
                    <input
                      className="field-input"
                      type="number"
                      min={0}
                      value={r.hours}
                      onChange={(e) => setRow(r.key, { hours: Number(e.target.value) })}
                    />
                  </label>
                  <label className="form-field">
                    Добавленное количество
                    <input
                      className="field-input"
                      type="number"
                      min={0}
                      value={r.quantity}
                      onChange={(e) => setRow(r.key, { quantity: Number(e.target.value) })}
                    />
                  </label>
                  <label className="form-field">
                    Цена, ₽
                    <input
                      className="field-input"
                      type="number"
                      min={0}
                      step="0.01"
                      value={r.price}
                      onChange={(e) => setRow(r.key, { price: e.target.value })}
                    />
                  </label>
                  <label className="form-field">
                    Ед. изм.
                    <input
                      className="field-input"
                      value={r.unit}
                      onChange={(e) => setRow(r.key, { unit: e.target.value })}
                      maxLength={40}
                    />
                  </label>
                </>
              ) : (
                <>
                  <label className="form-field full">
                    Позиция договора
                    <select
                      className="field-input"
                      value={r.item_id ?? ""}
                      onChange={(e) => setRow(r.key, { item_id: e.target.value })}
                    >
                      {(positions.data ?? []).map((p) => (
                        <option key={p.item_id} value={p.item_id}>
                          {p.name} · {money(p.price)} · кол-во {p.quantity}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="form-field">
                    Новая цена, ₽
                    <input
                      className="field-input"
                      type="number"
                      min={0}
                      step="0.01"
                      value={r.price}
                      onChange={(e) => setRow(r.key, { price: e.target.value })}
                      placeholder="Пусто — без изменения"
                    />
                  </label>
                  <label className="form-field">
                    Добавленное количество
                    <input
                      className="field-input"
                      type="number"
                      min={0}
                      value={r.quantity}
                      onChange={(e) => setRow(r.key, { quantity: Number(e.target.value) })}
                    />
                  </label>
                </>
              )}
            </div>
            <Button type="button" variant="ghost" size="sm" onClick={() => removeRow(r.key)}>
              <Trash2 size={14} />
              Убрать
            </Button>
          </div>
        ))}
      </div>
      <div className="form-footer">
        <Button type="button" variant="outline" size="sm" onClick={onClose}>
          Отмена
        </Button>
        <Button type="submit" size="sm" disabled={mutation.isPending}>
          {mutation.isPending && <LoaderCircle className="animate-spin" />}
          {addendum ? "Сохранить соглашение" : "Создать соглашение"}
        </Button>
      </div>
      {picking && (
        <ServiceSelection
          directions={data.serviceDirections}
          services={data.services}
          items={[]}
          onAdd={(services) => {
            setRows((rs) => [
              ...rs,
              ...appendServices([], services, false, data.serviceDirections).map((l) => ({
                key: rowKey(),
                mode: "new" as const,
                name: l.name,
                doc: l.doc,
                hours: l.hours,
                quantity: 0,
                price: String(l.price),
                unit: l.unit,
                currency: l.currency,
                service_id: l.service_id,
                direction_id: l.direction_id,
                direction_name: l.direction_name,
                direction_order: l.direction_order,
                service_order: l.service_order,
              })),
            ]);
            setPicking(false);
          }}
          onClose={() => setPicking(false)}
        />
      )}
    </form>
  );
}
function Addenda({
  data,
  contract,
  tools,
  allowed,
  access,
}: {
  data: CrmData;
  contract: Document;
  tools: Tools;
  allowed: boolean;
  access: ContractAccess;
}) {
  const { refresh } = useCrm();
  const sign = useServerFn(signContractAddendum);
  const getPositions = useServerFn(getContractPositions);
  const [facsimile, setFacsimile] = useState(false);
  const [form, setForm] = useState<{ addendum: ContractAddendum | null } | null>(null);
  const [signing, setSigning] = useState<{ id: string; date: string } | null>(null);
  const positions = useQuery({
    queryKey: ["contract-positions", contract.id],
    queryFn: () => getPositions({ data: { document_id: contract.id } }),
  });
  const signMutation = useMutation({
    mutationFn: (input: { id: string; date: string }) => sign({ data: input }),
    onSuccess: () => {
      refresh("documents");
      toast.success("Соглашение подписано");
      setSigning(null);
    },
    onError: (e) => toast.error(friendlyError(e), { duration: 9000 }),
  });
  const addenda = data.addenda
    .filter((addendum) => addendum.document_id === contract.id)
    .sort((a, b) => a.number - b.number);
  return (
    <div>
      <div className="contract-block-head">
        <p className="form-notice">
          Соглашение учитывается в позициях договора только после подписания. Подписанное соглашение
          нельзя изменить или удалить: правка оформляется новым соглашением.
        </p>
        {!form && access.edit && (
          <Button type="button" onClick={() => setForm({ addendum: null })}>
            <Plus />
            Создать дополнительное соглашение
          </Button>
        )}
      </div>
      {positions.data && positions.data.length > 0 && (
        <div className="contract-block">
          <div className="contract-block-head">
            <h3>Позиции договора с учётом подписанных соглашений</h3>
          </div>
          <div className="table-wrap">
            <table className="crm-table">
              <thead>
                <tr>
                  <th>Услуга</th>
                  <th>Кол-во</th>
                  <th>Цена</th>
                  <th>Сумма</th>
                  <th>Источник</th>
                </tr>
              </thead>
              <tbody>
                {positions.data.map((p) => (
                  <tr key={p.item_id}>
                    <td>{p.name}</td>
                    <td>{p.quantity}</td>
                    <td>{money(p.price)}</td>
                    <td>{money(p.summa)}</td>
                    <td>
                      {p.source_number ? `Соглашение № ${p.source_number}` : "Договор"}
                      {p.added_quantity > 0 ? ` · +${p.added_quantity}` : ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {allowed && access.edit && addenda.length > 0 && (
        <FacsimileChoice value={facsimile} onChange={setFacsimile} ready />
      )}
      {form && !form.addendum && (
        <AddendumForm
          data={data}
          contract={contract}
          addendum={null}
          onClose={() => setForm(null)}
        />
      )}
      {!addenda.length && !form && (
        <div className="empty-state">
          <FileText size={27} />
          <strong>Дополнительных соглашений нет</strong>
          <p>
            {access.edit
              ? "Создайте соглашение, чтобы оформить изменение условий договора."
              : "Соглашения оформляет ответственный менеджер или руководитель."}
          </p>
        </div>
      )}
      {addenda.map((addendum) => {
        const versions = data.documentFiles
          .filter((file) => file.addendum_id === addendum.id)
          .sort((a, b) => b.version - a.version);
        const template = data.templates.find((item) => item.id === addendum.template_id);
        const signed = !!addendum.signed_at;
        const items = Array.isArray(addendum.items)
          ? (addendum.items as unknown as StoredItem[])
          : [];
        return (
          <section className="contract-addendum" key={addendum.id}>
            <div className="contract-block-head">
              <h3>
                Дополнительное соглашение № {addendum.number} от {fullDate(addendum.date)}
              </h3>
              {access.edit && !signed && (
                <div className="row-actions">
                  <Button
                    variant="ghost"
                    size="icon"
                    title={`Изменить соглашение № ${addendum.number}`}
                    onClick={() => setForm({ addendum })}
                  >
                    <Pencil size={15} />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    title={`Удалить соглашение № ${addendum.number}`}
                    disabled={tools.busy}
                    onClick={() => {
                      if (
                        window.confirm(
                          `Удалить дополнительное соглашение № ${addendum.number} вместе с файлами и счетами?`,
                        )
                      )
                        tools.act.mutate({ action: "addendum_delete", id: addendum.id });
                    }}
                  >
                    <Trash2 size={15} />
                  </Button>
                </div>
              )}
            </div>
            {form?.addendum?.id === addendum.id && !signed ? (
              <AddendumForm
                data={data}
                contract={contract}
                addendum={addendum}
                onClose={() => setForm(null)}
              />
            ) : (
              <>
                <p className="form-notice">
                  {signed
                    ? `Подписано ${fullDate(addendum.signed_at ?? "")} · позиции договора обновлены.`
                    : "Не подписано — позиции договора пока не меняет."}
                </p>
                <p className="license-comment">
                  {addendum.changes || "Описание изменений не заполнено."}
                </p>
                {items.length > 0 && (
                  <div className="table-wrap">
                    <table className="crm-table">
                      <thead>
                        <tr>
                          <th>Услуга</th>
                          <th>Вид</th>
                          <th>Новая цена</th>
                          <th>Добавлено</th>
                        </tr>
                      </thead>
                      <tbody>
                        {items.map((it, i) => (
                          <tr key={it.item_id ?? i}>
                            <td>
                              {it.name ||
                                positions.data?.find((p) => p.item_id === it.item_id)?.name ||
                                "Позиция договора"}
                            </td>
                            <td>{it.name ? "Новая позиция" : "Изменение"}</td>
                            <td>
                              {it.price === null || it.price === undefined
                                ? "—"
                                : money(Number(it.price))}
                            </td>
                            <td>{it.quantity ?? 0}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                <p className="form-notice">
                  {addendum.total === null
                    ? "Стоимость не меняется"
                    : `Новая или дополнительная стоимость: ${money(Number(addendum.total))}`}{" "}
                  ·{" "}
                  {template
                    ? `шаблон «${template.name}», версия ${template.version}`
                    : "шаблон не выбран"}
                </p>
                {access.edit && !signed && signing?.id !== addendum.id && (
                  <div className="contract-actions">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={tools.busy}
                      onClick={() => setSigning({ id: addendum.id, date: todayDate() })}
                    >
                      <CircleCheck />
                      Подписать
                    </Button>
                  </div>
                )}
                {signing?.id === addendum.id && (
                  <div className="contract-inline">
                    <div className="form-grid">
                      <label className="form-field">
                        Дата подписания *
                        <DateField
                          value={signing.date}
                          onChange={(value) => setSigning({ id: addendum.id, date: value })}
                          required
                        />
                      </label>
                    </div>
                    <div className="form-footer">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setSigning(null)}
                      >
                        Отмена
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        disabled={signMutation.isPending}
                        onClick={() => signMutation.mutate({ id: addendum.id, date: signing.date })}
                      >
                        {signMutation.isPending && <LoaderCircle className="animate-spin" />}
                        Подписать
                      </Button>
                    </div>
                    <p className="form-notice">
                      После подписания соглашение станет неизменным и учтётся в позициях договора.
                    </p>
                  </div>
                )}
                {(access.edit || access.files) && (
                  <div className="contract-actions">
                    {access.edit && (
                      <Button
                        size="sm"
                        disabled={!template || tools.busy}
                        onClick={() =>
                          tools.act.mutate({
                            action: "addendum_generate",
                            id: addendum.id,
                            facsimile,
                          })
                        }
                      >
                        <FileText />
                        {versions.length ? "Сформировать новую версию" : "Сформировать соглашение"}
                        {facsimile ? " с подписью и печатью" : ""}
                      </Button>
                    )}
                    {access.files && (
                      <UploadButton
                        label="Скан соглашения"
                        disabled={tools.busy}
                        onPick={(file) =>
                          tools.send.mutate({
                            documentId: contract.id,
                            addendumId: addendum.id,
                            kind: "scan",
                            file,
                          })
                        }
                      />
                    )}
                  </div>
                )}
                <div className="version-list">
                  {versions.map((file) => (
                    <div className="version-row" key={file.id}>
                      <div>
                        <strong>Версия {file.version}</strong> · {stamp(file.created_at)}
                        <small>
                          {file.file_name} · шаблон «{file.template_name}», версия{" "}
                          {file.template_version}
                          {file.facsimile ? facsimileNote : ""}
                        </small>
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={tools.busy || (file.facsimile && !allowed)}
                        title={
                          file.facsimile && !allowed
                            ? "Файл с подписью и печатью скачивает сотрудник, которому администратор дал это право"
                            : undefined
                        }
                        onClick={() => tools.files.download.mutate(file.id)}
                      >
                        <Download />
                        DOCX
                      </Button>
                    </div>
                  ))}
                </div>
                <FileRows
                  files={data.contractFiles.filter(
                    (file) => file.addendum_id === addendum.id && !file.invoice_id,
                  )}
                  tools={tools}
                  canDelete={(file) => (isInvoiceFile(file) ? access.invoices : access.files)}
                />
                <Invoices
                  data={data}
                  documentId={contract.id}
                  addendumId={addendum.id}
                  tools={tools}
                  manage={access.invoices}
                />
              </>
            )}
          </section>
        );
      })}
    </div>
  );
}

const tabs = [
  ["contract", "Договор"],
  ["purchase", "Сведения о закупке"],
  ["services", "Услуги"],
  ["files", "Файлы и сканы"],
  ["invoices", "Бухгалтерия"],
  ["addenda", "Доп. соглашения"],
  ["requests", "Заявки"],
] as const;
/** The contract card: its data and Word file, uploaded scans, invoices and supplementary agreements. */
export function ContractCard({
  id,
  onClose,
  open,
}: {
  id: string;
  onClose: () => void;
  open: (state: FormState) => void;
}) {
  const { data } = useCrm();
  const tools = useContractTools();
  const change = useStateChange();
  const [tab, setTab] = useState<(typeof tabs)[number][0]>("contract");
  const [kind, setKind] = useState<ContractFileKind>("scan");
  const [facsimile, setFacsimile] = useState(false);
  const [preview, setPreview] = useState(false);
  const contract = data?.documents.find((document) => document.id === id);
  if (!data || !contract) return null;
  const tender = contract.kind === "Контракт";
  const access = contractAccess(data, contract);
  const deleteFile = (file: ContractFile) => (isInvoiceFile(file) ? access.invoices : access.files);
  const client = data.clients.find((item) => item.id === contract.client_id);
  const employee = data.employees.find((item) => item.id === contract.employee_id);
  const person = data.contacts.find((item) => item.id === contract.contact_id);
  const link = data.clientContacts.find(
    (item) => item.client_id === contract.client_id && item.contact_id === contract.contact_id,
  );
  const deal = data.deals.find((item) => item.id === contract.deal_id);
  const proposal = data.documents.find((item) => item.id === contract.proposal_id);
  const template = data.templates.find((item) => item.id === contract.template_id);
  const allowed = facsimileAllowed(data.roles.find((role) => role.user_id === data.userId));
  const places = !!template && template.variables.some((key) => imageVariables.includes(key));
  const stamped = allowed && places && facsimile;
  const versions = documentVersions(data, contract.id);
  const lines = parseLines(contract.items);
  const framework = contract.contract_type === frameworkType;
  const statuses = tender
    ? [...tenderStatuses]
    : directoryValues(data.directories, "contract_status");
  // Our own organisation card is closed to managers, so its variables are checked by the server when the file is built.
  const unfit =
    !!template &&
    template.contract_types.length > 0 &&
    !template.contract_types.includes(contract.contract_type);
  const missing = unfit
    ? ["шаблон, подходящий для этого вида договора (кнопка «Изменить»)"]
    : template
      ? missingContractData(
          {
            number: contract.number,
            date: contract.date,
            vat: contract.vat_text,
            paymentTerms: contract.payment_terms,
            comment: contract.comment,
            contractType: contract.contract_type,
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
            proposal: proposal ? { number: proposal.number, date: proposal.date } : null,
          },
          template.required_vars.filter((key) => !key.startsWith("uc.")),
        )
      : [];
  const acts = data.contractFiles.filter(
    (file) =>
      file.document_id === id && !file.addendum_id && !file.invoice_id && file.kind === "act",
  );
  const count = {
    contract: 0,
    purchase: data.contractFiles.filter(
      (file) =>
        file.document_id === id &&
        !file.addendum_id &&
        !file.invoice_id &&
        file.kind === "purchase",
    ).length,
    services: lines.length,
    files: data.contractFiles.filter(
      (file) =>
        file.document_id === id &&
        !file.addendum_id &&
        !file.invoice_id &&
        file.kind !== "act" &&
        file.kind !== "purchase",
    ).length,
    invoices:
      data.invoices.filter((invoice) => invoice.document_id === id && !invoice.addendum_id).length +
      acts.length,
    addenda: data.addenda.filter((addendum) => addendum.document_id === id).length,
    requests: (data.requests ?? []).filter((request) => request.document_id === id).length,
  };
  const plain = (
    <div className="table-wrap">
      <table className="crm-table">
        <thead>
          <tr>
            <th>Услуга</th>
            {!framework && <th>Кол-во</th>}
            <th>Ед. изм.</th>
            <th>Цена</th>
            {!framework && <th>Сумма</th>}
          </tr>
        </thead>
        <tbody>
          {framework
            ? frameworkGroups(lines).flatMap((group, index) => [
                <tr key={`group-${index}`} className="framework-group">
                  <td colSpan={3}>
                    {index + 1}. {group.name}
                  </td>
                </tr>,
                ...group.lines.map((line, position) => (
                  <tr key={`${index}-${position}`}>
                    <td>
                      {index + 1}.{position + 1} {line.name}
                    </td>
                    <td>{line.unit}</td>
                    <td>{money(line.price)}</td>
                  </tr>
                )),
              ])
            : lines.map((line, index) => (
                <tr key={index}>
                  <td>{line.name}</td>
                  {!framework && <td>{line.quantity}</td>}
                  <td>{line.unit}</td>
                  <td>{money(line.price)}</td>
                  {!framework && <td>{money(line.quantity * line.price)}</td>}
                </tr>
              ))}
          {lines.length === 0 && (
            <tr>
              <td colSpan={3}>Услуги в договор не перенесены</td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
  const latest = versions[0];
  const locked = !!latest?.facsimile && !allowed;
  const author = (userId: string | null) =>
    data.employees.find((item) => item.user_id === userId)?.name;
  return (
    <Dialog
      open
      onOpenChange={(state) => {
        if (!state) onClose();
      }}
    >
      <DialogContent className="form-dialog contract-dialog document-card-dialog">
        <header className="contract-head">
          <div className="contract-title">
            <DialogTitle className="flex gap-2 items-center">
              <FileText />
              {tender ? "Контракт" : "Договор"} № {contract.number} от {fullDate(contract.date)}
            </DialogTitle>
            <DialogDescription>{client?.short_name || client?.name}</DialogDescription>
          </div>
          <select
            className="field-input"
            aria-label={tender ? "Статус контракта" : "Статус договора"}
            value={contract.status}
            disabled={change.isPending || !access.edit}
            title={
              !access.edit ? "Статус меняет ответственный менеджер или руководитель" : undefined
            }
            onChange={(event) => {
              const state = statuses.find((status) => status === event.target.value);
              if (state) change.mutate({ entity: "document", id: contract.id, state });
            }}
          >
            {!statuses.includes(contract.status) && <option>{contract.status}</option>}
            {statuses.map((status) => (
              <option key={status}>{status}</option>
            ))}
          </select>
          <div className="contract-head-actions">
            {!tender && (
              <Button variant="outline" size="sm" onClick={() => setPreview(true)}>
                <FileText />
                Просмотреть документ
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              disabled={!access.edit}
              title={!access.edit ? "Изменяет ответственный менеджер или руководитель" : undefined}
              onClick={() => {
                onClose();
                open({ kind: "document", id: contract.id });
              }}
            >
              <Pencil />
              Изменить
            </Button>
            {!tender && (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  className="not-ready"
                  title="Отправка из CRM пока не подключена"
                  onClick={notConnected}
                >
                  <Send />
                  Отправить на почту<small>скоро</small>
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!latest || locked || tools.busy}
                  title={
                    !latest
                      ? "Файл ещё не сформирован"
                      : locked
                        ? "Файл с подписью и печатью скачивает сотрудник, которому администратор дал это право"
                        : `Версия ${latest.version} от ${stamp(latest.created_at)}`
                  }
                  onClick={() => {
                    if (latest) tools.files.download.mutate(latest.id);
                  }}
                >
                  <Download />
                  Скачать последнюю версию
                </Button>
                <Button
                  size="sm"
                  disabled={!access.edit || !template || missing.length > 0 || tools.busy}
                  title={
                    !access.edit
                      ? "Формирует ответственный менеджер или руководитель"
                      : !template
                        ? "Выберите шаблон в карточке договора"
                        : missing.length > 0
                          ? "Сначала заполните недостающие данные"
                          : undefined
                  }
                  onClick={() =>
                    tools.files.generate.mutate({ id: contract.id, facsimile: stamped })
                  }
                >
                  {tools.files.generate.isPending ? (
                    <LoaderCircle className="animate-spin" />
                  ) : (
                    <FileText />
                  )}
                  {versions.length ? "Сформировать новую версию" : "Сформировать договор"}
                  {stamped ? " с подписью и печатью" : ""}
                </Button>
              </>
            )}
          </div>
        </header>
        <div
          className="tabs-bar scroll"
          role="tablist"
          aria-label={tender ? "Разделы контракта" : "Разделы договора"}
        >
          {tabs
            .filter(([key]) => tender || (key !== "purchase" && key !== "services"))
            .map(([key, label]) => (
              <Button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                variant="ghost"
                className={tab === key ? "selected" : ""}
                onClick={() => setTab(key)}
              >
                {tender && key === "contract" ? "Основные сведения" : label}
                {count[key] > 0 && <b>{count[key]}</b>}
              </Button>
            ))}
        </div>
        {tab === "contract" && (
          <div className="document-card-body">
            <aside
              className="contract-side document-card-details"
              aria-label={tender ? "Сведения о контракте" : "Сведения о договоре"}
            >
              {!tender &&
                (missing.length > 0 ? (
                  <div className="missing-list" role="alert">
                    <CircleAlert />
                    {missingMessage(missing, "договор")}
                  </div>
                ) : template ? (
                  <div className="ready-note">
                    <CircleCheck />
                    Данных карточки достаточно, договор можно формировать.
                  </div>
                ) : (
                  <div className="missing-list" role="alert">
                    <CircleAlert />
                    Шаблон не выбран: файл Word сформировать нельзя.
                  </div>
                ))}
              <dl className="detail-fields contract-facts">
                <div>
                  <dt>Заказчик</dt>
                  <dd>{client?.name ?? "—"}</dd>
                </div>
                {!tender && (
                  <div>
                    <dt>Вид договора</dt>
                    <dd>{contract.contract_type || "—"}</dd>
                  </div>
                )}
                <div>
                  <dt>Стоимость</dt>
                  <dd>
                    {framework ? "Не фиксируется" : <strong>{money(contract.total)}</strong>} ·{" "}
                    {contract.vat_text}
                  </dd>
                </div>
                {!tender && (
                  <div>
                    <dt>Порядок оплаты</dt>
                    <dd>{contract.payment_terms || "—"}</dd>
                  </div>
                )}
                {!tender && (
                  <div>
                    <dt>Режим оплаты</dt>
                    <dd>
                      {paymentModeLabel(contract.payment_mode)}
                      {contract.status !== "Подписан" && !contract.payment_mode
                        ? " · нужен перед подписанием"
                        : ""}
                    </dd>
                  </div>
                )}
                <div>
                  <dt>Контактное лицо</dt>
                  <dd>
                    {person ? `${person.name}${link?.position ? `, ${link.position}` : ""}` : "—"}
                  </dd>
                </div>
                <div>
                  <dt>Ответственный менеджер</dt>
                  <dd>{employee?.name ?? "—"}</dd>
                </div>
                {!tender && (
                  <div>
                    <dt>Коммерческое предложение</dt>
                    <dd>
                      {proposal
                        ? `№ ${proposal.number} от ${fullDate(proposal.date)}`
                        : contract.proposal_id
                          ? "КП недоступно"
                          : "Без КП"}
                    </dd>
                  </div>
                )}
                {!tender && (
                  <div>
                    <dt>Сделка</dt>
                    <dd>{deal?.title ?? "—"}</dd>
                  </div>
                )}
                {!tender && (
                  <div>
                    <dt>Шаблон договора</dt>
                    <dd>
                      {template ? `${template.name}, версия ${template.version}` : "Не выбран"}
                    </dd>
                  </div>
                )}
                {tender && (
                  <>
                    <div>
                      <dt>Начало оказания услуг</dt>
                      <dd>{fullDate(contract.service_start ?? "")}</dd>
                    </div>
                    <div>
                      <dt>Окончание оказания услуг</dt>
                      <dd>{fullDate(contract.service_end ?? "")}</dd>
                    </div>
                  </>
                )}
                <div>
                  <dt>Комментарий</dt>
                  <dd>{contract.comment || "—"}</dd>
                </div>
              </dl>
              {!tender && allowed && access.edit && template && (
                <FacsimileChoice value={stamped} onChange={setFacsimile} ready={places} />
              )}
              {!tender && (
                <section className="side-versions">
                  <h3>Версии файла{versions.length > 0 && <b>{versions.length}</b>}</h3>
                  {versions.length === 0 ? (
                    <p className="form-notice">
                      Файл ещё не сформирован. Кнопка «Сформировать договор» — вверху окна.
                    </p>
                  ) : (
                    <p className="form-notice">
                      Каждое формирование сохраняет новую версию; прежние не меняются. Поправленный
                      вручную Word загружайте на вкладке «Файлы и сканы».
                    </p>
                  )}
                  <div className="version-list">
                    {versions.map((file) => (
                      <div className="version-row" key={file.id}>
                        <div>
                          <strong>Версия {file.version}</strong>
                          {file === latest ? " · последняя" : ""}
                          <small>
                            {stamp(file.created_at)}
                            {author(file.created_by) ? ` · ${author(file.created_by)}` : ""}
                          </small>
                          <small>
                            {file.file_name} · шаблон «{file.template_name}», версия{" "}
                            {file.template_version}
                            {file.facsimile ? facsimileNote : ""}
                          </small>
                        </div>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={tools.busy || (file.facsimile && !allowed)}
                          title={
                            file.facsimile && !allowed
                              ? "Файл с подписью и печатью скачивает сотрудник, которому администратор дал это право"
                              : undefined
                          }
                          onClick={() => tools.files.download.mutate(file.id)}
                        >
                          <Download />
                          DOCX
                        </Button>
                      </div>
                    ))}
                  </div>
                </section>
              )}
              {tender && (
                <p className="form-notice">
                  Контракт присылает заказчик. Загрузите его на вкладке «Файлы и сканы»; CRM не
                  формирует контракт по шаблону.
                </p>
              )}
            </aside>
          </div>
        )}
        {!tender && preview && (
          <DocumentPreviewDialog
            title={`Договор № ${contract.number} от ${fullDate(contract.date)}`}
            documentId={contract.id}
            {...(template ? { templateId: template.id } : {})}
            stamp={contract.updated_at}
            fallback={plain}
            facsimile={stamped}
            onClose={() => setPreview(false)}
          />
        )}
        {tender && tab === "services" && (
          <div className="contract-scroll">
            {plain}
            <div className="document-total">
              Итоговая сумма<strong>{money(contract.total)}</strong>
            </div>
          </div>
        )}
        {tender && tab === "purchase" && (
          <div className="contract-scroll">
            <dl className="detail-fields contract-facts">
              <div>
                <dt>Номер закупки</dt>
                <dd>{contract.purchase_number || "—"}</dd>
              </div>
              <div>
                <dt>Ссылка на закупку</dt>
                <dd>
                  {/^https?:\/\//i.test(contract.purchase_url) ? (
                    <a href={contract.purchase_url} target="_blank" rel="noopener noreferrer">
                      {contract.purchase_url}
                    </a>
                  ) : (
                    "—"
                  )}
                </dd>
              </div>
              <div>
                <dt>Предмет закупки</dt>
                <dd>{contract.purchase_subject || "—"}</dd>
              </div>
            </dl>
            <div className="contract-block-head">
              <h3>Файлы закупки</h3>
              {access.files && (
                <UploadButton
                  label="Загрузить файл закупки"
                  disabled={tools.busy}
                  onPick={(file) =>
                    tools.send.mutate({ documentId: contract.id, kind: "purchase", file })
                  }
                />
              )}
            </div>
            <FileRows
              files={data.contractFiles.filter(
                (file) =>
                  file.document_id === id &&
                  !file.addendum_id &&
                  !file.invoice_id &&
                  file.kind === "purchase",
              )}
              tools={tools}
              canDelete={deleteFile}
            />
            <p className="form-notice">
              До 20 МБ на файл. Изменить сведения о закупке можно кнопкой «Изменить» вверху
              карточки.
            </p>
          </div>
        )}
        {tab === "files" && (
          <div className="contract-scroll">
            <p className="form-notice">
              {tender
                ? "Загрузите контракт, полученный от заказчика, или его подписанный скан. До 20 МБ на файл."
                : "Скан подписанного договора не заменяет сформированный Word: в карточке хранятся оба файла. До 20 МБ на файл."}
            </p>
            {access.files ? (
              <div className="contract-actions">
                <select
                  className="field-input"
                  aria-label="Вид файла"
                  value={kind}
                  onChange={(event) => {
                    if (isFileKind(event.target.value)) setKind(event.target.value);
                  }}
                >
                  <option value="scan">
                    {tender ? "Скан подписанного контракта" : "Скан подписанного договора"}
                  </option>
                  <option value="edited">Отредактированный Word</option>
                  <option value="other">Другой файл</option>
                </select>
                <UploadButton
                  label="Загрузить файл"
                  disabled={tools.busy}
                  onPick={(file) => tools.send.mutate({ documentId: contract.id, kind, file })}
                />
                {tools.send.isPending && <LoaderCircle className="animate-spin" size={16} />}
              </div>
            ) : (
              <p className="form-notice">
                Файлы загружает ответственный менеджер, руководитель или администратор.
              </p>
            )}
            <FileRows
              files={data.contractFiles.filter(
                (file) =>
                  file.document_id === id &&
                  !file.addendum_id &&
                  !file.invoice_id &&
                  file.kind !== "act" &&
                  file.kind !== "purchase",
              )}
              tools={tools}
              canDelete={deleteFile}
            />
            {count.files === 0 && (
              <div className="empty-state">
                <FileText size={27} />
                <strong>Файлов пока нет</strong>
                <p>
                  {tender
                    ? "Загрузите контракт заказчика или подписанный скан."
                    : "Загрузите скан подписанного договора или другой документ."}
                </p>
              </div>
            )}
          </div>
        )}
        {tab === "invoices" && (
          <div className="contract-scroll">
            <ContractFlow contract={contract} editable={access.edit} />
            <Invoices
              data={data}
              documentId={contract.id}
              addendumId={null}
              tools={tools}
              manage={access.invoices}
            />
            <section className="contract-block" aria-label="Акты оказанных услуг">
              <div className="contract-block-head">
                <h3>Акты оказанных услуг{acts.length ? ` · ${acts.length}` : ""}</h3>
                {access.files && (
                  <UploadButton
                    label="Загрузить акт"
                    disabled={tools.busy}
                    onPick={(file) =>
                      tools.send.mutate({ documentId: contract.id, kind: "act", file })
                    }
                  />
                )}
              </div>
              <p className="form-notice">
                Прикрепите готовый акт или его скан. Можно загрузить несколько файлов, до 20 МБ
                каждый.
              </p>
              {tools.send.isPending && (
                <p role="status" className="form-notice">
                  Акт загружается…
                </p>
              )}
              <FileRows files={acts} tools={tools} canDelete={deleteFile} />
              {!acts.length && <p className="form-notice">Актов пока нет.</p>}
            </section>
          </div>
        )}
        {tab === "addenda" && (
          <div className="contract-scroll">
            <Addenda
              data={data}
              contract={contract}
              tools={tools}
              allowed={allowed}
              access={access}
            />
          </div>
        )}
        {tab === "requests" && (
          <div className="contract-scroll">
            <Requests data={data} contract={contract} tools={tools} access={access} />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Заявки на обучение по договору: список, остаток по позициям и создание черновика. */
function Requests({
  data,
  contract,
  tools,
  access,
}: {
  data: CrmData;
  contract: Document;
  tools: Tools;
  access: ContractAccess;
}) {
  const { refresh } = useCrm();
  const getPositions = useServerFn(getContractPositions);
  const submit = useServerFn(submitTrainingRequest);
  const cancel = useServerFn(cancelTrainingRequest);
  const remove = useServerFn(deleteTrainingRequest);
  const positions = useQuery({
    queryKey: ["contract-positions", contract.id],
    queryFn: () => getPositions({ data: { document_id: contract.id } }),
    enabled: !contract.demo,
  });
  const [form, setForm] = useState<{ request?: Request } | null>(null);
  const requests = (data.requests ?? []).filter((request) => request.document_id === contract.id);
  const services = (data.requestServices ?? []).filter((service) =>
    requests.some((request) => request.id === service.request_id),
  );
  const reserved = reservedByPosition(requests, services);
  // Контракт — фиксированный объём закупки: остаток ограничивает всегда; договор — только при фиксированной стоимости.
  const limited = contract.kind === "Контракт" || contract.contract_type !== frameworkType;
  const activeStatus = contract.kind === "Контракт" ? "Действует" : "Подписан";
  const canCreate = access.edit && contract.status === activeStatus && !contract.demo;
  const fail = (error: Error) => toast.error(friendlyError(error), { duration: 9000 });
  const act = useMutation({
    mutationFn: (input: { kind: "submit" | "cancel" | "delete"; id: string }) =>
      input.kind === "submit"
        ? submit({ data: { id: input.id } })
        : input.kind === "cancel"
          ? cancel({ data: { id: input.id } })
          : remove({ data: { id: input.id } }),
    onSuccess: (_r, input) => {
      refresh("requests");
      toast.success(
        input.kind === "submit"
          ? "Заявка отправлена"
          : input.kind === "cancel"
            ? "Заявка отменена"
            : "Черновик удалён",
      );
    },
    onError: fail,
  });
  const rows = positions.data ?? [];
  return (
    <div className="contract-addenda-list">
      <div className="contract-block-head">
        <h3>Заявки на обучение</h3>
        {canCreate && (
          <Button size="sm" onClick={() => setForm({})}>
            <Plus />
            Новая заявка
          </Button>
        )}
      </div>
      {!canCreate && (
        <p className="form-notice">
          {contract.status !== activeStatus
            ? contract.kind === "Контракт"
              ? "Заявки создаются только по контракту в статусе «Действует»."
              : "Заявки создаются только по договору в статусе «Подписан»."
            : "Заявки ведёт ответственный менеджер или руководитель."}
        </p>
      )}
      {rows.length > 0 && (
        <div className="table-wrap">
          <table className="crm-table">
            <thead>
              <tr>
                <th>Позиция</th>
                <th>Ед. изм.</th>
                <th>По договору</th>
                <th>Зарезервировано</th>
                <th>Остаток</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const left = positionRemainder(
                  Number(row.quantity),
                  reserved.get(row.item_id) ?? 0,
                  !limited,
                );
                return (
                  <tr key={row.item_id}>
                    <td>{row.name}</td>
                    <td>{row.unit}</td>
                    <td>{row.quantity}</td>
                    <td>{reserved.get(row.item_id) ?? 0}</td>
                    <td>{left === null ? "без ограничений" : left}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {form && (
        <RequestForm
          data={data}
          contract={contract}
          request={form.request}
          positions={rows}
          onClose={() => setForm(null)}
        />
      )}
      {requests.length === 0 && <p className="form-notice">Заявок по этому договору пока нет.</p>}
      {requests.map((request) => {
        const scans = data.contractFiles.filter((file) => file.request_id === request.id);
        const requestServices = services.filter((service) => service.request_id === request.id);
        const draft = request.status === "draft";
        return (
          <section className="contract-addendum" key={request.id}>
            <div className="contract-block-head">
              <h3>
                {request.program_name} · {request.learners_count} чел.
              </h3>
              <span className="status-badge">{requestStatusLabel(request.status)}</span>
            </div>
            <p className="form-notice">
              Сумма: {money(Number(request.amount))}
              {request.desired_start ? ` · желаемое начало ${fullDate(request.desired_start)}` : ""}
              {request.status === "registered"
                ? ` · рег. № ${request.reg_number} от ${request.reg_year} (${fullDate(request.registered_at ?? "")})`
                : ""}
            </p>
            {requestServices.length > 0 && (
              <div className="table-wrap">
                <table className="crm-table">
                  <thead>
                    <tr>
                      <th>Услуга</th>
                      <th>Кол-во</th>
                      <th>Цена</th>
                      <th>Сумма</th>
                    </tr>
                  </thead>
                  <tbody>
                    {requestServices.map((service) => (
                      <tr key={service.id}>
                        <td>{service.name}</td>
                        <td>{service.quantity}</td>
                        <td>{money(Number(service.unit_price))}</td>
                        <td>{money(Number(service.unit_price) * service.quantity)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {request.comment && <p className="license-comment">{request.comment}</p>}
            <FileRows files={scans} tools={tools} canDelete={() => access.files} />
            {access.edit && !request.demo && (
              <div className="contract-actions">
                {draft && (
                  <Button size="sm" variant="outline" onClick={() => setForm({ request })}>
                    <Pencil />
                    Изменить
                  </Button>
                )}
                {access.files && (
                  <UploadButton
                    label="Скан заявки"
                    disabled={tools.busy}
                    onPick={(file) =>
                      tools.send.mutate({
                        documentId: contract.id,
                        requestId: request.id,
                        kind: "scan",
                        file,
                      })
                    }
                  />
                )}
                {draft && (
                  <Button
                    size="sm"
                    disabled={tools.busy || act.isPending || scans.length === 0}
                    title={scans.length === 0 ? "Сначала прикрепите скан заявки" : undefined}
                    onClick={() => act.mutate({ kind: "submit", id: request.id })}
                  >
                    <Send />
                    Отправить
                  </Button>
                )}
                {request.status !== "cancelled" && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={act.isPending}
                    onClick={() => {
                      if (
                        window.confirm("Отменить заявку? Зарезервированное количество освободится.")
                      )
                        act.mutate({ kind: "cancel", id: request.id });
                    }}
                  >
                    Отменить
                  </Button>
                )}
                {draft && (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={act.isPending}
                    onClick={() => {
                      if (window.confirm("Удалить черновик заявки?"))
                        act.mutate({ kind: "delete", id: request.id });
                    }}
                  >
                    <Trash2 />
                    Удалить
                  </Button>
                )}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

/** Форма черновика заявки: программа и услуги выбираются из позиций договора, цены подставляет база. */
function RequestForm({
  data,
  contract,
  request,
  positions,
  onClose,
}: {
  data: CrmData;
  contract: Document;
  request?: Request | undefined;
  positions: readonly {
    item_id: string;
    name: string;
    unit: string;
    price: number;
    quantity: number;
  }[];
  onClose: () => void;
}) {
  const { refresh } = useCrm();
  const save = useServerFn(saveTrainingRequest);
  const programs = positions.filter((row) => row.unit === "Человек");
  const extras = positions.filter((row) => row.unit !== "Человек");
  const [itemId, setItemId] = useState(request?.item_id ?? programs[0]?.item_id ?? "");
  const [learners, setLearners] = useState(request?.learners_count ?? 1);
  const [start, setStart] = useState(request?.desired_start ?? "");
  const [comment, setComment] = useState(request?.comment ?? "");
  const [invoiceId, setInvoiceId] = useState(request?.invoice_id ?? "");
  const [quantities, setQuantities] = useState<Record<string, number>>(() =>
    Object.fromEntries(
      (data.requestServices ?? [])
        .filter((service) => service.request_id === request?.id)
        .map((service) => [service.item_id, service.quantity]),
    ),
  );
  const program = programs.find((row) => row.item_id === itemId);
  const chosen = extras
    .filter((row) => (quantities[row.item_id] ?? 0) > 0)
    .map((row) => ({ unit_price: Number(row.price), quantity: quantities[row.item_id] ?? 0 }));
  const preview = requestPreviewAmount(learners, Number(program?.price ?? 0), chosen);
  const mutation = useMutation({
    mutationFn: () =>
      save({
        data: {
          id: request?.id,
          document_id: contract.id,
          item_id: itemId,
          learners_count: learners,
          desired_start: start || null,
          comment,
          invoice_id: invoiceId || null,
          services: Object.entries(quantities)
            .filter(([, quantity]) => quantity > 0)
            .map(([item_id, quantity]) => ({ item_id, quantity })),
        },
      }),
    onSuccess: () => {
      refresh("requests");
      toast.success(request ? "Заявка обновлена" : "Черновик заявки создан");
      onClose();
    },
    onError: (error) => toast.error(friendlyError(error), { duration: 9000 }),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!itemId) {
      toast.error("Выберите программу обучения");
      return;
    }
    mutation.mutate();
  };
  return (
    <form className="contract-inline" onSubmit={submit}>
      <div className="form-grid">
        <label className="form-field full">
          Программа обучения *
          <select
            className="field-input"
            value={itemId}
            onChange={(event) => setItemId(event.target.value)}
            required
          >
            {programs.length === 0 && (
              <option value="">В договоре нет позиций с единицей «Человек»</option>
            )}
            {programs.map((row) => (
              <option key={row.item_id} value={row.item_id}>
                {row.name} · {money(Number(row.price))}
              </option>
            ))}
          </select>
        </label>
        <label className="form-field">
          Количество слушателей *
          <input
            className="field-input"
            type="number"
            min={1}
            max={100000}
            value={learners}
            onChange={(event) => setLearners(Math.max(1, Number(event.target.value) || 1))}
            required
          />
        </label>
        <label className="form-field">
          Желаемое начало
          <DateField value={start} onChange={setStart} />
        </label>
        <label className="form-field">
          Счёт
          <select
            className="field-input"
            value={invoiceId}
            onChange={(event) => setInvoiceId(event.target.value)}
          >
            <option value="">Без счёта</option>
            {data.invoices
              .filter((invoice) => invoice.document_id === contract.id)
              .map((invoice) => (
                <option key={invoice.id} value={invoice.id}>
                  № {invoice.number} от {fullDate(invoice.date)}
                </option>
              ))}
          </select>
        </label>
        <label className="form-field full">
          Комментарий
          <textarea
            className="field-input"
            rows={2}
            maxLength={3000}
            value={comment}
            onChange={(event) => setComment(event.target.value)}
          />
        </label>
      </div>
      {extras.length > 0 && (
        <div className="table-wrap">
          <table className="crm-table">
            <thead>
              <tr>
                <th>Услуга</th>
                <th>Кол-во</th>
                <th>Цена</th>
              </tr>
            </thead>
            <tbody>
              {extras.map((row) => (
                <tr key={row.item_id}>
                  <td>
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={(quantities[row.item_id] ?? 0) > 0}
                        onChange={(event) =>
                          setQuantities((current) => {
                            const next = { ...current };
                            if (event.target.checked) next[row.item_id] = current[row.item_id] ?? 1;
                            else delete next[row.item_id];
                            return next;
                          })
                        }
                      />
                      {row.name}
                    </label>
                  </td>
                  <td>
                    <input
                      className="field-input"
                      type="number"
                      min={1}
                      max={100000}
                      disabled={(quantities[row.item_id] ?? 0) === 0}
                      value={quantities[row.item_id] ?? 0}
                      onChange={(event) =>
                        setQuantities((current) => ({
                          ...current,
                          [row.item_id]: Math.max(1, Number(event.target.value) || 1),
                        }))
                      }
                    />
                  </td>
                  <td>{money(Number(row.price))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="form-notice">
        Предварительная сумма: {money(preview)}. Названия, цены и итоговую сумму сохраняет база из
        позиций договора.
      </p>
      <div className="form-footer">
        <Button type="button" variant="outline" size="sm" onClick={onClose}>
          Отмена
        </Button>
        <Button type="submit" size="sm" disabled={mutation.isPending || !itemId}>
          {mutation.isPending && <LoaderCircle className="animate-spin" />}
          {request ? "Сохранить" : "Создать черновик"}
        </Button>
      </div>
    </form>
  );
}
