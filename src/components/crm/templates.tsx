import { useRef, useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Copy, Download, FileText, LoaderCircle, Pencil, Plus, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { clientTypes, friendlyError, type ClientType } from "@/lib/crm-rules";
import { contractTypes, defaultFileNames, type ContractType } from "@/lib/contract";
import { changeTemplate, saveTemplate, templateSchema } from "@/lib/crm.functions";
import {
  inspectTemplate,
  isImageVariable,
  templateVariables,
  variableLabel,
  type TemplateCheck,
} from "@/lib/docx-template";
import type { CrmData, DocumentTemplate } from "@/lib/crm-types";
import { useCrm } from "./store";
import { saveFile } from "./proposal-actions";

export const templateStatusNames = {
  draft: "Черновик",
  active: "Активен",
  archived: "В архиве",
} as const;
export const templateCategoryNames = {
  Предложение: "Коммерческие предложения",
  Договор: "Договоры",
  Допсоглашение: "Дополнительные соглашения",
} as const;
export const domainNames = { training: "Обучение", safety: "Охрана труда" } as const;
type Status = keyof typeof templateStatusNames;
type Category = keyof typeof templateCategoryNames;
type Domain = keyof typeof domainNames;
const groups = [...new Set(templateVariables.map((v) => v.group))];
const isStatus = (value: string): value is Status => value in templateStatusNames;
const isCategory = (value: string): value is Category => value in templateCategoryNames;
const isDomain = (value: string): value is Domain => value in domainNames;
// Optional by nature: a manager may leave the extra text empty, and a recipient contact is not in every template.
const optionalByDefault = new Set([
  "kp.dop",
  "contract.comment",
  "contract.type",
  "signer.power_of_attorney",
  "customer.kpp",
  "customer.postal_address",
  "customer.phone",
  "customer.email",
  "customer.passport_series",
  "customer.passport_number",
  "customer.passport_issued_by",
  "customer.passport_issue_date",
  "customer.passport_department_code",
  "customer.birth_date",
  "customer.registration_address",
  "agreement.total",
  "agreement.total_words",
  "kp.number",
  "kp.date",
]);
const isClientType = (value: string): value is ClientType =>
  clientTypes.some((type) => type === value);
const isContractType = (value: string): value is ContractType =>
  contractTypes.some((type) => type === value);

export function TemplateSettings({ data }: { data: CrmData }) {
  const admin = data.roles.some((role) => role.user_id === data.userId && role.role === "admin");
  const [form, setForm] = useState<{ template: DocumentTemplate | null } | null>(null);
  const { refresh } = useCrm();
  const call = useServerFn(changeTemplate);
  const action = useMutation({
    mutationFn: async (input: { action: "url" | "delete"; id: string }) => {
      const result = await call({ data: input });
      if (result.url) await saveFile(result.url, result.name);
    },
    onSuccess: (_result, input) => {
      if (input.action === "delete") {
        refresh("documents");
        toast.success("Шаблон удалён");
      }
    },
    onError: (error) => toast.error(friendlyError(error)),
  });
  const remove = (template: DocumentTemplate) => {
    if (
      window.confirm(`Удалить шаблон «${template.name}»? Уже сформированные документы сохранятся.`)
    )
      action.mutate({ action: "delete", id: template.id });
  };
  return (
    <div role="tabpanel" id="settings-templates-panel" aria-labelledby="settings-templates-tab">
      <div className="template-heading">
        <div>
          <h2>Шаблоны документов</h2>
          <p className="form-notice">
            {admin
              ? "Документ Word с переменными. Менеджер выбирает шаблон в КП, договоре или дополнительном соглашении, CRM подставляет данные и формирует файл."
              : "Шаблоны настраивает администратор. Вы выбираете подходящий шаблон при создании КП или договора."}
          </p>
        </div>
        {admin && (
          <Button onClick={() => setForm({ template: null })}>
            <Plus />
            Создать шаблон
          </Button>
        )}
      </div>
      <div className="template-list">
        {data.templates.map((template) => (
          <article className="template-row" key={template.id}>
            <FileText size={17} className="text-muted-foreground shrink-0" />
            <div className="template-name">
              <strong>{template.name}</strong>
              <small>
                {template.domains
                  .filter(isDomain)
                  .map((d) => domainNames[d])
                  .join(", ")}{" "}
                ·{" "}
                {template.client_types.length
                  ? template.client_types.join(", ")
                  : "для любых заказчиков"}
                {template.category === "Договор"
                  ? ` · ${template.contract_types.length ? template.contract_types.map((type) => type.toLowerCase()).join(", ") : "любой вид договора"}`
                  : ""}{" "}
                · версия {template.version}
                {template.description ? ` · ${template.description}` : ""}
              </small>
            </div>
            <span className="status-badge blue">
              {isCategory(template.category)
                ? templateCategoryNames[template.category]
                : template.category}
            </span>
            <span className={`status-badge ${template.status === "active" ? "" : "neutral"}`}>
              {isStatus(template.status) ? templateStatusNames[template.status] : template.status}
            </span>
            {admin && (
              <div className="template-actions">
                <Button
                  variant="ghost"
                  size="icon"
                  title="Скачать файл шаблона"
                  disabled={!template.file_path || action.isPending}
                  onClick={() => action.mutate({ action: "url", id: template.id })}
                >
                  <Download size={15} />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  title="Изменить шаблон"
                  onClick={() => setForm({ template })}
                >
                  <Pencil size={15} />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  title="Удалить шаблон"
                  disabled={action.isPending}
                  onClick={() => remove(template)}
                >
                  <Trash2 size={15} />
                </Button>
              </div>
            )}
          </article>
        ))}
      </div>
      {data.templates.length === 0 && (
        <div className="empty-state">
          <FileText size={27} />
          <strong>Шаблонов пока нет</strong>
          <p>
            {admin
              ? "Создайте первый шаблон: загрузите документ Word с переменными."
              : "Администратор ещё не добавил шаблоны."}
          </p>
        </div>
      )}
      <Dialog
        open={!!form}
        onOpenChange={(open) => {
          if (!open) setForm(null);
        }}
      >
        <DialogContent className="form-dialog">
          {form && (
            <TemplateForm
              key={form.template?.id ?? "new"}
              template={form.template}
              onClose={() => setForm(null)}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function TemplateForm({
  template,
  onClose,
}: {
  template: DocumentTemplate | null;
  onClose: () => void;
}) {
  const { refresh } = useCrm();
  const save = useServerFn(saveTemplate);
  const fileInput = useRef<HTMLInputElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const [tab, setTab] = useState<"settings" | "variables" | "filename">("settings");
  const [name, setName] = useState(template?.name ?? "");
  const [description, setDescription] = useState(template?.description ?? "");
  const [category, setCategory] = useState<Category>(
    template && isCategory(template.category) ? template.category : "Предложение",
  );
  const [domains, setDomains] = useState<Domain[]>(
    template ? template.domains.filter(isDomain) : ["training"],
  );
  const [status, setStatus] = useState<Status>(
    template && isStatus(template.status) ? template.status : "draft",
  );
  const [required, setRequired] = useState<string[]>(template?.required_vars ?? []);
  const [pattern, setPattern] = useState(template?.file_name_pattern ?? "");
  const [types, setTypes] = useState<ClientType[]>(
    template ? template.client_types.filter(isClientType) : [],
  );
  const [kinds, setKinds] = useState<ContractType[]>(
    template ? template.contract_types.filter(isContractType) : [],
  );
  const [file, setFile] = useState<File | null>(null);
  const [check, setCheck] = useState<TemplateCheck | null>(null);
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const variables = check?.ok ? check.variables : (template?.variables ?? []);
  const mutation = useMutation({
    mutationFn: (body: FormData) => save({ data: body }),
    onSuccess: () => {
      refresh("documents");
      toast.success(template ? "Шаблон сохранён" : "Шаблон создан");
      onClose();
    },
    onError: (e) => setError(friendlyError(e)),
  });
  const pick = async (picked: File | undefined) => {
    if (!picked) return;
    setError("");
    if (!/\.docx$/i.test(picked.name)) {
      setFile(null);
      setCheck({
        ok: false,
        variables: [],
        unknown: [],
        error: "Загрузите документ Word в формате .docx",
      });
      return;
    }
    if (picked.size > 20 * 1024 * 1024) {
      setFile(null);
      setCheck({ ok: false, variables: [], unknown: [], error: "Файл больше 20 МБ" });
      return;
    }
    const result = inspectTemplate(new Uint8Array(await picked.arrayBuffer()));
    setCheck(result);
    setFile(result.ok ? picked : null);
    if (result.ok)
      setRequired(
        result.variables.filter(
          (v) => !optionalByDefault.has(v) && !v.startsWith("cont.") && !v.startsWith("contact."),
        ),
      );
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setError("");
    if (check && !check.ok) {
      setError("Исправьте файл шаблона и загрузите его заново");
      setTab("settings");
      return;
    }
    if (status === "active" && !file && !template?.file_path) {
      setError("Загрузите файл шаблона, прежде чем делать его активным");
      setTab("settings");
      return;
    }
    const parsed = templateSchema.safeParse({
      ...(template ? { id: template.id } : {}),
      name,
      description,
      category,
      domains,
      client_types: types,
      contract_types: category === "Договор" ? kinds : [],
      status,
      required_vars: required.filter((v) => variables.includes(v) && !isImageVariable(v)),
      file_name_pattern: pattern,
    });
    if (!parsed.success) {
      setError(parsed.error.issues.map((issue) => issue.message).join("; "));
      setTab("settings");
      return;
    }
    const body = new FormData();
    body.set("fields", JSON.stringify(parsed.data));
    if (file) body.set("file", file);
    mutation.mutate(body);
  };
  const copy = async (key: string) => {
    try {
      await navigator.clipboard.writeText(`{{${key}}}`);
      toast.success(`Скопировано: {{${key}}}`);
    } catch {
      toast.error("Не удалось скопировать. Выделите переменную и скопируйте вручную.");
    }
  };
  const insert = (key: string) => {
    const input = nameInput.current;
    const at = input?.selectionStart ?? pattern.length;
    setPattern(`${pattern.slice(0, at)}{{${key}}}${pattern.slice(input?.selectionEnd ?? at)}`);
    input?.focus();
  };
  const toggle = <T,>(list: T[], value: T) =>
    list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
  const tabs = [
    ["settings", "Настройка шаблона"],
    ["variables", "Переменные"],
    ["filename", "Настройка имени"],
  ] as const;
  return (
    <>
      <DialogTitle>{template ? "Шаблон документа" : "Новый шаблон"}</DialogTitle>
      <DialogDescription>
        {template
          ? `Версия ${template.version}. Новый файл создаёт следующую версию; уже сформированные документы не меняются.`
          : "Документ Word с переменными, по которому CRM формирует файлы."}
      </DialogDescription>
      <div className="tabs-bar" role="tablist" aria-label="Разделы шаблона">
        {tabs.map(([key, label]) => (
          <Button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            variant="ghost"
            className={tab === key ? "selected" : ""}
            onClick={() => setTab(key)}
          >
            {label}
          </Button>
        ))}
      </div>
      <form onSubmit={submit}>
        {error && (
          <div className="form-error" role="alert">
            {error}
          </div>
        )}
        {tab === "settings" && (
          <div className="form-grid">
            <label className="form-field full">
              Название *
              <input
                className="field-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                maxLength={200}
                placeholder="КП на обучение — стандартное"
              />
            </label>
            <label className="form-field">
              Категория документа *
              <select
                className="field-input"
                value={category}
                onChange={(e) => {
                  if (isCategory(e.target.value)) setCategory(e.target.value);
                }}
              >
                {Object.entries(templateCategoryNames).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className="form-field">
              Статус *
              <select
                className="field-input"
                value={status}
                onChange={(e) => {
                  if (isStatus(e.target.value)) setStatus(e.target.value);
                }}
              >
                {Object.entries(templateStatusNames).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <fieldset className="form-field full template-checks">
              <legend>Разделы, где доступен шаблон *</legend>
              {Object.entries(domainNames).map(([value, label]) => (
                <label key={value}>
                  <input
                    type="checkbox"
                    checked={isDomain(value) && domains.includes(value)}
                    onChange={() => {
                      if (isDomain(value)) setDomains(toggle(domains, value));
                    }}
                  />
                  {label}
                </label>
              ))}
            </fieldset>
            <fieldset className="form-field full template-checks">
              <legend>Для каких заказчиков (не отмечено — для любых)</legend>
              {clientTypes.map((type) => (
                <label key={type}>
                  <input
                    type="checkbox"
                    checked={types.includes(type)}
                    onChange={() => setTypes(toggle(types, type))}
                  />
                  {type}
                </label>
              ))}
            </fieldset>
            {category === "Договор" && (
              <fieldset className="form-field full template-checks">
                <legend>Для каких видов договора (не отмечено — для любых)</legend>
                {contractTypes.map((type) => (
                  <label key={type}>
                    <input
                      type="checkbox"
                      checked={kinds.includes(type)}
                      onChange={() => setKinds(toggle(kinds, type))}
                    />
                    {type}
                  </label>
                ))}
              </fieldset>
            )}
            <label className="form-field full">
              Описание
              <textarea
                className="field-input"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                maxLength={1000}
                placeholder="Подсказка менеджеру: когда использовать этот шаблон"
              />
            </label>
            <div className="form-field full">
              Файл шаблона (.docx){!template?.file_path && " *"}
              <button
                type="button"
                className={`template-drop ${dragging ? "dragging" : ""}`}
                onClick={() => fileInput.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  void pick(e.dataTransfer.files[0]);
                }}
              >
                <Upload size={18} />
                <strong>
                  {file
                    ? file.name
                    : template?.file_name
                      ? `Сейчас: ${template.file_name}`
                      : "Перетащите сюда файл либо нажмите на поле"}
                </strong>
                <span>
                  {file || template?.file_name
                    ? "Нажмите, чтобы заменить файл"
                    : "Максимальный размер файла: 20 МБ"}
                </span>
              </button>
              <input
                ref={fileInput}
                type="file"
                accept=".docx"
                hidden
                aria-label="Файл шаблона"
                onChange={(e) => {
                  void pick(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
              {check && !check.ok && (
                <div className="form-error mt-2" role="alert">
                  {check.error}
                </div>
              )}
              {check?.ok && (
                <p className="form-notice">
                  Файл проверен: найдено переменных — {check.variables.length}, все распознаны.
                </p>
              )}
            </div>
            {variables.length > 0 && (
              <fieldset className="form-field full template-checks columns">
                <legend>Обязательные переменные — без них документ не формируется</legend>
                {variables
                  .filter((key) => !isImageVariable(key))
                  .map((key) => (
                    <label key={key}>
                      <input
                        type="checkbox"
                        checked={required.includes(key)}
                        onChange={() => setRequired(toggle(required, key))}
                      />
                      <span>
                        {variableLabel(key)} <code>{`{{${key}}}`}</code>
                      </span>
                    </label>
                  ))}
              </fieldset>
            )}
          </div>
        )}
        {tab === "variables" && (
          <div>
            <p className="form-notice mb-3">
              Скопируйте переменную и вставьте её в документ Word в нужное место, сохраните документ
              в формате .docx и загрузите его на вкладке «Настройка шаблона». Переменные строки
              таблицы ставятся в одну строку таблицы — она повторится для каждой программы.
            </p>
            <div className="variable-list">
              {groups.map((group) => (
                <div className="variable-group" key={group}>
                  <h3>{group}</h3>
                  {templateVariables
                    .filter((v) => v.group === group)
                    .map((v) => (
                      <div className="variable-row" key={v.key}>
                        <code>{`{{${v.key}}}`}</code>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          title={`Скопировать {{${v.key}}}`}
                          onClick={() => void copy(v.key)}
                        >
                          <Copy size={14} />
                        </Button>
                        <span>{v.label}</span>
                      </div>
                    ))}
                </div>
              ))}
            </div>
          </div>
        )}
        {tab === "filename" && (
          <div>
            <label className="form-field">
              Название файла
              <input
                ref={nameInput}
                className="field-input"
                value={pattern}
                onChange={(e) => setPattern(e.target.value)}
                maxLength={200}
                placeholder={defaultFileNames[category]}
              />
            </label>
            <p className="form-notice mb-3">
              Нажмите на переменную, чтобы добавить её в название. Пустое поле — название «
              {defaultFileNames[category]}».
            </p>
            <div className="variable-list">
              {groups
                .filter((group) => group !== "Строка таблицы программ")
                .map((group) => (
                  <div className="variable-group" key={group}>
                    <h3>{group}</h3>
                    {templateVariables
                      .filter((v) => v.group === group && v.key !== "kp.dop")
                      .map((v) => (
                        <div className="variable-row" key={v.key}>
                          <button
                            type="button"
                            className="variable-pick"
                            onClick={() => insert(v.key)}
                          >{`{{${v.key}}}`}</button>
                          <span />
                          <span>{v.label}</span>
                        </div>
                      ))}
                  </div>
                ))}
            </div>
          </div>
        )}
        <div className="form-footer">
          <Button type="button" variant="outline" onClick={onClose}>
            Закрыть
          </Button>
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending && <LoaderCircle className="animate-spin" />}
            {template ? "Сохранить" : "Создать"}
          </Button>
        </div>
      </form>
    </>
  );
}
