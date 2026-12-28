import { DateField } from "./date-field";
import { useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Download,
  Landmark,
  LoaderCircle,
  Paperclip,
  Pencil,
  Plus,
  ScrollText,
  Trash2,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { formatPhone, friendlyError, fullDate } from "@/lib/crm-rules";
import { genitiveName, genitivePosition } from "@/lib/declension";
import {
  accountSchema,
  accountStatusNames,
  facsimileKindNames,
  facsimileKinds,
  facsimileMaxSize,
  facsimileWidth,
  licenseSchema,
  licenseStatuses,
  organizationSchema,
  type AccountInput,
  type FacsimileKind,
  type LicenseInput,
  type OrganizationInput,
} from "@/lib/organization";
import {
  changeFacsimile,
  changeLicenseFile,
  changeOrganizationAccount,
  changeOrganizationLicense,
  saveOrganization,
  uploadFacsimile,
  uploadLicenseFile,
} from "@/lib/organization.functions";
import type { CrmData, OrganizationAccount, OrganizationLicense } from "@/lib/crm-types";
import { ListInput } from "./client-form";
import { saveFile } from "./proposal-actions";
import { useCrm } from "./store";

const textFields = [
  "full_name",
  "short_name",
  "inn",
  "kpp",
  "ogrn",
  "okved",
  "okpo",
  "legal_address",
  "actual_address",
  "postal_address",
  "director_position",
  "director_name",
  "director_position_genitive",
  "director_genitive",
  "acts_on_basis",
  "phone",
  "email",
  "website",
  "contact_comment",
] as const;
type TextField = (typeof textFields)[number];
const issues = (error: { issues: { message: string }[] }) =>
  [...new Set(error.issues.map((issue) => issue.message))].join("; ");
const isAccountStatus = (value: string): value is keyof typeof accountStatusNames =>
  value in accountStatusNames;
const isLicenseStatus = (value: string): value is (typeof licenseStatuses)[number] =>
  licenseStatuses.some((status) => status === value);
const fileSize = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} КБ`
    : `${(bytes / 1024 / 1024).toFixed(1)} МБ`;

export function OrganizationSettings({ data }: { data: CrmData }) {
  const admin = data.roles.some((role) => role.user_id === data.userId && role.role === "admin");
  if (!admin)
    return (
      <div
        role="tabpanel"
        id="settings-organization-panel"
        aria-labelledby="settings-organization-tab"
        className="empty-state"
      >
        <Landmark size={27} />
        <strong>Карточка организации доступна администратору</strong>
        <p>Данные организации подставляются в ваши документы автоматически.</p>
      </div>
    );
  return (
    <div
      role="tabpanel"
      id="settings-organization-panel"
      aria-labelledby="settings-organization-tab"
      className="organization-card"
    >
      <div className="template-heading">
        <div>
          <h2>Моя организация</h2>
          <p className="form-notice">
            Сведения, реквизиты и лицензии учебного центра. CRM подставляет их в договоры и другие
            документы.
          </p>
        </div>
      </div>
      <OrganizationForm data={data} />
      <Accounts data={data} />
      <Licenses data={data} />
      <Facsimile data={data} />
    </div>
  );
}

/** Signature and stamp pictures. They stay in closed storage and reach a document only when an allowed employee asks for it. */
function Facsimile({ data }: { data: CrmData }) {
  return (
    <section className="organization-section">
      <h3>Подпись и печать</h3>
      <p className="form-notice">
        Изображения хранятся закрыто и попадают в документ только по выбору сотрудника, которому вы
        дали это право в разделе «Сотрудники». В шаблоне место подписи отмечается переменной{" "}
        {"{{uc.signature}}"}, место печати — {"{{uc.stamp}}"}. Замена изображения не меняет уже
        сформированные файлы.
      </p>
      <div className="facsimile-grid">
        {facsimileKindNames.map((kind) => (
          <FacsimileCard key={kind} kind={kind} data={data} />
        ))}
      </div>
    </section>
  );
}
function FacsimileCard({ kind, data }: { kind: FacsimileKind; data: CrmData }) {
  const { refresh } = useCrm();
  const upload = useServerFn(uploadFacsimile);
  const change = useServerFn(changeFacsimile);
  const input = useRef<HTMLInputElement>(null);
  const about = facsimileKinds[kind];
  const path = data.organization?.[about.path] ?? "";
  const saved = data.organization?.[about.width] ?? 40;
  const [width, setWidth] = useState(String(saved));
  const kept = useRef(saved); // the last width the server accepted
  const picture = useQuery({
    queryKey: ["facsimile", path],
    enabled: !!path,
    staleTime: 240_000,
    retry: false,
    queryFn: async () => (await change({ data: { action: "url", kind } })).url,
  });
  const fail = (error: Error) => toast.error(friendlyError(error));
  const send = useMutation({
    mutationFn: (file: File) => {
      const body = new FormData();
      body.set("file", file);
      body.set("kind", kind);
      return upload({ data: body });
    },
    onSuccess: () => {
      refresh("organization");
      toast.success("Изображение загружено");
    },
    onError: fail,
  });
  const act = useMutation({
    mutationFn: (value: { action: "delete" } | { action: "width"; width: number }) =>
      change({ data: { ...value, kind } }),
    onError: (error) => {
      setWidth(String(kept.current));
      fail(error);
    },
    onSuccess: (_result, value) => {
      if (value.action === "width") kept.current = value.width;
      refresh("organization");
      toast.success(value.action === "delete" ? "Изображение удалено" : "Ширина сохранена");
    },
  });
  const saveWidth = () => {
    const parsed = facsimileWidth.safeParse(width);
    if (!parsed.success) {
      toast.error(issues(parsed.error));
      setWidth(String(kept.current));
      return;
    }
    if (parsed.data !== kept.current) act.mutate({ action: "width", width: parsed.data });
  };
  const busy = send.isPending || act.isPending;
  return (
    <div className="facsimile-card">
      <strong>{about.label}</strong>
      <div className="facsimile-picture">
        {path ? (
          picture.data ? (
            <img src={picture.data} alt={about.label} />
          ) : picture.isError ? (
            <span>Не удалось показать изображение</span>
          ) : (
            <LoaderCircle className="animate-spin" size={18} />
          )
        ) : (
          <span>Изображение не загружено</span>
        )}
      </div>
      <label className="form-field">
        Ширина в документе, мм
        <input
          className="field-input"
          type="number"
          min={10}
          max={120}
          step={1}
          value={width}
          disabled={busy}
          onChange={(event) => setWidth(event.target.value)}
          onBlur={saveWidth}
        />
      </label>
      <div className="row-actions">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => input.current?.click()}
        >
          {send.isPending ? <LoaderCircle className="animate-spin" /> : <Upload />}
          {path ? "Заменить" : "Загрузить PNG"}
        </Button>
        {path && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => {
              if (window.confirm(`Удалить изображение «${about.label}»?`))
                act.mutate({ action: "delete" });
            }}
          >
            <Trash2 />
            Удалить
          </Button>
        )}
      </div>
      <input
        ref={input}
        type="file"
        accept="image/png"
        hidden
        aria-label={`${about.label}: файл изображения`}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (!file) return;
          if (file.size > facsimileMaxSize) {
            toast.error("Изображение больше 2 МБ");
            return;
          }
          send.mutate(file);
        }}
      />
    </div>
  );
}

function OrganizationForm({ data }: { data: CrmData }) {
  const { refresh } = useCrm();
  const save = useServerFn(saveOrganization);
  const o = data.organization;
  const [values, setValues] = useState<Record<TextField, string>>(
    () =>
      Object.fromEntries(textFields.map((name) => [name, o?.[name] ?? ""])) as Record<
        TextField,
        string
      >,
  );
  const [phones, setPhones] = useState<string[]>(o?.extra_phones ?? []);
  const [emails, setEmails] = useState<string[]>(o?.extra_emails ?? []);
  const [error, setError] = useState("");
  const mutation = useMutation({
    mutationFn: (input: OrganizationInput) => save({ data: input }),
    onSuccess: () => {
      refresh("organization");
      toast.success("Карточка организации сохранена");
    },
    onError: (e) => setError(friendlyError(e)),
  });
  const set = (name: TextField, value: string) =>
    setValues((current) => {
      const next = { ...current, [name]: value };
      // A genitive form follows its source only while it still holds the previous suggestion, so manual corrections survive.
      if (
        name === "director_name" &&
        current.director_genitive === genitiveName(current.director_name)
      )
        next.director_genitive = genitiveName(value);
      if (
        name === "director_position" &&
        current.director_position_genitive === genitivePosition(current.director_position)
      )
        next.director_position_genitive = genitivePosition(value);
      return next;
    });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setError("");
    const parsed = organizationSchema.safeParse({
      ...values,
      extra_phones: phones.map((v) => v.trim()).filter(Boolean),
      extra_emails: emails.map((v) => v.trim()).filter(Boolean),
    });
    if (!parsed.success) {
      setError(issues(parsed.error));
      return;
    }
    mutation.mutate(parsed.data);
  };
  const field = (
    name: TextField,
    label: string,
    options: {
      full?: boolean;
      area?: boolean;
      max?: number;
      placeholder?: string;
      digits?: boolean;
      hint?: string;
    } = {},
  ) => (
    <label className={`form-field ${options.full ? "full" : ""}`}>
      {label}
      {options.area ? (
        <textarea
          className="field-input"
          value={values[name]}
          maxLength={options.max ?? 3000}
          placeholder={options.placeholder}
          onChange={(e) => set(name, e.target.value)}
        />
      ) : (
        <input
          className="field-input"
          value={values[name]}
          maxLength={options.max ?? 250}
          placeholder={options.placeholder}
          inputMode={options.digits ? "numeric" : undefined}
          onChange={(e) =>
            set(name, options.digits ? e.target.value.replace(/\D/g, "") : e.target.value)
          }
        />
      )}
      {options.hint && <small className="field-hint">{options.hint}</small>}
    </label>
  );
  const auto = "Подставляется автоматически, можно исправить";
  return (
    <form onSubmit={submit} className="organization-form">
      {error && (
        <div className="form-error" role="alert">
          {error}
        </div>
      )}
      <section className="organization-section">
        <h3>Основная информация</h3>
        <div className="form-grid">
          {field("full_name", "Полное наименование", {
            full: true,
            max: 500,
            placeholder: "Общество с ограниченной ответственностью «…»",
          })}
          {field("short_name", "Краткое наименование", { full: true, placeholder: "ООО «…»" })}
          {field("inn", "ИНН", { digits: true, max: 12 })}
          {field("kpp", "КПП", { digits: true, max: 9, hint: "При наличии" })}
          {field("ogrn", "ОГРН", { digits: true, max: 15 })}
          {field("okpo", "ОКПО", { digits: true, max: 10 })}
          {field("okved", "ОКВЭД", { full: true })}
          {field("legal_address", "Юридический адрес", { full: true, area: true })}
          {field("actual_address", "Фактический адрес", {
            area: true,
            hint: "Если отличается от юридического",
          })}
          {field("postal_address", "Почтовый адрес", {
            area: true,
            hint: "Адрес для корреспонденции",
          })}
        </div>
      </section>
      <section className="organization-section">
        <h3>Руководитель</h3>
        <div className="form-grid">
          {field("director_position", "Должность", { placeholder: "Генеральный директор" })}
          {field("director_name", "ФИО", { placeholder: "Иванов Иван Иванович" })}
          {field("director_position_genitive", "Должность в родительном падеже", { hint: auto })}
          {field("director_genitive", "ФИО в родительном падеже", { hint: auto })}
          {field("acts_on_basis", "Действует на основании", { full: true, placeholder: "Устава" })}
        </div>
      </section>
      <section className="organization-section">
        <h3>Контакты организации</h3>
        <div className="form-grid">
          <label className="form-field">
            Основной телефон
            <input
              className="field-input"
              type="tel"
              inputMode="tel"
              placeholder="+7 (000) 000-00-00"
              maxLength={18}
              value={values.phone}
              onChange={(e) => set("phone", formatPhone(e.target.value))}
            />
          </label>
          <label className="form-field">
            Основной адрес электронной почты
            <input
              className="field-input"
              type="email"
              placeholder="name@example.ru"
              maxLength={250}
              value={values.email}
              onChange={(e) => set("email", e.target.value)}
            />
          </label>
          <ListInput
            label="Дополнительные телефоны"
            kind="phone"
            values={phones}
            onChange={setPhones}
          />
          <ListInput
            label="Дополнительные адреса электронной почты"
            kind="email"
            values={emails}
            onChange={setEmails}
          />
          {field("website", "Сайт", { full: true, placeholder: "https://" })}
          {field("contact_comment", "Комментарий", { full: true, area: true })}
          <p className="form-notice full">
            Основной адрес почты указывается в документах. Отправка писем из CRM с этого адреса
            настраивается отдельно.
          </p>
        </div>
      </section>
      <Button disabled={mutation.isPending}>
        {mutation.isPending && <LoaderCircle className="animate-spin" />}Сохранить карточку
      </Button>
    </form>
  );
}

function Accounts({ data }: { data: CrmData }) {
  const { refresh } = useCrm();
  const call = useServerFn(changeOrganizationAccount);
  const [form, setForm] = useState<{ account: OrganizationAccount | null } | null>(null);
  const remove = useMutation({
    mutationFn: (id: string) => call({ data: { action: "delete", id } }),
    onSuccess: () => {
      refresh("organization");
      toast.success("Счёт удалён");
    },
    onError: (e) => toast.error(friendlyError(e)),
  });
  return (
    <section className="organization-section">
      <div className="organization-head">
        <h3>Банковские реквизиты</h3>
        <Button variant="outline" size="sm" onClick={() => setForm({ account: null })}>
          <Plus />
          Добавить счёт
        </Button>
      </div>
      <div className="template-list">
        {data.organizationAccounts.map((account) => (
          <article className="template-row" key={account.id}>
            <Landmark size={17} className="text-muted-foreground shrink-0" />
            <div className="template-name">
              <strong>{account.bank}</strong>
              <small>
                р/с {account.account} · БИК {account.bik}
                {account.correspondent_account ? ` · к/с ${account.correspondent_account}` : ""}
              </small>
            </div>
            {account.is_primary && <span className="status-badge">Основной</span>}
            <span className={`status-badge ${account.status === "active" ? "blue" : "neutral"}`}>
              {isAccountStatus(account.status)
                ? accountStatusNames[account.status]
                : account.status}
            </span>
            <div className="template-actions">
              <Button
                variant="ghost"
                size="icon"
                title="Изменить счёт"
                onClick={() => setForm({ account })}
              >
                <Pencil size={15} />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                title="Удалить счёт"
                disabled={remove.isPending}
                onClick={() => {
                  if (window.confirm(`Удалить счёт ${account.account}?`)) remove.mutate(account.id);
                }}
              >
                <Trash2 size={15} />
              </Button>
            </div>
          </article>
        ))}
      </div>
      {data.organizationAccounts.length === 0 && (
        <p className="form-notice">
          Счетов пока нет. Основной счёт подставляется в документы по умолчанию.
        </p>
      )}
      <Dialog
        open={!!form}
        onOpenChange={(open) => {
          if (!open) setForm(null);
        }}
      >
        <DialogContent className="form-dialog narrow">
          {form && (
            <AccountForm
              key={form.account?.id ?? "new"}
              account={form.account}
              first={data.organizationAccounts.length === 0}
              onClose={() => setForm(null)}
            />
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
function AccountForm({
  account,
  first,
  onClose,
}: {
  account: OrganizationAccount | null;
  first: boolean;
  onClose: () => void;
}) {
  const { refresh } = useCrm();
  const call = useServerFn(changeOrganizationAccount);
  const [error, setError] = useState("");
  const [v, setV] = useState({
    bank: account?.bank ?? "",
    bik: account?.bik ?? "",
    account: account?.account ?? "",
    correspondent_account: account?.correspondent_account ?? "",
  });
  const [primary, setPrimary] = useState(account?.is_primary ?? first);
  const [status, setStatus] = useState<keyof typeof accountStatusNames>(
    account && isAccountStatus(account.status) ? account.status : "active",
  );
  const mutation = useMutation({
    mutationFn: (input: { action: "save"; account: AccountInput }) => call({ data: input }),
    onSuccess: () => {
      refresh("organization");
      toast.success("Счёт сохранён");
      onClose();
    },
    onError: (e) => setError(friendlyError(e)),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setError("");
    const parsed = accountSchema.safeParse({
      ...(account ? { id: account.id } : {}),
      ...v,
      is_primary: primary,
      status,
    });
    if (!parsed.success) {
      setError(issues(parsed.error));
      return;
    }
    mutation.mutate({ action: "save", account: parsed.data });
  };
  const digits = (
    name: "bik" | "account" | "correspondent_account",
    label: string,
    max: number,
  ) => (
    <label className="form-field">
      {label}
      <input
        className="field-input"
        inputMode="numeric"
        maxLength={max}
        value={v[name]}
        onChange={(e) => setV({ ...v, [name]: e.target.value.replace(/\D/g, "") })}
      />
    </label>
  );
  return (
    <>
      <DialogTitle>{account ? "Банковский счёт" : "Новый банковский счёт"}</DialogTitle>
      <DialogDescription>Основной счёт подставляется в документы по умолчанию.</DialogDescription>
      <form onSubmit={submit}>
        {error && (
          <div className="form-error" role="alert">
            {error}
          </div>
        )}
        <div className="form-grid">
          <label className="form-field full">
            Наименование банка *
            <input
              className="field-input"
              value={v.bank}
              maxLength={250}
              required
              onChange={(e) => setV({ ...v, bank: e.target.value })}
            />
          </label>
          {digits("bik", "БИК *", 9)}
          {digits("account", "Расчётный счёт *", 20)}
          {digits("correspondent_account", "Корреспондентский счёт", 20)}
          <label className="form-field">
            Статус
            <select
              className="field-input"
              value={status}
              onChange={(e) => {
                if (isAccountStatus(e.target.value)) {
                  setStatus(e.target.value);
                  if (e.target.value === "archived") setPrimary(false);
                }
              }}
            >
              {Object.entries(accountStatusNames).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="check-line full">
            <input
              type="checkbox"
              checked={primary}
              disabled={status === "archived"}
              onChange={(e) => setPrimary(e.target.checked)}
            />
            Основной счёт
          </label>
        </div>
        <div className="form-footer">
          <Button type="button" variant="outline" onClick={onClose}>
            Отмена
          </Button>
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending && <LoaderCircle className="animate-spin" />}Сохранить
          </Button>
        </div>
      </form>
    </>
  );
}

function Licenses({ data }: { data: CrmData }) {
  const { refresh } = useCrm();
  const call = useServerFn(changeOrganizationLicense);
  const upload = useServerFn(uploadLicenseFile);
  const fileCall = useServerFn(changeLicenseFile);
  const [form, setForm] = useState<{ license: OrganizationLicense | null } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const target = useRef("");
  const remove = useMutation({
    mutationFn: (id: string) => call({ data: { action: "delete", id } }),
    onSuccess: () => {
      refresh("organization");
      toast.success("Лицензия удалена");
    },
    onError: (e) => toast.error(friendlyError(e)),
  });
  const attach = useMutation({
    mutationFn: async (files: File[]) => {
      for (const file of files) {
        if (file.size > 20 * 1024 * 1024) throw new Error(`Файл «${file.name}» больше 20 МБ`);
        const body = new FormData();
        body.set("license_id", target.current);
        body.set("file", file);
        await upload({ data: body });
      }
    },
    onSuccess: () => toast.success("Файлы загружены"),
    onError: (e) => toast.error(friendlyError(e)),
    onSettled: () => refresh("organization"),
  });
  const fileAction = useMutation({
    mutationFn: async (request: { action: "url" | "delete"; id: string }) => {
      const result = await fileCall({ data: request });
      if (result.url) await saveFile(result.url, result.name);
    },
    onSuccess: (_r, request) => {
      if (request.action === "delete") {
        refresh("organization");
        toast.success("Файл удалён");
      }
    },
    onError: (e) => toast.error(friendlyError(e)),
  });
  return (
    <section className="organization-section">
      <div className="organization-head">
        <h3>Лицензии</h3>
        <Button variant="outline" size="sm" onClick={() => setForm({ license: null })}>
          <Plus />
          Добавить лицензию
        </Button>
      </div>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        aria-label="Файлы лицензии"
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = "";
          if (files.length) attach.mutate(files);
        }}
      />
      <div className="license-list">
        {data.organizationLicenses.map((license) => {
          const files = data.licenseFiles.filter((file) => file.license_id === license.id);
          return (
            <article className="license-card" key={license.id}>
              <div className="license-top">
                <ScrollText size={17} className="text-muted-foreground shrink-0" />
                <div className="template-name">
                  <strong>№ {license.number}</strong>
                  <small>
                    {[
                      license.issued_on ? `от ${fullDate(license.issued_on)}` : "",
                      license.authority,
                      license.valid_until
                        ? `действует до ${fullDate(license.valid_until)}`
                        : "бессрочно",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </small>
                </div>
                {license.is_default && <span className="status-badge">В документах</span>}
                <span
                  className={`status-badge ${license.status === "Действует" ? "blue" : "neutral"}`}
                >
                  {license.status}
                </span>
                <div className="template-actions">
                  <Button
                    variant="ghost"
                    size="icon"
                    title="Прикрепить файлы"
                    disabled={attach.isPending}
                    onClick={() => {
                      target.current = license.id;
                      input.current?.click();
                    }}
                  >
                    {attach.isPending && target.current === license.id ? (
                      <LoaderCircle size={15} className="animate-spin" />
                    ) : (
                      <Paperclip size={15} />
                    )}
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    title="Изменить лицензию"
                    onClick={() => setForm({ license })}
                  >
                    <Pencil size={15} />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    title="Удалить лицензию"
                    disabled={remove.isPending}
                    onClick={() => {
                      if (window.confirm(`Удалить лицензию № ${license.number} вместе с файлами?`))
                        remove.mutate(license.id);
                    }}
                  >
                    <Trash2 size={15} />
                  </Button>
                </div>
              </div>
              {license.comment && <p className="license-comment">{license.comment}</p>}
              {files.length > 0 && (
                <div className="version-list">
                  {files.map((file) => (
                    <div className="version-row" key={file.id}>
                      <div>
                        <strong>{file.name}</strong>
                        <small>
                          {fileSize(file.size)} · загружен {fullDate(file.created_at)}
                          {file.uploaded_by_name ? ` · ${file.uploaded_by_name}` : ""}
                        </small>
                      </div>
                      <div className="row-actions">
                        <Button
                          variant="ghost"
                          size="icon"
                          title="Скачать файл"
                          disabled={fileAction.isPending}
                          onClick={() => fileAction.mutate({ action: "url", id: file.id })}
                        >
                          <Download size={14} />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          title="Удалить файл"
                          disabled={fileAction.isPending}
                          onClick={() => {
                            if (window.confirm(`Удалить файл «${file.name}»?`))
                              fileAction.mutate({ action: "delete", id: file.id });
                          }}
                        >
                          <Trash2 size={14} />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </article>
          );
        })}
      </div>
      {data.organizationLicenses.length === 0 && (
        <p className="form-notice">
          Лицензий пока нет. Добавьте запись и прикрепите к ней копии документов.
        </p>
      )}
      <Dialog
        open={!!form}
        onOpenChange={(open) => {
          if (!open) setForm(null);
        }}
      >
        <DialogContent className="form-dialog narrow">
          {form && (
            <LicenseForm
              key={form.license?.id ?? "new"}
              license={form.license}
              first={data.organizationLicenses.length === 0}
              onClose={() => setForm(null)}
            />
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
function LicenseForm({
  license,
  first,
  onClose,
}: {
  license: OrganizationLicense | null;
  first: boolean;
  onClose: () => void;
}) {
  const { refresh } = useCrm();
  const call = useServerFn(changeOrganizationLicense);
  const [error, setError] = useState("");
  const [v, setV] = useState({
    number: license?.number ?? "",
    issued_on: license?.issued_on ?? "",
    authority: license?.authority ?? "",
    valid_until: license?.valid_until ?? "",
    comment: license?.comment ?? "",
  });
  const [status, setStatus] = useState<(typeof licenseStatuses)[number]>(
    license && isLicenseStatus(license.status) ? license.status : "Действует",
  );
  const [isDefault, setIsDefault] = useState(license?.is_default ?? first);
  const mutation = useMutation({
    mutationFn: (input: { action: "save"; license: LicenseInput }) => call({ data: input }),
    onSuccess: () => {
      refresh("organization");
      toast.success("Лицензия сохранена");
      onClose();
    },
    onError: (e) => setError(friendlyError(e)),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setError("");
    const parsed = licenseSchema.safeParse({
      ...(license ? { id: license.id } : {}),
      ...v,
      status,
      is_default: isDefault,
    });
    if (!parsed.success) {
      setError(issues(parsed.error));
      return;
    }
    mutation.mutate({ action: "save", license: parsed.data });
  };
  return (
    <>
      <DialogTitle>{license ? "Лицензия" : "Новая лицензия"}</DialogTitle>
      <DialogDescription>
        Файлы прикрепляются к лицензии после сохранения, значком скрепки в списке.
      </DialogDescription>
      <form onSubmit={submit}>
        {error && (
          <div className="form-error" role="alert">
            {error}
          </div>
        )}
        <div className="form-grid">
          <label className="form-field full">
            Номер лицензии *
            <input
              className="field-input"
              value={v.number}
              maxLength={250}
              required
              onChange={(e) => setV({ ...v, number: e.target.value })}
            />
          </label>
          <label className="form-field">
            Дата выдачи или внесения записи
            <DateField
              value={v.issued_on}
              onChange={(value) => setV((current) => ({ ...current, issued_on: value }))}
            />
          </label>
          <label className="form-field">
            Срок действия
            <DateField
              value={v.valid_until}
              onChange={(value) => setV((current) => ({ ...current, valid_until: value }))}
            />
            <small className="field-hint">Пусто — бессрочная</small>
          </label>
          <label className="form-field full">
            Лицензирующий орган
            <input
              className="field-input"
              value={v.authority}
              maxLength={500}
              onChange={(e) => setV({ ...v, authority: e.target.value })}
            />
          </label>
          <label className="form-field">
            Статус
            <select
              className="field-input"
              value={status}
              onChange={(e) => {
                if (isLicenseStatus(e.target.value)) setStatus(e.target.value);
              }}
            >
              {licenseStatuses.map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
          </label>
          <label className="check-line full">
            <input
              type="checkbox"
              checked={isDefault}
              onChange={(e) => setIsDefault(e.target.checked)}
            />
            Использовать в документах по умолчанию
          </label>
          <label className="form-field full">
            Комментарий
            <textarea
              className="field-input"
              value={v.comment}
              maxLength={3000}
              onChange={(e) => setV({ ...v, comment: e.target.value })}
            />
          </label>
        </div>
        <div className="form-footer">
          <Button type="button" variant="outline" onClick={onClose}>
            Отмена
          </Button>
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending && <LoaderCircle className="animate-spin" />}Сохранить
          </Button>
        </div>
      </form>
    </>
  );
}
