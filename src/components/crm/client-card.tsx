import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, getRouteApi } from "@tanstack/react-router";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowLeft,
  Briefcase,
  Building2,
  Download,
  FileText,
  Link2,
  ListTodo,
  LoaderCircle,
  MessageSquare,
  Paperclip,
  Pencil,
  Plus,
  Star,
  Trash2,
  Unlink,
  Upload,
  User,
  UserPlus,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  canAccess,
  contactActionSchema,
  contactLinkStatuses,
  friendlyError,
  money,
  shortDate,
  type ContactAction,
} from "@/lib/crm-rules";
import { changeClientFile, changeContact, uploadClientFile } from "@/lib/crm.functions";
import type { Client, ClientContact, Contact, CrmData, Document } from "@/lib/crm-types";
import { useCrm } from "./store";
import { useCrmAuth } from "./auth";
import type { FormState } from "./forms";
import { ListInput } from "./client-form";
import { Status } from "./views";

const route = getRouteApi("/_authenticated/clients_/$clientId");
const fullDate = (value: string | null) =>
  value ? new Date(value).toLocaleDateString("ru-RU") : "";
const fileSize = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} КБ`
    : `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} МБ`;
type Row = [label: string, value: ReactNode];
const Fields = ({ rows }: { rows: Row[] }) => (
  <dl className="detail-fields">
    {rows.map(([label, value]) => (
      <div key={label}>
        <dt>{label}</dt>
        <dd>{value || "—"}</dd>
      </div>
    ))}
  </dl>
);
const Lines = ({ values }: { values: string[] }) =>
  values.length ? (
    <>
      {values.map((value) => (
        <span className="block" key={value}>
          {value}
        </span>
      ))}
    </>
  ) : null;
const Nothing = ({ text }: { text: string }) => <p className="tab-empty">{text}</p>;
type ContactMode = { mode: "create" } | { mode: "link" } | { mode: "edit"; contactId: string };

export function ClientCard({
  data,
  id,
  open,
  preview,
}: {
  data: CrmData;
  id: string;
  open: (state: FormState) => void;
  preview: (document: Document) => void;
}) {
  const { tab = "main" } = route.useSearch();
  const navigate = route.useNavigate();
  const { user } = useCrmAuth();
  const { refresh } = useCrm();
  const [contactForm, setContactForm] = useState<ContactMode | null>(null);
  const callContact = useServerFn(changeContact);
  const contactAction = useMutation({
    mutationFn: (input: ContactAction) => callContact({ data: input }),
    onSuccess: (_result, input) => {
      refresh("clients");
      toast.success(
        input.action === "unlink" ? "Контакт убран из карточки" : "Контакт создан из контрагента",
      );
    },
    onError: (failure) => toast.error(friendlyError(failure)),
  });
  const client = data.clients.find((item) => item.id === id);
  if (!client)
    return (
      <div className="empty-state">
        <strong>Контрагент недоступен</strong>
        <p>Карточка не найдена или у вас нет доступа.</p>
      </div>
    );
  // Бухгалтер читает все карточки, но чужие не меняет. Демо-карточки ведут себя как раньше.
  const foreign =
    !client.demo &&
    !!user &&
    !canAccess(
      client.owner_id,
      user.id,
      data.roles.find((entry) => entry.user_id === user?.id)?.role ?? "",
    );
  const locked = client.demo || !user || foreign;
  const organisation = client.type === "Организация";
  const entrepreneur = client.type === "Индивидуальный предприниматель";
  const links = data.clientContacts.filter((link) => link.client_id === id);
  const contacts = links
    .flatMap((link) => {
      const contact = data.contacts.find((item) => item.id === link.contact_id);
      return contact ? [{ link, contact }] : [];
    })
    .sort((a, b) => Number(b.link.is_primary) - Number(a.link.is_primary));
  const proposals = data.documents.filter(
    (document) => document.client_id === id && document.kind === "Предложение",
  );
  const contracts = data.documents.filter(
    (document) => document.client_id === id && document.kind !== "Предложение",
  );
  const history = data.interactions.filter((item) => item.client_id === id);
  const files = data.files.filter((file) => file.client_id === id);
  const deals = data.deals.filter((deal) => deal.client_id === id);
  const tasks = data.tasks.filter((task) => task.client_id === id);
  const employee = data.employees.find((item) => item.id === client.employee_id)?.name;
  const tabs: [string, string, number | null][] = [
    ["main", "Основная информация", null],
    ["addresses", "Адреса", null],
    ...(client.type === "Физическое лицо"
      ? []
      : [["requisites", "Реквизиты", null] as [string, string, null]]),
    ["contacts", "Контакты", contacts.length],
    ["proposals", "Коммерческие предложения", proposals.length],
    ["history", "История", history.length],
    ["files", "Файлы", files.length],
    ["work", "Сделки, договоры и задачи", deals.length + contracts.length + tasks.length],
  ];
  const current = tabs.some(([key]) => key === tab) ? tab : "main";
  const phones = <Lines values={client.phones} />;
  const common: Row[] = [
    ["Статус", <Status value={client.status} />],
    ["Дата создания", fullDate(client.created_at)],
  ];
  const main: Row[] = organisation
    ? [
        ["Полное название", client.name],
        ["Сокращённое название", client.short_name],
        ["ИНН", client.inn],
        ["Рабочий телефон", phones],
        ["Электронная почта", client.email],
        ["ФИО руководителя", client.general_director],
        ["ФИО руководителя в родительном падеже", client.director_genitive],
        ["Должность руководителя", client.director_position],
        ["Должность руководителя в родительном падеже", client.director_position_genitive],
        ["Действует на основании", client.acts_on_basis],
        ["Сайт", client.website],
        [
          "Доверенность",
          [
            client.poa_number && `№ ${client.poa_number}`,
            client.poa_date && `от ${fullDate(client.poa_date)}`,
            client.poa_valid_until && `действует до ${fullDate(client.poa_valid_until)}`,
          ]
            .filter(Boolean)
            .join(" "),
        ],
        ...common,
      ]
    : entrepreneur
      ? [
          ["ФИО индивидуального предпринимателя", client.person_name],
          ["Наименование для документов", client.name],
          ["Наименование для документов в родительном падеже", client.name_genitive],
          ["Сокращённое наименование", client.short_name],
          ["ИНН", client.inn],
          ["ОГРНИП", client.ogrn],
          ["Сайт", client.website],
          ["Рабочий телефон", phones],
          ["Электронная почта", client.email],
          ...common,
        ]
      : [
          ["ФИО", client.name],
          ["ФИО в родительном падеже", client.name_genitive],
          ["Дата рождения", client.birth_date ? fullDate(client.birth_date) : ""],
          ["Серия паспорта", client.passport_series],
          ["Номер паспорта", client.passport_number],
          ["Кем выдан", client.passport_issued_by],
          ["Дата выдачи", client.passport_issue_date ? fullDate(client.passport_issue_date) : ""],
          ["Код подразделения", client.passport_department_code],
          ["Телефон", phones],
          ["Электронная почта", client.email],
          ...common,
        ];
  const sameNote = (same: boolean, value: string) =>
    value ? (
      <>
        {value}
        {same && (
          <small className="block text-muted-foreground mt-1">совпадает с юридическим</small>
        )}
      </>
    ) : (
      ""
    );
  const addresses: Row[] = [
    ...(organisation || entrepreneur ? [["Юридический адрес", client.address] as Row] : []),
    [
      organisation || entrepreneur ? "Фактический адрес" : "Адрес регистрации",
      sameNote(client.actual_same, client.actual_address),
    ],
    ["Почтовый адрес", sameNote(client.postal_same, client.postal_address)],
  ];
  const requisites: Row[] = [
    ...(organisation
      ? ([
          ["КПП", client.kpp],
          ["ОГРН", client.ogrn],
        ] as Row[])
      : []),
    ["Расчётный счёт", client.account],
    ["БИК", client.bik],
    ["Наименование банка", client.bank],
    ["Корреспондентский счёт", client.correspondent_account],
  ];
  const personContact = contacts.some(({ contact }) => contact.person_client_id === id);
  const Icon = organisation ? Building2 : entrepreneur ? Briefcase : User;
  return (
    <>
      <div className="client-header">
        <Link to="/clients" className="detail-back">
          <ArrowLeft size={14} />
          Контрагенты
        </Link>
        <div className="client-header-row">
          <div className="detail-title">
            <span className="entity-icon">
              <Icon size={22} />
            </span>
            <div>
              <h1>{client.short_name || client.name}</h1>
              <p>
                {client.type}
                {client.demo ? " · Демонстрационная карточка" : ""}
              </p>
            </div>
          </div>
          <div className="heading-actions">
            <Button
              variant="outline"
              disabled={foreign}
              title={
                foreign ? "Карточку меняет ответственный менеджер или руководитель" : undefined
              }
              onClick={() => open({ kind: "client", id })}
            >
              <Pencil />
              Редактировать
            </Button>
            <Button
              variant="outline"
              disabled={foreign}
              title={foreign ? "Задачу ставит ответственный менеджер или руководитель" : undefined}
              onClick={() => open({ kind: "task", clientId: id })}
            >
              <ListTodo />
              Задача
            </Button>
            <Button
              variant="outline"
              disabled={foreign}
              title={foreign ? "Сделку создаёт ответственный менеджер или руководитель" : undefined}
              onClick={() => open({ kind: "deal", clientId: id })}
            >
              <Plus />
              Сделка
            </Button>
            <Button
              disabled={foreign}
              title={foreign ? "КП создаёт ответственный менеджер или руководитель" : undefined}
              onClick={() => open({ kind: "document", clientId: id })}
            >
              <FileText />
              Создать КП
            </Button>
          </div>
        </div>
        <dl className="client-header-facts">
          <div>
            <dt>ID клиента</dt>
            <dd>№ {client.number}</dd>
          </div>
          <div>
            <dt>Ответственный менеджер</dt>
            <dd>{employee || "—"}</dd>
          </div>
          <div>
            <dt>Источник обращений</dt>
            <dd>{client.source || "—"}</dd>
          </div>
        </dl>
      </div>
      <div className="tabs-bar scroll" role="tablist">
        {tabs.map(([key, label, count]) => (
          <Button
            key={key}
            role="tab"
            aria-selected={current === key}
            variant="ghost"
            className={current === key ? "selected" : ""}
            onClick={() => void navigate({ search: { tab: key }, replace: true })}
          >
            {label}
            {count ? <b>{count}</b> : null}
          </Button>
        ))}
      </div>
      {current === "main" && (
        <section className="detail-section">
          <Fields rows={main} />
          {client.comment && (
            <div className="mt-6">
              <h2>Комментарий</h2>
              <p className="text-sm leading-7 whitespace-pre-wrap">{client.comment}</p>
            </div>
          )}
        </section>
      )}
      {current === "addresses" && (
        <section className="detail-section">
          <Fields rows={addresses} />
        </section>
      )}
      {current === "requisites" && (
        <section className="detail-section">
          <Fields rows={requisites} />
        </section>
      )}
      {current === "contacts" && (
        <section>
          <div className="heading-actions mb-5">
            <Button
              variant="outline"
              size="sm"
              disabled={locked}
              onClick={() => setContactForm({ mode: "create" })}
            >
              <UserPlus />
              Создать контакт
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={locked}
              onClick={() => setContactForm({ mode: "link" })}
            >
              <Link2 />
              Добавить существующий
            </Button>
            {!organisation && !personContact && (
              <Button
                variant="outline"
                size="sm"
                disabled={locked || contactAction.isPending}
                onClick={() => contactAction.mutate({ action: "from_client", client_id: id })}
              >
                <User />
                Создать контакт из контрагента
              </Button>
            )}
          </div>
          {contacts.length ? (
            <div className="table-wrap">
              <table className="crm-table">
                <thead>
                  <tr>
                    <th>ФИО</th>
                    <th>Должность</th>
                    <th>Телефон</th>
                    <th>Электронная почта</th>
                    <th>Основной контакт</th>
                    <th>Статус связи</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {contacts.map(({ link, contact }) => (
                    <tr key={link.id}>
                      <td>
                        <button
                          type="button"
                          className="link-button"
                          onClick={() => setContactForm({ mode: "edit", contactId: contact.id })}
                        >
                          {contact.name}
                        </button>
                        {contact.person_client_id === id && <small>сам контрагент</small>}
                      </td>
                      <td>{link.position || "—"}</td>
                      <td>{contact.phones.length ? <Lines values={contact.phones} /> : "—"}</td>
                      <td>{contact.emails.length ? <Lines values={contact.emails} /> : "—"}</td>
                      <td>
                        {link.is_primary ? (
                          <span className="status-badge">
                            <Star size={10} />
                            Основной
                          </span>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td>
                        <span
                          className={`status-badge ${link.status === "Уволен" ? "neutral" : ""}`}
                        >
                          {link.status}
                        </span>
                      </td>
                      <td>
                        <Button
                          size="icon"
                          variant="ghost"
                          title="Убрать из карточки"
                          aria-label={`Убрать из карточки: ${contact.name}`}
                          disabled={locked || contactAction.isPending}
                          onClick={() => {
                            if (
                              window.confirm(
                                `Убрать контакт «${contact.name}» из этой карточки? У других контрагентов он останется.`,
                              )
                            )
                              contactAction.mutate({
                                action: "unlink",
                                client_id: id,
                                contact_id: contact.id,
                              });
                          }}
                        >
                          <Unlink size={15} />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Nothing text="Контактов пока нет. Создайте нового или добавьте уже существующего." />
          )}
        </section>
      )}
      {current === "proposals" && (
        <section>
          <Button
            variant="outline"
            size="sm"
            className="mb-5"
            disabled={foreign}
            title={foreign ? "КП создаёт ответственный менеджер или руководитель" : undefined}
            onClick={() => open({ kind: "document", clientId: id, documentKind: "Предложение" })}
          >
            <Plus />
            Создать КП
          </Button>
          {proposals.length ? (
            <div className="table-wrap">
              <table className="crm-table">
                <thead>
                  <tr>
                    <th>Номер</th>
                    <th>Дата</th>
                    <th>Сумма</th>
                    <th>Ответственный</th>
                    <th>Статус</th>
                  </tr>
                </thead>
                <tbody>
                  {proposals.map((document) => (
                    <tr key={document.id}>
                      <td>
                        <button
                          type="button"
                          className="link-button"
                          onClick={() => preview(document)}
                        >
                          {document.number}
                        </button>
                      </td>
                      <td>{fullDate(document.date)}</td>
                      <td>{money(document.total)}</td>
                      <td>
                        {data.employees.find((item) => item.id === document.employee_id)?.name ??
                          "—"}
                      </td>
                      <td>
                        <Status value={document.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Nothing text="Коммерческих предложений пока нет." />
          )}
        </section>
      )}
      {current === "history" && (
        <section>
          <Button
            variant="outline"
            size="sm"
            className="mb-6"
            disabled={client.demo || foreign}
            onClick={() => open({ kind: "interaction", clientId: id })}
          >
            <MessageSquare />
            Добавить запись
          </Button>
          {history.length ? (
            history.map((item) => (
              <div key={item.id} className="timeline-item">
                <strong>{item.kind}</strong>
                <small>{shortDate(item.created_at)}</small>
                <p>{item.text}</p>
              </div>
            ))
          ) : (
            <Nothing text="Заметок и взаимодействий пока нет." />
          )}
        </section>
      )}
      {current === "files" && <ClientFiles client={client} files={files} locked={locked} />}
      {current === "work" && (
        <section className="work-lists">
          <div>
            <h2>Сделки</h2>
            {deals.length ? (
              deals.map((deal) => (
                <div className="deal-row" key={deal.id}>
                  <div className="row-description">
                    <strong>{deal.title}</strong>
                    <small>{money(deal.amount)}</small>
                  </div>
                  <Status value={deal.stage} />
                </div>
              ))
            ) : (
              <Nothing text="Сделок пока нет." />
            )}
          </div>
          <div>
            <h2>Договоры</h2>
            {contracts.length ? (
              contracts.map((document) => (
                <div className="deal-row" key={document.id}>
                  <div className="row-description">
                    <button type="button" className="link-button" onClick={() => preview(document)}>
                      {document.number}
                    </button>
                    <small>
                      {fullDate(document.date)} · {money(document.total)}
                    </small>
                  </div>
                  <Status value={document.status} />
                </div>
              ))
            ) : (
              <Nothing text="Договоров пока нет." />
            )}
          </div>
          <div>
            <h2>Задачи</h2>
            {tasks.length ? (
              tasks.map((task) => (
                <div className="deal-row" key={task.id}>
                  <div className="row-description">
                    <strong>{task.title}</strong>
                    <small>{shortDate(task.due_date)}</small>
                  </div>
                  <Status value={task.status} />
                </div>
              ))
            ) : (
              <Nothing text="Задач пока нет." />
            )}
          </div>
        </section>
      )}
      <Dialog
        open={!!contactForm}
        onOpenChange={(state) => {
          if (!state) setContactForm(null);
        }}
      >
        <DialogContent className="form-dialog narrow">
          {contactForm && (
            <ContactForm
              key={contactForm.mode === "edit" ? contactForm.contactId : contactForm.mode}
              data={data}
              client={client}
              state={contactForm}
              locked={locked}
              onClose={() => setContactForm(null)}
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

function ContactForm({
  data,
  client,
  state,
  locked,
  onClose,
}: {
  data: CrmData;
  client: Client;
  state: ContactMode;
  locked: boolean;
  onClose: () => void;
}) {
  const { refresh } = useCrm();
  const call = useServerFn(changeContact);
  const contact: Contact | undefined =
    state.mode === "edit" ? data.contacts.find((item) => item.id === state.contactId) : undefined;
  const link: ClientContact | undefined = contact
    ? data.clientContacts.find(
        (item) => item.client_id === client.id && item.contact_id === contact.id,
      )
    : undefined;
  const [name, setName] = useState(contact?.name ?? "");
  const [phones, setPhones] = useState<string[]>(contact?.phones ?? []);
  const [emails, setEmails] = useState<string[]>(contact?.emails ?? []);
  const [position, setPosition] = useState(link?.position ?? "");
  const [primary, setPrimary] = useState(link?.is_primary ?? false);
  const [status, setStatus] = useState(link?.status ?? "Действует");
  const [picked, setPicked] = useState("");
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const mutation = useMutation({
    mutationFn: (input: ContactAction) => call({ data: input }),
    onSuccess: () => {
      refresh("clients");
      toast.success(state.mode === "edit" ? "Изменения сохранены" : "Контакт добавлен");
      onClose();
    },
    onError: (failure) => setError(friendlyError(failure)),
  });
  const linkedIds = new Set(
    data.clientContacts
      .filter((item) => item.client_id === client.id)
      .map((item) => item.contact_id),
  );
  const candidates = data.contacts.filter(
    (item) =>
      !item.demo &&
      !linkedIds.has(item.id) &&
      [item.name, ...item.phones, ...item.emails].some((value) =>
        value.toLowerCase().includes(search.trim().toLowerCase()),
      ),
  );
  const mirrored = !!contact?.person_client_id;
  const others = contact
    ? data.clientContacts.filter(
        (item) => item.contact_id === contact.id && item.client_id !== client.id,
      )
    : [];
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setError("");
    const clean = (values: string[]) => values.map((value) => value.trim()).filter(Boolean);
    const input =
      state.mode === "link"
        ? { action: "link", client_id: client.id, contact_id: picked, position }
        : {
            action: state.mode === "edit" ? "update" : "create",
            client_id: client.id,
            ...(state.mode === "edit" ? { contact_id: state.contactId } : {}),
            name,
            phones: clean(phones),
            emails: clean(emails),
            position,
            is_primary: primary,
            status,
          };
    const parsed = contactActionSchema.safeParse(input);
    if (!parsed.success) {
      setError([...new Set(parsed.error.issues.map((issue) => issue.message))].join("; "));
      return;
    }
    mutation.mutate(parsed.data);
  };
  const positionField = (
    <label className="form-field full">
      Должность
      <input
        className="field-input"
        value={position}
        maxLength={250}
        placeholder="Например, специалист по охране труда"
        onChange={(event) => setPosition(event.target.value)}
      />
    </label>
  );
  return (
    <>
      <DialogTitle>
        {state.mode === "edit"
          ? "Карточка контакта"
          : state.mode === "link"
            ? "Добавить существующий контакт"
            : "Новый контакт"}
      </DialogTitle>
      <DialogDescription>
        {state.mode === "link"
          ? "Человек останется одной записью и будет связан с несколькими контрагентами"
          : `Контрагент: ${client.short_name || client.name}`}
      </DialogDescription>
      <form onSubmit={submit} noValidate>
        {state.mode === "link" ? (
          <div className="form-grid">
            <label className="form-field full">
              Поиск
              <input
                className="field-input"
                value={search}
                placeholder="ФИО, телефон или почта"
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
            <div className="form-field full">
              <span>Контакт *</span>
              <div className="pick-list" role="listbox" aria-label="Контакт">
                {candidates.slice(0, 30).map((item) => (
                  <button
                    type="button"
                    role="option"
                    aria-selected={picked === item.id}
                    key={item.id}
                    className={picked === item.id ? "selected" : ""}
                    onClick={() => setPicked(item.id)}
                  >
                    <strong>{item.name}</strong>
                    <small>
                      {[item.phones[0], item.emails[0]].filter(Boolean).join(" · ") ||
                        "без контактов"}
                    </small>
                  </button>
                ))}
                {!candidates.length && <p className="tab-empty">Подходящих контактов нет.</p>}
              </div>
            </div>
            {positionField}
          </div>
        ) : (
          <div className="form-grid">
            {mirrored && (
              <p className="form-notice full">
                Это сам контрагент. ФИО, телефоны и почта берутся из его карточки и меняются там.
              </p>
            )}
            <label className="form-field full">
              ФИО *
              <input
                className="field-input"
                value={name}
                maxLength={120}
                disabled={mirrored}
                onChange={(event) => setName(event.target.value)}
              />
            </label>
            <ListInput
              label="Телефон"
              kind="phone"
              values={phones}
              onChange={setPhones}
              disabled={mirrored}
            />
            <ListInput
              label="Электронная почта"
              kind="email"
              values={emails}
              onChange={setEmails}
              disabled={mirrored}
            />
            <div className="form-subtitle">Связь с контрагентом</div>
            {positionField}
            <label className="form-field">
              Статус связи
              <select
                className="field-input"
                value={status}
                onChange={(event) => setStatus(event.target.value)}
              >
                {contactLinkStatuses.map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>
            <label className="same-check self-end pb-2">
              <input
                type="checkbox"
                checked={primary}
                onChange={(event) => setPrimary(event.target.checked)}
              />
              Основной контакт контрагента
            </label>
            {others.length > 0 && (
              <div className="form-field full">
                <span>Также связан с</span>
                {others.map((item) => {
                  const other = data.clients.find((entry) => entry.id === item.client_id);
                  return other ? (
                    <Link
                      key={item.id}
                      className="link-button"
                      to="/clients/$clientId"
                      params={{ clientId: other.id }}
                      search={{ tab: "contacts" }}
                      onClick={onClose}
                    >
                      {other.short_name || other.name}
                      {item.position ? ` · ${item.position}` : ""}
                    </Link>
                  ) : null;
                })}
              </div>
            )}
          </div>
        )}
        {error && (
          <div className="form-error mt-4" role="alert">
            {error}
          </div>
        )}
        <div className="form-footer">
          <Button type="button" variant="outline" onClick={onClose}>
            Отмена
          </Button>
          <Button
            type="submit"
            disabled={locked || mutation.isPending || (state.mode === "link" && !picked)}
          >
            {mutation.isPending && <LoaderCircle className="animate-spin" />}
            {state.mode === "link" ? "Добавить в карточку" : "Сохранить"}
          </Button>
        </div>
      </form>
    </>
  );
}

function ClientFiles({
  client,
  files,
  locked,
}: {
  client: Client;
  files: CrmData["files"];
  locked: boolean;
}) {
  const { refresh, data } = useCrm();
  const input = useRef<HTMLInputElement>(null);
  const callUpload = useServerFn(uploadClientFile);
  const callFile = useServerFn(changeClientFile);
  const upload = useMutation({
    mutationFn: (file: File) => {
      const form = new FormData();
      form.append("client_id", client.id);
      form.append("file", file);
      return callUpload({ data: form });
    },
    onSuccess: () => {
      refresh("clients");
      toast.success("Файл загружен");
    },
    onError: (failure) => toast.error(friendlyError(failure)),
  });
  const action = useMutation({
    mutationFn: (request: { action: "url" | "delete"; id: string }) => callFile({ data: request }),
    onSuccess: (result, request) => {
      if (request.action === "url" && result.url) window.location.assign(result.url);
      else {
        refresh("clients");
        toast.success("Файл удалён");
      }
    },
    onError: (failure) => toast.error(friendlyError(failure)),
  });
  const pick = (file: File | undefined) => {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      toast.error("Файл больше 10 МБ");
      return;
    }
    upload.mutate(file);
  };
  return (
    <section>
      <input
        ref={input}
        type="file"
        className="hidden"
        aria-label="Файл для загрузки"
        onChange={(event) => {
          pick(event.target.files?.[0]);
          event.target.value = "";
        }}
      />
      <Button
        variant="outline"
        size="sm"
        className="mb-5"
        disabled={locked || upload.isPending}
        onClick={() => input.current?.click()}
      >
        {upload.isPending ? <LoaderCircle className="animate-spin" /> : <Upload />}Загрузить файл
      </Button>
      <small className="field-hint ml-3">до 10 МБ</small>
      {files.length ? (
        files.map((file) => (
          <div className="deal-row" key={file.id}>
            <span className="entity-icon">
              <Paperclip size={17} />
            </span>
            <div className="row-description">
              <strong>{file.name}</strong>
              <small>
                {fileSize(file.size)} · {fullDate(file.created_at)}
                {data?.employees.find((item) => item.user_id === file.uploaded_by)?.name
                  ? ` · ${data.employees.find((item) => item.user_id === file.uploaded_by)?.name}`
                  : ""}
              </small>
            </div>
            <Button
              size="icon"
              variant="ghost"
              title="Скачать"
              aria-label={`Скачать: ${file.name}`}
              disabled={action.isPending}
              onClick={() => action.mutate({ action: "url", id: file.id })}
            >
              <Download size={15} />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              title="Удалить"
              aria-label={`Удалить: ${file.name}`}
              disabled={locked || action.isPending}
              onClick={() => {
                if (window.confirm(`Удалить файл «${file.name}»?`))
                  action.mutate({ action: "delete", id: file.id });
              }}
            >
              <Trash2 size={15} />
            </Button>
          </div>
        ))
      ) : (
        <Nothing text="Файлов пока нет." />
      )}
    </section>
  );
}
