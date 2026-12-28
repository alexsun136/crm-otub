import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, ChevronDown, LoaderCircle, Plus, Search, UserPlus, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  clientContactDraftSchema,
  clientSchema,
  clientTypes,
  contactLinkStatuses,
  directoryValues,
  formatPhone,
  friendlyError,
  fullDate,
  phoneMessage,
  phonePattern,
  seesAllEmployees,
  type ClientContactDraft,
  type ClientType,
} from "@/lib/crm-rules";
import { applyClientPatch } from "@/lib/declension";
import { changeContact, checkClientDuplicates, saveClient } from "@/lib/crm.functions";
import { emptyOnly, innValid, partyFields } from "@/lib/inn";
import { lookupInn } from "@/lib/inn.functions";
import type { Client, DuplicateMatch } from "@/lib/crm-types";
import { useCrm } from "./store";
import { DateField } from "./date-field";
import { useCrmAuth } from "./auth";

/** One or several values of the same kind (phones, e-mails) with add and remove controls. */
export function ListInput({
  label,
  values,
  onChange,
  kind,
  disabled = false,
}: {
  label: string;
  values: string[];
  onChange: (next: string[]) => void;
  kind: "phone" | "email";
  disabled?: boolean;
}) {
  const rows = values.length ? values : [""];
  const phone = kind === "phone";
  return (
    <div className="form-field list-field">
      <span>{label}</span>
      {rows.map((value, index) => {
        const invalid = phone && value !== "" && !phonePattern.test(value);
        return (
          <div className="list-row" key={index}>
            <input
              className="field-input"
              aria-label={`${label} ${index + 1}`}
              aria-invalid={invalid}
              disabled={disabled}
              type={phone ? "tel" : "email"}
              inputMode={phone ? "tel" : "email"}
              placeholder={phone ? "+7 (000) 000-00-00" : "name@example.ru"}
              maxLength={phone ? 18 : 250}
              value={value}
              onChange={(event) =>
                onChange(
                  rows.map((row, i) =>
                    i === index
                      ? phone
                        ? formatPhone(event.target.value)
                        : event.target.value
                      : row,
                  ),
                )
              }
            />
            {rows.length > 1 && !disabled && (
              <Button
                type="button"
                size="icon"
                variant="ghost"
                title="Удалить"
                aria-label={`Удалить: ${label} ${index + 1}`}
                onClick={() => onChange(rows.filter((_, i) => i !== index))}
              >
                <X size={14} />
              </Button>
            )}
            {invalid && <small className="field-hint error">{phoneMessage}</small>}
          </div>
        );
      })}
      {!disabled && rows.length < 10 && (
        <button type="button" className="list-add" onClick={() => onChange([...rows, ""])}>
          <Plus size={12} />
          {phone ? "Добавить номер" : "Добавить адрес"}
        </button>
      )}
    </div>
  );
}

const textFields = [
  "employee_id",
  "status",
  "source",
  "comment",
  "name",
  "short_name",
  "name_genitive",
  "person_name",
  "inn",
  "email",
  "general_director",
  "director_genitive",
  "director_position",
  "director_position_genitive",
  "acts_on_basis",
  "website",
  "poa_number",
  "poa_date",
  "poa_valid_until",
  "passport_series",
  "passport_number",
  "passport_issued_by",
  "passport_issue_date",
  "passport_department_code",
  "birth_date",
  "address",
  "actual_address",
  "postal_address",
  "kpp",
  "ogrn",
  "account",
  "bik",
  "bank",
  "correspondent_account",
] as const;
const typeHints: Record<ClientType, string> = {
  Организация: "Юридическое лицо",
  "Индивидуальный предприниматель": "ИП",
  "Физическое лицо": "Частный клиент",
};
type PersonDraft = {
  key: string;
  contact_id?: string;
  name: string;
  phone: string;
  email: string;
  position: string;
  status: string;
};
const personSection = "Контактное лицо";
const isClientType = (value: string): value is ClientType =>
  (clientTypes as readonly string[]).includes(value);

function initialValues(client: Client | undefined, employee: string, status: string) {
  const values: Record<string, string> = {
    employee_id: employee,
    status,
    acts_on_basis: client ? "" : "Устава",
  };
  if (client)
    for (const name of textFields) {
      const value = client[name];
      values[name] = value === null ? "" : String(value);
    }
  return values;
}

export function ClientForm({ id, onClose }: { id?: string; onClose: () => void }) {
  const { data, refresh } = useCrm();
  const { user } = useCrmAuth();
  const navigate = useNavigate();
  const save = useServerFn(saveClient);
  const check = useServerFn(checkClientDuplicates);
  const callContact = useServerFn(changeContact);
  const callLookup = useServerFn(lookupInn);
  const existing = id ? data?.clients.find((client) => client.id === id) : undefined;
  const statuses = directoryValues(data?.directories ?? [], "client_status");
  const sources = directoryValues(data?.directories ?? [], "client_source");
  const ownEmployee =
    data?.employees.find((employee) => employee.user_id === user?.id)?.id ??
    data?.employees[0]?.id ??
    "";
  const [type, setType] = useState<ClientType>(() =>
    existing && isClientType(existing.type) ? existing.type : "Организация",
  );
  const [values, setValues] = useState(() =>
    initialValues(existing, ownEmployee, statuses[0] ?? "Новый"),
  );
  const [phones, setPhones] = useState<string[]>(() => existing?.phones ?? []);
  const [same, setSame] = useState(() => ({
    actual: existing?.actual_same ?? false,
    postal: existing?.postal_same ?? false,
  }));
  // A new card starts with only the main part open; an existing one also opens the parts that already hold data.
  const [folds, setFolds] = useState<Record<string, boolean>>(() => ({
    "Основная информация": true,
    "Паспортные данные": Boolean(
      existing &&
      (existing.passport_series ||
        existing.passport_number ||
        existing.passport_issued_by ||
        existing.passport_issue_date ||
        existing.passport_department_code ||
        existing.birth_date),
    ),
    Адреса: Boolean(
      existing && (existing.address || existing.actual_address || existing.postal_address),
    ),
    Реквизиты: Boolean(
      existing &&
      (existing.kpp ||
        existing.account ||
        existing.bik ||
        existing.bank ||
        existing.correspondent_account),
    ),
  }));
  const [people, setPeople] = useState<PersonDraft[]>([]);
  const [picking, setPicking] = useState(false);
  const [personSearch, setPersonSearch] = useState("");
  const [error, setError] = useState("");
  const [duplicates, setDuplicates] = useState<DuplicateMatch[]>([]);
  const [confirmed, setConfirmed] = useState(false);
  const [innNote, setInnNote] = useState<{
    kind: "idle" | "loading" | "found" | "missing" | "error";
    text?: string;
  }>({ kind: "idle" });
  const innChecked = useRef("");
  const innInFlight = useRef("");
  const mutation = useMutation({
    mutationFn: async ({
      input,
      persons,
    }: {
      input: ReturnType<typeof clientSchema.parse>;
      persons: ClientContactDraft[];
    }) => {
      if (!id && !confirmed) {
        const found = await check({
          data: {
            type: input.type,
            inn: "inn" in input ? input.inn : "",
            kpp: "kpp" in input ? input.kpp : "",
            ogrn: "ogrn" in input ? input.ogrn : "",
            phones: input.phones,
            email: input.email,
          },
        });
        if (found.length) return { duplicates: found };
      }
      const saved = await save({ data: input });
      // The card already exists at this point, so a contact that fails is reported, not rolled back.
      let missed = 0;
      for (const person of persons) {
        try {
          await callContact({
            data: person.contact_id
              ? {
                  action: "link",
                  client_id: saved.id,
                  contact_id: person.contact_id,
                  position: person.position,
                  status: person.status,
                }
              : {
                  action: "create",
                  client_id: saved.id,
                  name: person.name,
                  phones: person.phone ? [person.phone] : [],
                  emails: person.email ? [person.email] : [],
                  position: person.position,
                  status: person.status,
                },
          });
        } catch {
          missed += 1;
        }
      }
      return { saved, missed };
    },
    onSuccess: async (result) => {
      if ("duplicates" in result) {
        setDuplicates(result.duplicates);
        return;
      }
      // Wait for the store to include the new client before opening its card,
      // otherwise the card briefly renders its "not found" state.
      await refresh("clients", "overview");
      toast.success(id ? "Изменения сохранены" : "Контрагент создан");
      if (result.missed)
        toast.error(
          `Не удалось добавить контактных лиц: ${result.missed}. Добавьте их на вкладке «Контакты».`,
        );
      onClose();
      if (!id) void navigate({ to: "/clients/$clientId", params: { clientId: result.saved.id } });
    },
    onError: (failure) => setError(friendlyError(failure)),
  });
  if (!data) return <LoaderCircle className="animate-spin" />;
  const role = data.roles.find((entry) => entry.user_id === user?.id)?.role;
  const employees = seesAllEmployees(role)
    ? data.employees.filter((employee) => !employee.demo)
    : data.employees.filter((employee) => employee.user_id === user?.id);
  const organisation = type === "Организация";
  const entrepreneur = type === "Индивидуальный предприниматель";
  const resetWarning = () => {
    setConfirmed(false);
    setDuplicates([]);
  };
  /** Fills the dependent fields while they still hold the previous suggestion, so manual corrections survive. */
  const update = (name: string, value: string) => {
    resetWarning();
    setValues((previous) => applyClientPatch(type, previous, { [name]: value }));
  };
  /** Тянет карточку из ЕГРЮЛ по ИНН и заполняет только пустые поля. force — повторный запрос кнопкой. */
  const findInn = async (force = false) => {
    const inn = (values["inn"] ?? "").trim();
    if (!inn || innInFlight.current === inn) return;
    if (!force && innChecked.current === inn) return;
    if (!innValid(inn)) {
      setInnNote({ kind: "error", text: "ИНН не проходит проверку контрольной суммы" });
      return;
    }
    innInFlight.current = inn;
    setInnNote({ kind: "loading" });
    try {
      const party = await callLookup({ data: { inn } });
      innChecked.current = inn;
      if (!party) {
        setInnNote({ kind: "missing", text: "В ЕГРЮЛ и ЕГРИП не найдено — заполните вручную" });
        return;
      }
      setValues((previous) =>
        applyClientPatch(type, previous, emptyOnly(previous, partyFields(party))),
      );
      setInnNote({
        kind: "found",
        text: `ЕГРЮЛ${party.actualAt ? ` на ${fullDate(party.actualAt)}` : ""}: ${party.statusLabel || "статус не указан"}`,
      });
      toast.success("Данные подставлены из ЕГРЮЛ");
    } catch (failure) {
      setInnNote({
        kind: "error",
        text: friendlyError(
          failure instanceof Error ? failure : null,
          "Сервис проверки ИНН недоступен",
        ),
      });
    } finally {
      innInFlight.current = "";
    }
  };
  const innField = (digits: number) => (
    <label className="form-field">
      ИНН
      <span className="inn-row">
        <input
          className="field-input"
          aria-label="ИНН"
          name="inn"
          inputMode="numeric"
          maxLength={digits}
          value={values["inn"] ?? ""}
          placeholder={`${digits} цифр`}
          onChange={(event) => {
            setInnNote({ kind: "idle" });
            update("inn", event.target.value.replace(/\D/g, ""));
          }}
          onBlur={() => void findInn()}
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="shrink-0"
          title="Заполнить карточку по данным ЕГРЮЛ"
          disabled={innNote.kind === "loading" || !innValid(values["inn"] ?? "")}
          onClick={() => void findInn(true)}
        >
          {innNote.kind === "loading" ? (
            <LoaderCircle className="animate-spin" />
          ) : (
            <Search size={14} />
          )}
          Найти
        </Button>
      </span>
      <small className={innNote.kind === "error" ? "field-hint error" : "field-hint"}>
        {innNote.text ?? "Пустые поля заполнятся из ЕГРЮЛ или ЕГРИП"}
      </small>
    </label>
  );
  const field = (
    name: string,
    label: string,
    options: {
      required?: boolean;
      full?: boolean;
      type?: string;
      future?: boolean;
      digits?: number;
      maxLength?: number;
      hint?: string;
      placeholder?: string;
    } = {},
  ) => (
    <label className={`form-field ${options.full ? "full" : ""}`}>
      {label}
      {options.required ? " *" : ""}
      {options.type === "date" ? (
        <DateField
          name={name}
          value={values[name] ?? ""}
          required={options.required ?? false}
          future={options.future ?? true}
          onChange={(value) => update(name, value)}
        />
      ) : (
        <input
          className="field-input"
          name={name}
          type={options.type ?? "text"}
          value={values[name] ?? ""}
          required={options.required}
          placeholder={options.placeholder}
          inputMode={options.digits ? "numeric" : undefined}
          maxLength={options.digits ?? options.maxLength ?? 250}
          onChange={(event) =>
            update(
              name,
              options.digits ? event.target.value.replace(/\D/g, "") : event.target.value,
            )
          }
        />
      )}
      {options.hint && <small className="field-hint">{options.hint}</small>}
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
        onChange={(event) => update(name, event.target.value)}
      >
        <option value="">Не выбрано</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
  const address = (
    name: "actual_address" | "postal_address",
    label: string,
    key: "actual" | "postal",
  ) => {
    const copied = organisation && same[key];
    return (
      <div className="form-field full">
        <span className="address-label">
          <label htmlFor={`client-${name}`}>{label}</label>
          {organisation && (
            <label className="same-check">
              <input
                type="checkbox"
                checked={same[key]}
                onChange={(event) =>
                  setSame((current) => ({ ...current, [key]: event.target.checked }))
                }
              />
              совпадает с юридическим
            </label>
          )}
        </span>
        <input
          id={`client-${name}`}
          className="field-input"
          disabled={copied}
          maxLength={500}
          value={copied ? (values["address"] ?? "") : (values[name] ?? "")}
          onChange={(event) => update(name, event.target.value)}
        />
      </div>
    );
  };
  /** Collapsible part of the form; closed parts keep their values and are still saved. */
  const section = (title: string, children: ReactNode) => (
    <details
      className="form-fold"
      open={folds[title] ?? false}
      onToggle={(event) => {
        const opened = event.currentTarget.open;
        setFolds((current) =>
          current[title] === opened ? current : { ...current, [title]: opened },
        );
      }}
    >
      <summary>
        <ChevronDown size={15} aria-hidden="true" />
        {title}
      </summary>
      <div className="form-grid">{children}</div>
    </details>
  );
  const auto = "Заполняется автоматически, можно исправить";
  const changePerson = (key: string, patch: Partial<PersonDraft>) =>
    setPeople((current) =>
      current.map((item) => (item.key === key ? { ...item, ...patch } : item)),
    );
  const chosen = new Set(people.map((person) => person.contact_id));
  const candidates = data.contacts.filter(
    (item) =>
      !item.demo &&
      !chosen.has(item.id) &&
      [item.name, ...item.phones, ...item.emails].some((value) =>
        value.toLowerCase().includes(personSearch.trim().toLowerCase()),
      ),
  );
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setError("");
    const parsed = clientSchema.safeParse({
      ...Object.fromEntries(textFields.map((name) => [name, ""])),
      ...values,
      type,
      phones: phones.map((phone) => phone.trim()).filter(Boolean),
      actual_same: same.actual,
      postal_same: same.postal,
      ...(id ? { id } : {}),
    });
    const persons = id
      ? []
      : people.map(({ key: _key, ...person }) => clientContactDraftSchema.safeParse(person));
    const issues = [
      ...(parsed.success ? [] : parsed.error.issues),
      ...persons.flatMap((person) => (person.success ? [] : person.error.issues)),
    ];
    if (!parsed.success || issues.length) {
      setFolds({
        "Основная информация": true,
        "Паспортные данные": true,
        Адреса: true,
        Реквизиты: true,
        [personSection]: true,
      });
      setError([...new Set(issues.map((issue) => issue.message))].join("; "));
      return;
    }
    mutation.mutate({
      input: parsed.data,
      persons: persons.flatMap((person) => (person.success ? [person.data] : [])),
    });
  };
  return (
    <>
      <DialogTitle>{id ? "Редактирование контрагента" : "Новый контрагент"}</DialogTitle>
      <DialogDescription>Выберите тип контрагента — от него зависит набор полей</DialogDescription>
      {existing?.demo && (
        <div className="form-error">Демонстрационная запись доступна только для просмотра.</div>
      )}
      <form onSubmit={submit} noValidate>
        <div className="type-switch" role="radiogroup" aria-label="Тип контрагента">
          {clientTypes.map((option) => (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={type === option}
              className={type === option ? "selected" : ""}
              onClick={() => {
                setType(option);
                resetWarning();
              }}
            >
              <strong>{option}</strong>
              <small>{typeHints[option]}</small>
            </button>
          ))}
        </div>
        <div className="form-grid">
          {select(
            "employee_id",
            "Ответственный менеджер",
            employees.map((employee) => ({ value: employee.id, label: employee.name })),
            true,
          )}
          {select(
            "source",
            "Источник обращений",
            sources.map((value) => ({ value, label: value })),
          )}
          {select(
            "status",
            "Статус",
            statuses.map((value) => ({ value, label: value })),
            true,
          )}
          {section(
            "Основная информация",
            organisation ? (
              <>
                {field("name", "Полное название", { required: true, full: true })}
                {field("short_name", "Сокращённое название")}
                {innField(10)}
                <ListInput
                  label="Рабочий телефон"
                  kind="phone"
                  values={phones}
                  onChange={(next) => {
                    setPhones(next);
                    resetWarning();
                  }}
                />
                {field("email", "Электронная почта", { type: "email" })}
                {field("general_director", "ФИО руководителя")}
                {field("director_genitive", "ФИО руководителя в родительном падеже", {
                  hint: auto,
                })}
                {field("director_position", "Должность руководителя", {
                  placeholder: "Генеральный директор",
                })}
                {field(
                  "director_position_genitive",
                  "Должность руководителя в родительном падеже",
                  { hint: auto },
                )}
                {field("acts_on_basis", "Действует на основании (в родительном падеже)", {
                  placeholder: "Устава",
                })}
                {field("website", "Сайт")}
                <div className="form-subtitle minor">
                  Реквизиты доверенности — при необходимости
                </div>
                {field("poa_number", "Номер доверенности")}
                {field("poa_date", "Дата доверенности", { type: "date" })}
                {field("poa_valid_until", "Срок действия до", { type: "date" })}
              </>
            ) : entrepreneur ? (
              <>
                {field("person_name", "ФИО индивидуального предпринимателя", {
                  required: true,
                  full: true,
                })}
                {field("name", "Наименование для документов", {
                  required: true,
                  full: true,
                  hint: auto,
                })}
                {field("name_genitive", "Наименование для документов в родительном падеже", {
                  full: true,
                  hint: auto,
                })}
                {field("short_name", "Сокращённое наименование", { hint: auto })}
                {innField(12)}
                {field("ogrn", "ОГРНИП", { digits: 15 })}
                {field("website", "Сайт")}
                <ListInput
                  label="Рабочий телефон"
                  kind="phone"
                  values={phones}
                  onChange={(next) => {
                    setPhones(next);
                    resetWarning();
                  }}
                />
                {field("email", "Электронная почта", { type: "email" })}
              </>
            ) : (
              <>
                {field("name", "ФИО", { required: true, full: true })}
                {field("name_genitive", "ФИО в родительном падеже", { full: true, hint: auto })}
                <ListInput
                  label="Телефон"
                  kind="phone"
                  values={phones}
                  onChange={(next) => {
                    setPhones(next);
                    resetWarning();
                  }}
                />
                {field("email", "Электронная почта", { type: "email" })}
              </>
            ),
          )}
          {!organisation &&
            !entrepreneur &&
            section(
              "Паспортные данные",
              <>
                {field("passport_series", "Серия паспорта", { digits: 4, placeholder: "0000" })}
                {field("passport_number", "Номер паспорта", { digits: 6, placeholder: "000000" })}
                {field("passport_issued_by", "Кем выдан", { full: true, maxLength: 1000 })}
                {field("passport_issue_date", "Дата выдачи", { type: "date", future: false })}
                {field("passport_department_code", "Код подразделения", {
                  maxLength: 7,
                  placeholder: "000-000",
                })}
                {field("birth_date", "Дата рождения", { type: "date", future: false })}
              </>,
            )}
          {section(
            "Адреса",
            <>
              {(organisation || entrepreneur) &&
                field("address", "Юридический адрес", { full: true })}
              {address(
                "actual_address",
                organisation || entrepreneur ? "Фактический адрес" : "Адрес регистрации",
                "actual",
              )}
              {address("postal_address", "Почтовый адрес", "postal")}
            </>,
          )}
          {type !== "Физическое лицо" &&
            section(
              "Реквизиты",
              <>
                {organisation && field("kpp", "КПП", { digits: 9 })}
                {organisation && field("ogrn", "ОГРН", { digits: 13 })}
                {field("account", "Расчётный счёт", { digits: 20 })}
                {field("bik", "БИК", { digits: 9 })}
                {field("bank", "Наименование банка")}
                {field("correspondent_account", "Корреспондентский счёт", { digits: 20 })}
              </>,
            )}
          {!id &&
            section(
              personSection,
              <>
                {people.length === 0 && !picking && (
                  <p className="form-notice full">
                    Контактных лиц пока нет. Создайте новое или выберите из уже существующих
                    контактов.
                  </p>
                )}
                {people.map((person, index) => (
                  <fieldset
                    className="person-draft"
                    key={person.key}
                    aria-label={`Контактное лицо ${index + 1}`}
                  >
                    <div className="person-draft-head">
                      <strong>
                        {person.contact_id ? "Существующий контакт" : "Новый контакт"}
                      </strong>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        title="Убрать"
                        aria-label={`Убрать контактное лицо ${index + 1}`}
                        onClick={() =>
                          setPeople((current) => current.filter((item) => item.key !== person.key))
                        }
                      >
                        <X size={14} />
                      </Button>
                    </div>
                    <div className="form-grid">
                      <label className="form-field full">
                        ФИО *
                        <input
                          className="field-input"
                          value={person.name}
                          maxLength={120}
                          disabled={!!person.contact_id}
                          onChange={(event) =>
                            changePerson(person.key, { name: event.target.value })
                          }
                        />
                      </label>
                      <label className="form-field">
                        Должность
                        <input
                          className="field-input"
                          value={person.position}
                          maxLength={250}
                          onChange={(event) =>
                            changePerson(person.key, { position: event.target.value })
                          }
                        />
                      </label>
                      <label className="form-field">
                        Статус связи
                        <select
                          className="field-input"
                          value={person.status}
                          onChange={(event) =>
                            changePerson(person.key, { status: event.target.value })
                          }
                        >
                          {contactLinkStatuses.map((option) => (
                            <option key={option} value={option}>
                              {option}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="form-field">
                        Телефон
                        <input
                          className="field-input"
                          type="tel"
                          inputMode="tel"
                          placeholder="+7 (000) 000-00-00"
                          maxLength={18}
                          value={person.phone}
                          disabled={!!person.contact_id}
                          aria-invalid={
                            !person.contact_id &&
                            person.phone !== "" &&
                            !phonePattern.test(person.phone)
                          }
                          onChange={(event) =>
                            changePerson(person.key, { phone: formatPhone(event.target.value) })
                          }
                        />
                      </label>
                      <label className="form-field">
                        E-mail
                        <input
                          className="field-input"
                          type="email"
                          inputMode="email"
                          placeholder="name@example.ru"
                          maxLength={250}
                          value={person.email}
                          disabled={!!person.contact_id}
                          onChange={(event) =>
                            changePerson(person.key, { email: event.target.value })
                          }
                        />
                      </label>
                    </div>
                  </fieldset>
                ))}
                {picking && (
                  <div className="person-draft">
                    <div className="person-draft-head">
                      <strong>Выберите контакт</strong>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        title="Закрыть"
                        aria-label="Закрыть выбор контакта"
                        onClick={() => setPicking(false)}
                      >
                        <X size={14} />
                      </Button>
                    </div>
                    <div className="form-grid">
                      <label className="form-field full">
                        Поиск
                        <input
                          className="field-input"
                          value={personSearch}
                          placeholder="ФИО, телефон или почта"
                          onChange={(event) => setPersonSearch(event.target.value)}
                        />
                      </label>
                      <div className="form-field full">
                        <div
                          className="pick-list"
                          role="listbox"
                          aria-label="Существующие контакты"
                        >
                          {candidates.slice(0, 30).map((item) => (
                            <button
                              type="button"
                              role="option"
                              aria-selected={false}
                              key={item.id}
                              onClick={() => {
                                setPeople((current) => [
                                  ...current,
                                  {
                                    key: item.id,
                                    contact_id: item.id,
                                    name: item.name,
                                    phone: item.phones[0] ?? "",
                                    email: item.emails[0] ?? "",
                                    position: "",
                                    status: contactLinkStatuses[0],
                                  },
                                ]);
                                setPicking(false);
                                setPersonSearch("");
                              }}
                            >
                              <strong>{item.name}</strong>
                              <small>
                                {[item.phones[0], item.emails[0]].filter(Boolean).join(" · ") ||
                                  "без контактов"}
                              </small>
                            </button>
                          ))}
                          {!candidates.length && (
                            <p className="tab-empty">Подходящих контактов нет.</p>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
                <div className="person-actions">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setPeople((current) => [
                        ...current,
                        {
                          key: crypto.randomUUID(),
                          name: "",
                          phone: "",
                          email: "",
                          position: "",
                          status: contactLinkStatuses[0],
                        },
                      ])
                    }
                  >
                    <Plus size={14} />
                    Создать новый контакт
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setPicking(true)}
                  >
                    <UserPlus size={14} />
                    Добавить существующий
                  </Button>
                </div>
              </>,
            )}
          <label className="form-field full">
            Комментарий
            <textarea
              className="field-input"
              value={values["comment"] ?? ""}
              maxLength={3000}
              onChange={(event) => update("comment", event.target.value)}
            />
          </label>
        </div>
        {error && (
          <div className="form-error mt-4" role="alert">
            {error}
          </div>
        )}
        {duplicates.length > 0 && (
          <div className="duplicate-warning mt-4" role="alert">
            <strong className="flex gap-2 items-center">
              <AlertTriangle size={16} />
              Похожий контрагент уже есть в CRM
            </strong>
            {duplicates.map((match) => (
              <span key={match.id} className="duplicate-row">
                № {match.number} · {match.title}
                {match.employee ? ` · ответственный ${match.employee}` : ""}
                {match.accessible ? (
                  <Link to="/clients/$clientId" params={{ clientId: match.id }} onClick={onClose}>
                    Открыть карточку →
                  </Link>
                ) : (
                  <em>карточка другого менеджера</em>
                )}
              </span>
            ))}
            <p>Карточки не объединяются автоматически. Проверьте, не тот ли это клиент.</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setConfirmed(true);
                setDuplicates([]);
              }}
            >
              Это другой контрагент, продолжить
            </Button>
          </div>
        )}
        <div className="form-footer">
          <Button type="button" variant="outline" onClick={onClose}>
            Отмена
          </Button>
          <Button
            disabled={mutation.isPending || existing?.demo || duplicates.length > 0}
            type="submit"
          >
            {mutation.isPending && <LoaderCircle className="animate-spin" />}
            {id ? "Сохранить изменения" : confirmed ? "Создать контрагента" : "Сохранить"}
          </Button>
        </div>
      </form>
    </>
  );
}
