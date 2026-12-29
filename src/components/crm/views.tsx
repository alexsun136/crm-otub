import { documentStatusKind, tenderStatuses } from "@/lib/tender";
import { supabase } from "@/integrations/supabase/client";
import { lazy, Suspense, useDeferredValue, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import {
  Building2,
  FileText,
  Wallet,
  CalendarDays,
  Plus,
  ArrowRight,
  ArrowLeft,
  Check,
  AlertCircle,
  Clock3,
  Search,
  ChevronLeft,
  ChevronRight,
  Pencil,
  MoreHorizontal,
  LoaderCircle,
  GraduationCap,
  ListTodo,
  Users,
  ShieldCheck,
  Eye,
  MessageSquare,
  CircleCheck,
  Download,
  Send,
  FilePlus2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Brand, logoQuery } from "./shell";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { useCrm, useCrmList, useStateChange } from "./store";
import { useCrmAuth } from "./auth";
import type { FormState } from "./forms";
import {
  canAccess,
  fullDate,
  directoryValues,
  directoryValueByBehavior,
  directoryBehaviorValues,
  money,
  shortDate,
  todayDate,
  isOverdue,
  roleNames,
  friendlyError,
  loadFailed,
  compareDocuments,
  compareProposalsCreated,
} from "@/lib/crm-rules";
import { documentVersions, useProposalFiles } from "./proposal-actions";
import { saveProfile, saveLogo } from "@/lib/crm.functions";
import type { CrmData, ClientListRow, Document, Task } from "@/lib/crm-types";
// Карточки, окна и вкладки настроек — отдельные чанки: раздел не грузит чужой код.
const RecordDialog = lazy(() => import("./forms").then((m) => ({ default: m.RecordDialog })));
const DocumentPreview = lazy(() => import("./forms").then((m) => ({ default: m.DocumentPreview })));
const ClientCard = lazy(() => import("./client-card").then((m) => ({ default: m.ClientCard })));
const ContractCard = lazy(() =>
  import("./contract-card").then((m) => ({ default: m.ContractCard })),
);
const ProposalCard = lazy(() =>
  import("./proposal-card").then((m) => ({ default: m.ProposalCard })),
);
const RequestsWindow = lazy(() =>
  import("./requests-window").then((m) => ({ default: m.RequestsWindow })),
);
const Employees = lazy(() => import("./employees").then((m) => ({ default: m.Employees })));
const OrganizationSettings = lazy(() =>
  import("./organization").then((m) => ({ default: m.OrganizationSettings })),
);
const DirectorySettings = lazy(() =>
  import("./directories").then((m) => ({ default: m.DirectorySettings })),
);
const ServiceSettings = lazy(() =>
  import("./services").then((m) => ({ default: m.ServiceSettings })),
);
const TemplateSettings = lazy(() =>
  import("./templates").then((m) => ({ default: m.TemplateSettings })),
);
export function Status({ value }: { value: string }) {
  const tone = ["Новый", "Новая заявка", "Предложение", "Подготовлено"].includes(value)
    ? "info"
    : ["В работе", "Переговоры", "Отправлено клиенту"].includes(value)
      ? "blue"
      : ["Отклонено", "Отказ", "Высокий", "Доступ заблокирован"].includes(value)
        ? "warning"
        : ["Неактивный", "Черновик", "Новая"].includes(value)
          ? "neutral"
          : "";
  return <span className={`status-badge ${tone}`}>{value}</span>;
}
function Empty({
  title = "Записей пока нет",
  text = "Нет данных по выбранным условиям.",
}: {
  title?: string;
  text?: string;
}) {
  return (
    <div className="empty-state">
      <FileText size={27} />
      <strong>{title}</strong>
      <p>{text}</p>
    </div>
  );
}
function PageHeading({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children?: ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        <h1>{title}</h1>
        <p>{subtitle}</p>
      </div>
      <div className="heading-actions">{children}</div>
    </div>
  );
}
function Initials({ name }: { name: string }) {
  return (
    <span className="mini-avatar">
      {name
        .split(" ")
        .map((s) => s[0])
        .slice(0, 2)
        .join("")}
    </span>
  );
}
export type Section =
  | "home"
  | "clients"
  | "training"
  | "safety"
  | "pipeline"
  | "tasks"
  | "employees"
  | "settings"
  | "requests";
function LoadingView() {
  return (
    <div className="loading-view">
      <LoaderCircle size={24} />
      Загрузка рабочего пространства…
    </div>
  );
}
/** Ленивый раздел или вкладка: пока чанк едет, показываем ту же заставку. */
function Deferred({ children }: { children: ReactNode }) {
  return <Suspense fallback={<LoadingView />}>{children}</Suspense>;
}
export function CrmView({ section, clientId }: { section: Section; clientId?: string }) {
  const { data, loading, error, refresh } = useCrm();
  const [form, setForm] = useState<FormState | null>(null);
  const [preview, setPreview] = useState<Document | null>(null);
  if (loading) return <LoadingView />;
  if (error || !data)
    return (
      <div className="empty-state">
        <AlertCircle />
        <strong>Не удалось загрузить данные</strong>
        <p>{error}</p>
        <Button className="mt-5" onClick={() => void refresh()}>
          Повторить
        </Button>
      </div>
    );
  const open = (state: FormState) => setForm(state);
  return (
    <>
      {data.warnings && data.warnings.length > 0 && (
        <div className="demo-banner" role="status">
          <span>
            <AlertCircle size={14} />
            Не загрузились разделы: {data.warnings.join(", ")}. Остальные данные на месте.
          </span>
          <Button size="sm" variant="outline" onClick={() => void refresh()}>
            Повторить
          </Button>
        </div>
      )}
      <Deferred>
        {clientId ? (
          <ClientCard data={data} id={clientId} open={open} preview={setPreview} />
        ) : section === "home" ? (
          <Dashboard data={data} open={open} />
        ) : section === "clients" ? (
          <Clients data={data} open={open} />
        ) : section === "training" || section === "safety" ? (
          <Documents
            data={data}
            domain={section === "training" ? "training" : "safety"}
            open={open}
            preview={setPreview}
          />
        ) : section === "pipeline" ? (
          <Pipeline data={data} open={open} />
        ) : section === "tasks" ? (
          <Tasks data={data} open={open} />
        ) : section === "employees" ? (
          <Employees data={data} />
        ) : section === "requests" ? (
          <RequestsWindow />
        ) : (
          <Settings data={data} />
        )}
      </Deferred>
      {form && (
        <Suspense fallback={null}>
          <RecordDialog form={form} onClose={() => setForm(null)} />
        </Suspense>
      )}
      {preview && (preview.kind === "Договор" || preview.kind === "Контракт") && !preview.demo ? (
        <Suspense fallback={null}>
          <ContractCard id={preview.id} onClose={() => setPreview(null)} open={open} />
        </Suspense>
      ) : preview && preview.kind === "Предложение" && !preview.demo ? (
        <Suspense fallback={null}>
          <ProposalCard id={preview.id} onClose={() => setPreview(null)} open={open} />
        </Suspense>
      ) : preview ? (
        <Suspense fallback={null}>
          <DocumentPreview document={preview} onClose={() => setPreview(null)} />
        </Suspense>
      ) : null}
    </>
  );
}
function Dashboard({ data, open }: { data: CrmData; open: (s: FormState) => void }) {
  const { user } = useCrmAuth();
  const change = useStateChange();
  const stats = data.overview;
  const today = todayDate();
  const completed = directoryValueByBehavior(
    data.directories,
    "task_status",
    "completed",
    "Выполнена",
  );
  // Ближайшие задачи приходят с сервера отдельным запросом: снимок work может не содержать свежих строк.
  const upcomingQuery = useCrmList({
    entity: "tasks",
    page: 1,
    size: 4,
    search: "",
    filters: { due: "upcoming", completed },
  });
  const upcoming = (upcomingQuery.data?.rows ?? []) as Task[];
  const employee = (id: string) => data.employees.find((e) => e.id === id)?.name ?? "Сотрудник";
  return (
    <>
      {!user && (
        <div className="demo-banner">
          <span>
            <Eye size={14} />
            Ознакомительный режим · вымышленные данные
          </span>
          <Link to="/auth">
            Войти в CRM <ArrowRight size={13} />
          </Link>
        </div>
      )}
      <div className="page-heading">
        <div>
          <div className="date-caption">
            Сегодня,{" "}
            {new Date().toLocaleDateString("ru-RU", {
              day: "2-digit",
              month: "short",
              year: "numeric",
              timeZone: "Europe/Moscow",
            })}
          </div>
          <h1>Доброе утро, коллеги</h1>
          <p>Вот что происходит в вашем рабочем пространстве.</p>
        </div>
        <div className="heading-actions">
          <Button variant="outline" onClick={() => open({ kind: "document" })}>
            <Plus />
            Новое предложение
          </Button>
          <Button onClick={() => open({ kind: "document", documentKind: "Договор" })}>
            <Plus />
            Создать договор
          </Button>
        </div>
      </div>
      <div className="stats-grid">
        <Stat
          label="Активные клиенты"
          value={String(stats.active_clients)}
          foot={`${stats.clients_count} контрагентов в CRM`}
          icon={<Building2 size={19} />}
        />
        <Stat
          label="Открытые сделки"
          value={String(stats.open_deals)}
          foot="в работе у сотрудников"
          tone="info"
          icon={<FileText size={19} />}
        />
        <Stat
          label="Сумма открытых сделок"
          value={money(stats.open_amount)}
          foot="потенциальная выручка"
          tone="warning"
          icon={<Wallet size={19} />}
          amount
        />
        <Stat
          label="Задачи на сегодня"
          value={String(stats.today_tasks)}
          foot={`${stats.overdue_tasks} просроченных · требуют внимания`}
          tone="blue"
          icon={<CalendarDays size={19} />}
        />
      </div>
      <div className="dashboard-grid">
        <section className="section-panel">
          <div className="panel-heading">
            <div>
              <h2>Последние изменения</h2>
              <p>Новые и обновлённые сделки</p>
            </div>
            <Link to="/pipeline">
              Все сделки <ArrowRight size={13} />
            </Link>
          </div>
          {data.deals.slice(0, 5).map((deal, i) => (
            <div className="deal-row" key={deal.id}>
              <span className={`entity-icon ${i % 2 ? "info" : ""}`}>
                <FileText size={17} />
              </span>
              <div className="row-description">
                <strong>{deal.title}</strong>
                <small>
                  {data.clients.find((c) => c.id === deal.client_id)?.name} ·{" "}
                  {shortDate(deal.updated_at)}
                </small>
              </div>
              <div className="row-end">
                <strong>{money(deal.amount)}</strong>
                <Status value={deal.stage} />
              </div>
            </div>
          ))}
          {!data.deals.length && <Empty />}
        </section>
        <section className="section-panel">
          <div className="panel-heading">
            <div>
              <h2>Ближайшие задачи</h2>
              <p>Ваш план на сегодня и завтра</p>
            </div>
            <Link to="/tasks">
              Все задачи <ArrowRight size={13} />
            </Link>
          </div>
          {upcoming.map((task) => (
            <div className="task-row" key={task.id}>
              <Button
                variant="ghost"
                size="icon"
                className="task-check"
                title="Завершить задачу"
                onClick={() =>
                  task.demo
                    ? open({ kind: "task", id: task.id, record: task })
                    : change.mutate({ entity: "task", id: task.id, state: completed })
                }
              >
                <span />
              </Button>
              <div className="row-description">
                <strong>{task.title}</strong>
                <small>{employee(task.employee_id)}</small>
              </div>
              <div className="task-time">
                {task.due_date === today ? "Сегодня" : shortDate(task.due_date)}
                <div className="mt-1 text-right">{task.due_time}</div>
              </div>
            </div>
          ))}
          {!upcoming.length &&
            (upcomingQuery.isPending ? (
              <Empty title="Загрузка задач…" />
            ) : (
              <Empty title="Всё под контролем" text="Ближайших задач нет." />
            ))}
          <div className="overdue-strip">
            <AlertCircle size={16} />
            <span>{stats.overdue_tasks} просроченных задач</span>
            <Link to="/tasks">
              Посмотреть <ArrowRight size={12} />
            </Link>
          </div>
        </section>
      </div>
      <section className="quick-section">
        <h2>Быстрые действия</h2>
        <div className="quick-grid">
          <Quick
            title="Добавить клиента"
            subtitle="Новый контрагент в CRM"
            icon={<Building2 size={20} />}
            onClick={() => open({ kind: "client" })}
          />
          <Quick
            title="Создать сделку"
            subtitle="Новая возможность для продаж"
            icon={<FileText size={20} />}
            onClick={() => open({ kind: "deal" })}
          />
          <Quick
            title="Создать задачу"
            subtitle="Запланировать следующий шаг"
            icon={<ListTodo size={20} />}
            onClick={() => open({ kind: "task" })}
          />
        </div>
      </section>
    </>
  );
}
function Stat({
  label,
  value,
  foot,
  tone = "",
  icon,
  amount = false,
}: {
  label: string;
  value: string;
  foot: string;
  tone?: string;
  icon: ReactNode;
  amount?: boolean;
}) {
  return (
    <div className={`stat-card ${tone}`}>
      <div className="stat-top">
        <span>{label}</span>
        <div className="stat-icon">{icon}</div>
      </div>
      <strong className={amount ? "amount-stat" : ""}>{value}</strong>
      <div className="stat-foot">{foot}</div>
    </div>
  );
}
function Quick({
  title,
  subtitle,
  icon,
  onClick,
}: {
  title: string;
  subtitle: string;
  icon: ReactNode;
  onClick: () => void;
}) {
  return (
    <Button variant="outline" className="quick-action" onClick={onClick}>
      <span className="entity-icon">{icon}</span>
      <span>
        <strong>{title}</strong>
        <small>{subtitle}</small>
      </span>
      <ArrowRight size={16} />
    </Button>
  );
}
function SearchBox({
  value,
  onChange,
  placeholder = "Поиск…",
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  return (
    <div className="search-box">
      <Search />
      <input
        className="field-input"
        aria-label="Поиск"
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}
function Pagination({
  page,
  setPage,
  total,
  size = 10,
}: {
  page: number;
  setPage: (p: number) => void;
  total: number;
  size?: number;
}) {
  const pages = Math.max(1, Math.ceil(total / size));
  return (
    <div className="table-footer">
      <span>
        Показано {total ? Math.min((page - 1) * size + 1, total) : 0}–{Math.min(page * size, total)}{" "}
        из {total}
      </span>
      <div className="pagination">
        <Button
          variant="outline"
          size="icon"
          title="Предыдущая страница"
          disabled={page === 1}
          onClick={() => setPage(page - 1)}
        >
          <ChevronLeft />
        </Button>
        <Button variant="secondary" size="icon">
          {page}
        </Button>
        <Button
          variant="outline"
          size="icon"
          title="Следующая страница"
          disabled={page >= pages}
          onClick={() => setPage(page + 1)}
        >
          <ChevronRight />
        </Button>
      </div>
    </div>
  );
}
function Clients({ data, open }: { data: CrmData; open: (s: FormState) => void }) {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [employee, setEmployee] = useState("");
  const [page, setPage] = useState(1);
  const statuses = directoryValues(data.directories, "client_status");
  const editable = (c: ClientListRow) =>
    canAccess(
      c.owner_id,
      data.userId ?? "",
      data.roles.find((r) => r.user_id === data.userId)?.role ?? "",
    );
  // Поиск, фильтры и страницы считает сервер (crm_list_clients под RLS):
  // список не ограничен лимитом снимка и не теряет записи при росте базы.
  const deferredSearch = useDeferredValue(search);
  const filters: Record<string, string> = {};
  if (status) filters["status"] = status;
  if (employee) filters["employee_id"] = employee;
  const list = useCrmList({ entity: "clients", page, size: 10, search: deferredSearch, filters });
  const clients = (list.data?.rows ?? []) as ClientListRow[];
  const total = list.data?.total ?? 0;
  return (
    <>
      <PageHeading
        title="Контрагенты"
        subtitle={`${data.overview.clients_count} контрагентов · организации, ИП и физические лица`}
      >
        <Button onClick={() => open({ kind: "client" })}>
          <Plus />
          Добавить контрагента
        </Button>
      </PageHeading>
      <div className="toolbar">
        <SearchBox
          value={search}
          onChange={(v) => {
            setSearch(v);
            setPage(1);
          }}
          placeholder="Название, ИНН, контактное лицо, телефон или почта"
        />
        <div className="toolbar-filters">
          <select
            className="field-input"
            aria-label="Ответственный сотрудник"
            value={employee}
            onChange={(e) => {
              setEmployee(e.target.value);
              setPage(1);
            }}
          >
            <option value="">Все сотрудники</option>
            {data.employees.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
          </select>
          <select
            className="field-input"
            aria-label="Статус клиента"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="">Все статусы</option>
            {statuses.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </div>
      </div>
      <div className="table-wrap">
        <table className="crm-table">
          <thead>
            <tr>
              <th>Контрагент</th>
              <th>Контакты</th>
              <th>Ответственный</th>
              <th>Последнее общение</th>
              <th>Статус</th>
              <th>Дата создания</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {clients.map((c) => (
              <tr key={c.id}>
                <td>
                  <Link className="client-cell" to="/clients/$clientId" params={{ clientId: c.id }}>
                    <strong>{c.short_name || c.name}</strong>
                  </Link>
                </td>
                <td>
                  {c.main_contact ? (
                    <>
                      <strong>{c.main_contact.name}</strong>
                      <small>{c.main_contact.phones[0] || "—"}</small>
                      <small>{c.main_contact.emails[0] || "—"}</small>
                    </>
                  ) : (
                    "—"
                  )}
                </td>
                <td>{data.employees.find((e) => e.id === c.employee_id)?.name}</td>
                <td>{c.last_contact ? shortDate(c.last_contact) : "—"}</td>
                <td>
                  <Status value={c.status} />
                </td>
                <td>{fullDate(c.created_at)}</td>
                <td>
                  <Button
                    size="icon"
                    variant="ghost"
                    disabled={!editable(c)}
                    title={
                      editable(c)
                        ? "Редактировать контрагента"
                        : "Карточку меняет ответственный менеджер или руководитель"
                    }
                    onClick={() => open({ kind: "client", id: c.id })}
                  >
                    <Pencil size={15} />
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!clients.length && !list.isPending && !list.error && (
          <Empty title="Контрагентов не найдено" />
        )}
      </div>
      {list.isPending && <Empty title="Загрузка контрагентов…" />}
      {list.error && (
        <div className="form-error" role="alert">
          {friendlyError(list.error, loadFailed)}{" "}
          <Button variant="outline" size="sm" onClick={() => void list.refetch()}>
            Повторить
          </Button>
        </div>
      )}
      <Pagination page={page} setPage={setPage} total={total} />
    </>
  );
}
function Documents({
  data,
  domain,
  open,
  preview,
}: {
  data: CrmData;
  domain: "training" | "safety";
  open: (s: FormState) => void;
  preview: (d: Document) => void;
}) {
  const [tab, setTab] = useState("Предложение");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const statuses =
    tab === "Контракт"
      ? [...tenderStatuses]
      : directoryValues(data.directories, documentStatusKind(tab));
  const person = (d: Document) => data.contacts.find((c) => c.id === d.contact_id);
  const clientOf = (d: Document) => data.clients.find((c) => c.id === d.client_id);
  const role = data.roles.find((r) => r.user_id === data.userId)?.role;
  const editable = (d: Document) => canAccess(d.owner_id, data.userId ?? "", role ?? "");
  const docs = data.documents
    .filter(
      (d) =>
        d.domain === domain &&
        d.kind === tab &&
        (!status || d.status === status) &&
        [
          d.number,
          clientOf(d)?.name ?? "",
          clientOf(d)?.short_name ?? "",
          person(d)?.name ?? "",
        ].some((s) => s.toLowerCase().includes(search.toLowerCase())),
    )
    .sort(tab === "Договор" ? compareDocuments : compareProposalsCreated);
  const change = useStateChange();
  const files = useProposalFiles();
  return (
    <>
      <PageHeading
        title={domain === "training" ? "Услуги по обучению" : "Охрана труда"}
        subtitle="Документы, программы и условия для ваших клиентов"
      >
        <Button
          variant="outline"
          onClick={() => open({ kind: "document", domain, documentKind: "Предложение" })}
        >
          <Plus />
          Новое предложение
        </Button>
        {domain === "training" && tab === "Контракт" ? (
          <Button onClick={() => open({ kind: "document", domain, documentKind: "Контракт" })}>
            <Plus />
            Создать контракт
          </Button>
        ) : (
          <Button onClick={() => open({ kind: "document", domain, documentKind: "Договор" })}>
            <Plus />
            Создать договор
          </Button>
        )}
      </PageHeading>
      <div className="tabs-bar" role="tablist" aria-label="Документы раздела">
        {(domain === "training"
          ? ["Предложение", "Договор", "Контракт"]
          : ["Предложение", "Договор"]
        ).map((t) => (
          <Button
            key={t}
            role="tab"
            aria-selected={tab === t}
            variant="ghost"
            className={tab === t ? "selected" : ""}
            onClick={() => {
              setTab(t);
              setStatus("");
              setPage(1);
            }}
          >
            {t === "Предложение"
              ? "Коммерческие предложения"
              : t === "Контракт"
                ? "Контракты"
                : "Договоры"}{" "}
            <span className="text-muted-foreground ml-1">
              {data.documents.filter((d) => d.domain === domain && d.kind === t).length}
            </span>
          </Button>
        ))}
      </div>
      <div className="toolbar">
        <SearchBox
          value={search}
          onChange={(v) => {
            setSearch(v);
            setPage(1);
          }}
          placeholder="Номер, контрагент или контактное лицо"
        />
        <select
          className="field-input"
          aria-label="Статус документа"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
        >
          <option value="">Все статусы</option>
          {statuses.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </div>
      <div className="table-wrap">
        <table className="crm-table">
          <thead>
            <tr>
              <th>Документ</th>
              <th>Контрагент</th>
              <th>Контактное лицо</th>
              <th>Ответственный</th>
              {tab === "Контракт" && <th>Срок оказания услуг</th>}
              <th>Сумма</th>
              <th>Статус</th>
              <th>Действия</th>
            </tr>
          </thead>
          <tbody>
            {docs.slice((page - 1) * 10, page * 10).map((d) => (
              <tr key={d.id}>
                <td>
                  <Button
                    variant="link"
                    className="p-0 h-auto text-foreground"
                    onClick={() => preview(d)}
                  >
                    {d.number}
                  </Button>
                  <small>
                    от {shortDate(d.date)}
                    {d.demo ? " · Демо" : ""}
                    {d.proposal_id
                      ? ` · по КП ${data.documents.find((x) => x.id === d.proposal_id)?.number ?? ""}`
                      : ""}
                  </small>
                </td>
                <td title={clientOf(d)?.name}>
                  {tab === "Предложение" || domain === "training"
                    ? clientOf(d)?.short_name || clientOf(d)?.name
                    : clientOf(d)?.name}
                </td>
                <td>
                  {person(d) ? (
                    <>
                      {person(d)?.name}
                      <small>
                        {
                          data.clientContacts.find(
                            (l) => l.client_id === d.client_id && l.contact_id === d.contact_id,
                          )?.position
                        }
                      </small>
                    </>
                  ) : (
                    "—"
                  )}
                </td>
                <td>{data.employees.find((e) => e.id === d.employee_id)?.name}</td>
                {tab === "Контракт" && (
                  <td>
                    {fullDate(d.service_start ?? "")} — {fullDate(d.service_end ?? "")}
                  </td>
                )}
                <td>
                  <strong>{d.contract_type === "Рамочный" ? "Рамочный" : money(d.total)}</strong>
                </td>
                <td>
                  {d.demo ? (
                    <Status value={d.status} />
                  ) : (
                    <select
                      className="field-input"
                      aria-label={`Статус ${d.number}`}
                      value={d.status}
                      disabled={change.isPending || !editable(d)}
                      title={
                        !editable(d)
                          ? "Статус меняет ответственный менеджер или руководитель"
                          : undefined
                      }
                      onChange={(e) => {
                        const state = statuses.find((s) => s === e.target.value);
                        if (state) change.mutate({ entity: "document", id: d.id, state });
                      }}
                    >
                      {statuses.map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </select>
                  )}
                </td>
                <td>
                  <div className="row-actions">
                    <Button
                      variant="ghost"
                      size="icon"
                      title={
                        d.kind === "Контракт" ? "Открыть контракт" : "Просмотреть и сформировать"
                      }
                      onClick={() => preview(d)}
                    >
                      <Eye size={15} />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      disabled={!editable(d)}
                      title={
                        editable(d)
                          ? "Редактировать документ"
                          : "Изменяет ответственный менеджер или руководитель"
                      }
                      onClick={() => open({ kind: "document", id: d.id })}
                    >
                      <Pencil size={15} />
                    </Button>
                    {!d.demo && d.kind === "Предложение" && (
                      <Button
                        variant="ghost"
                        size="icon"
                        disabled={!editable(d)}
                        title={
                          editable(d)
                            ? "Создать договор на основании КП"
                            : "Договор создаёт ответственный менеджер или руководитель"
                        }
                        aria-label={`Создать договор по ${d.number}`}
                        onClick={() =>
                          open({
                            kind: "document",
                            documentKind: "Договор",
                            domain,
                            proposalId: d.id,
                          })
                        }
                      >
                        <FilePlus2 size={15} />
                      </Button>
                    )}
                    {!d.demo && d.kind !== "Контракт" && (
                      <>
                        <Button
                          variant="ghost"
                          size="icon"
                          title={
                            !editable(d) && !documentVersions(data, d.id).length
                              ? "Файл ещё не сформирован"
                              : "Выгрузить в DOCX"
                          }
                          aria-label={`Выгрузить ${d.number} в DOCX`}
                          disabled={
                            files.pending || (!editable(d) && !documentVersions(data, d.id).length)
                          }
                          onClick={() => files.latest(data, d)}
                        >
                          <Download size={15} />
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            toast.info(
                              "Отправка из CRM пока не подключена. Скачайте файл и отправьте его клиенту вручную.",
                            )
                          }
                        >
                          <Send size={13} />
                          Отправить
                        </Button>
                      </>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!docs.length && (
          <Empty
            title="Документов пока нет"
            text={
              tab === "Контракт"
                ? "Создайте контракт по закупке для клиента."
                : "Создайте предложение или договор для клиента."
            }
          />
        )}
      </div>
      <Pagination page={page} setPage={setPage} total={docs.length} />
      {tab !== "Контракт" && (
        <p className="form-notice">
          Статус «Отправлено клиенту» устанавливается вручную и не означает автоматическую отправку.
        </p>
      )}
    </>
  );
}
function Pipeline({ data, open }: { data: CrmData; open: (s: FormState) => void }) {
  const [search, setSearch] = useState("");
  const [employee, setEmployee] = useState("");
  const change = useStateChange();
  const stages = directoryValues(data.directories, "deal_stage");
  const deals = data.deals.filter(
    (d) =>
      (!employee || d.employee_id === employee) &&
      [d.title, data.clients.find((c) => c.id === d.client_id)?.name ?? ""].some((s) =>
        s.toLowerCase().includes(search.toLowerCase()),
      ),
  );
  return (
    <>
      <PageHeading
        title="Воронка продаж"
        subtitle={`${data.overview.open_deals} открытых сделок · ${money(data.overview.open_amount)}`}
      >
        <Button onClick={() => open({ kind: "deal" })}>
          <Plus />
          Создать сделку
        </Button>
      </PageHeading>
      <div className="toolbar">
        <SearchBox value={search} onChange={setSearch} placeholder="Сделка или контрагент" />
        <select
          className="field-input"
          aria-label="Сотрудник"
          value={employee}
          onChange={(e) => setEmployee(e.target.value)}
        >
          <option value="">Все сотрудники</option>
          {data.employees.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name}
            </option>
          ))}
        </select>
      </div>
      <div className="kanban">
        {stages.map((stage) => (
          <section
            className="kanban-column"
            key={stage}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              const id = e.dataTransfer.getData("text/plain");
              const deal = data.deals.find((d) => d.id === id);
              if (deal && !deal.demo) change.mutate({ entity: "deal", id, state: stage });
            }}
          >
            <div className="kanban-heading">
              <i />
              {stage}
              <b>{deals.filter((d) => d.stage === stage).length}</b>
            </div>
            <div className="kanban-total">
              {money(deals.filter((d) => d.stage === stage).reduce((s, d) => s + d.amount, 0))}
            </div>
            {deals
              .filter((d) => d.stage === stage)
              .map((d) => (
                <article
                  className="deal-card"
                  key={d.id}
                  draggable={!d.demo}
                  onDragStart={(e) => e.dataTransfer.setData("text/plain", d.id)}
                >
                  <div className="flex items-start justify-between gap-2">
                    <h3>{d.title}</h3>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-6 w-6 shrink-0"
                      title="Редактировать сделку"
                      onClick={() => open({ kind: "deal", id: d.id })}
                    >
                      <MoreHorizontal size={14} />
                    </Button>
                  </div>
                  <p>{data.clients.find((c) => c.id === d.client_id)?.name}</p>
                  <strong>{money(d.amount)}</strong>
                  <div className="deal-card-footer">
                    <span>
                      <Initials
                        name={data.employees.find((e) => e.id === d.employee_id)?.name ?? ""}
                      />
                      {data.employees.find((e) => e.id === d.employee_id)?.name.split(" ")[0]}
                    </span>
                    <span>{d.close_date ? shortDate(d.close_date) : "—"}</span>
                  </div>
                  {d.demo ? (
                    <small className="form-notice">Демо · только просмотр</small>
                  ) : (
                    <select
                      className="field-input"
                      aria-label={`Этап ${d.title}`}
                      value={d.stage}
                      disabled={change.isPending}
                      onChange={(e) => {
                        const state = stages.find((s) => s === e.target.value);
                        if (state) change.mutate({ entity: "deal", id: d.id, state });
                      }}
                    >
                      {stages.map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </select>
                  )}
                </article>
              ))}
          </section>
        ))}
      </div>
    </>
  );
}
function Tasks({ data, open }: { data: CrmData; open: (s: FormState) => void }) {
  const [tab, setTab] = useState("Все задачи");
  const [search, setSearch] = useState("");
  const [employee, setEmployee] = useState("");
  const [status, setStatus] = useState("");
  const [priority, setPriority] = useState("");
  const [page, setPage] = useState(1);
  const today = todayDate();
  const change = useStateChange();
  const completed = directoryValueByBehavior(
    data.directories,
    "task_status",
    "completed",
    "Выполнена",
  );
  const reopen =
    directoryValues(data.directories, "task_status").find((status) => status !== completed) ??
    "В работе";
  // Поиск и фильтры выполняет сервер: список не ограничен лимитом снимка и не теряет записи при росте базы.
  const deferredSearch = useDeferredValue(search);
  const filters: Record<string, string> = { completed };
  if (employee) filters["employee_id"] = employee;
  if (priority) filters["priority"] = priority;
  if (tab === "Сегодня") filters["due"] = "today";
  else if (tab === "Просроченные") filters["due"] = "overdue";
  else if (tab === "Выполненные") filters["status"] = completed;
  else if (status) filters["status"] = status;
  const list = useCrmList({ entity: "tasks", page, size: 10, search: deferredSearch, filters });
  const tasks = (list.data?.rows ?? []) as Task[];
  const total = list.data?.total ?? 0;
  return (
    <>
      <PageHeading
        title="Задачи"
        subtitle={`${data.overview.today_tasks} на сегодня · ${data.overview.overdue_tasks} просроченных`}
      >
        <Button onClick={() => open({ kind: "task" })}>
          <Plus />
          Создать задачу
        </Button>
      </PageHeading>
      <div className="tabs-bar">
        {["Все задачи", "Сегодня", "Просроченные", "Выполненные"].map((t) => (
          <Button
            key={t}
            variant="ghost"
            className={tab === t ? "selected" : ""}
            onClick={() => {
              setTab(t);
              setPage(1);
            }}
          >
            {t}
          </Button>
        ))}
      </div>
      <div className="toolbar">
        <SearchBox
          value={search}
          onChange={(v) => {
            setSearch(v);
            setPage(1);
          }}
          placeholder="Поиск по названию задачи"
        />
        <select
          className="field-input"
          aria-label="Исполнитель"
          value={employee}
          onChange={(e) => {
            setEmployee(e.target.value);
            setPage(1);
          }}
        >
          <option value="">Все исполнители</option>
          {data.employees.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name}
            </option>
          ))}
        </select>
        <select
          className="field-input"
          aria-label="Статус"
          value={tab === "Выполненные" ? completed : status}
          disabled={tab === "Выполненные"}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
        >
          <option value="">Все статусы</option>
          {directoryValues(data.directories, "task_status").map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <select
          className="field-input"
          aria-label="Приоритет"
          value={priority}
          onChange={(e) => {
            setPriority(e.target.value);
            setPage(1);
          }}
        >
          <option value="">Любой приоритет</option>
          {["Высокий", "Обычный", "Низкий"].map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
      </div>
      <div className="table-wrap">
        <table className="crm-table">
          <thead>
            <tr>
              <th>Задача</th>
              <th>Контрагент</th>
              <th>Исполнитель</th>
              <th>Срок</th>
              <th>Приоритет</th>
              <th>Статус</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {tasks.map((t) => (
              <tr key={t.id}>
                <td>
                  <div className="flex items-center gap-3">
                    <Button
                      className={`task-check ${t.status === completed ? "done" : ""}`}
                      variant="ghost"
                      size="icon"
                      title={t.status === completed ? "Вернуть в работу" : "Завершить задачу"}
                      onClick={() =>
                        t.demo
                          ? open({ kind: "task", id: t.id, record: t })
                          : change.mutate({
                              entity: "task",
                              id: t.id,
                              state: t.status === completed ? reopen : completed,
                            })
                      }
                    >
                      {t.status === completed && <Check size={12} />}
                    </Button>
                    <strong>{t.title}</strong>
                  </div>
                </td>
                <td>{data.clients.find((c) => c.id === t.client_id)?.short_name || "—"}</td>
                <td>{data.employees.find((e) => e.id === t.employee_id)?.name}</td>
                <td>
                  <span className={isOverdue(t, today, completed) ? "text-warning" : ""}>
                    {shortDate(t.due_date)} · {t.due_time}
                  </span>
                </td>
                <td>
                  <Status value={t.priority} />
                </td>
                <td>
                  <Status value={t.status} />
                </td>
                <td>
                  <Button
                    size="icon"
                    variant="ghost"
                    title="Редактировать задачу"
                    onClick={() => open({ kind: "task", id: t.id, record: t })}
                  >
                    <Pencil size={15} />
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!tasks.length && !list.isPending && !list.error && <Empty title="Задач не найдено" />}
      </div>
      {list.isPending && <Empty title="Загрузка задач…" />}
      {list.error && (
        <div className="form-error" role="alert">
          {friendlyError(list.error, loadFailed)}{" "}
          <Button variant="outline" size="sm" onClick={() => void list.refetch()}>
            Повторить
          </Button>
        </div>
      )}
      <Pagination page={page} setPage={setPage} total={total} />
    </>
  );
}

function Settings({ data }: { data: CrmData }) {
  const { user } = useCrmAuth();
  const [tab, setTab] = useState<
    "profile" | "organization" | "directories" | "services" | "templates"
  >("profile");
  const [name, setName] = useState(data.profile?.display_name ?? "");
  const [phone, setPhone] = useState(data.profile?.phone ?? "");
  const { refresh } = useCrm();
  const save = useServerFn(saveProfile);
  const mutation = useMutation({
    mutationFn: () => save({ data: { display_name: name, phone } }),
    onSuccess: () => {
      refresh("core");
      toast.success("Профиль сохранён");
    },
    onError: (e) => toast.error(friendlyError(e)),
  });
  return (
    <>
      <PageHeading
        title="Настройки"
        subtitle="Личные данные, безопасность, справочники, услуги и шаблоны"
      />
      <div className="tabs-bar" role="tablist" aria-label="Подразделы настроек">
        <Button
          type="button"
          role="tab"
          id="settings-profile-tab"
          aria-selected={tab === "profile"}
          aria-controls="settings-profile-panel"
          variant="ghost"
          className={tab === "profile" ? "selected" : ""}
          onClick={() => setTab("profile")}
        >
          Личный профиль
        </Button>
        {data.roles.some((r) => r.user_id === data.userId && r.role === "admin") && (
          <Button
            type="button"
            role="tab"
            id="settings-organization-tab"
            aria-selected={tab === "organization"}
            aria-controls="settings-organization-panel"
            variant="ghost"
            className={tab === "organization" ? "selected" : ""}
            onClick={() => setTab("organization")}
          >
            Организация
          </Button>
        )}
        <Button
          type="button"
          role="tab"
          id="settings-directories-tab"
          aria-selected={tab === "directories"}
          aria-controls="settings-directories-panel"
          variant="ghost"
          className={tab === "directories" ? "selected" : ""}
          onClick={() => setTab("directories")}
        >
          Справочники
        </Button>
        <Button
          type="button"
          role="tab"
          id="settings-services-tab"
          aria-selected={tab === "services"}
          aria-controls="settings-services-panel"
          variant="ghost"
          className={tab === "services" ? "selected" : ""}
          onClick={() => setTab("services")}
        >
          Услуги
        </Button>
        <Button
          type="button"
          role="tab"
          id="settings-templates-tab"
          aria-selected={tab === "templates"}
          aria-controls="settings-templates-panel"
          variant="ghost"
          className={tab === "templates" ? "selected" : ""}
          onClick={() => setTab("templates")}
        >
          Шаблоны
        </Button>
      </div>
      {tab === "profile" ? (
        <div
          className="settings-grid"
          role="tabpanel"
          id="settings-profile-panel"
          aria-labelledby="settings-profile-tab"
        >
          <section className="settings-section">
            <h2>Личный профиль</h2>
            {user ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  mutation.mutate();
                }}
              >
                <div className="form-grid">
                  <label className="form-field full">
                    Имя и фамилия
                    <input
                      className="field-input"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      required
                      maxLength={120}
                    />
                  </label>
                  <label className="form-field">
                    Телефон
                    <input
                      className="field-input"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      type="tel"
                      maxLength={40}
                    />
                  </label>
                  <label className="form-field">
                    Электронная почта
                    <input className="field-input" value={user.email ?? ""} disabled />
                  </label>
                </div>
                <Button className="mt-5" disabled={mutation.isPending}>
                  Сохранить профиль
                </Button>
              </form>
            ) : (
              <>
                <p>Войдите, чтобы настроить личный профиль.</p>
                <Button asChild className="mt-4">
                  <Link to="/auth">Войти</Link>
                </Button>
              </>
            )}
          </section>
          <section className="settings-section">
            <h2>Рабочее пространство</h2>
            <p>
              <strong className="text-foreground">Учебный центр «Управление Безопасности»</strong>
            </p>
            <div className="flex gap-2 items-center mt-5 text-primary">
              <ShieldCheck size={18} />
              Данные хранятся в Supabase
            </div>
            <dl className="detail-fields mt-6">
              <div>
                <dt>Ваша роль</dt>
                <dd>
                  {user
                    ? roleNames[data.roles.find((r) => r.user_id === user.id)?.role ?? "manager"]
                    : "Гость"}
                </dd>
              </div>
              <div>
                <dt>Часовой пояс</dt>
                <dd>Москва · UTC+3</dd>
              </div>
            </dl>
          </section>
          {user && <PasswordSettings />}
          {data.roles.find((r) => r.user_id === user?.id)?.role === "admin" && <LogoSettings />}
        </div>
      ) : tab === "organization" ? (
        <Deferred>
          <OrganizationSettings data={data} />
        </Deferred>
      ) : tab === "directories" ? (
        <Deferred>
          <DirectorySettings data={data} />
        </Deferred>
      ) : tab === "services" ? (
        <Deferred>
          <ServiceSettings data={data} />
        </Deferred>
      ) : (
        <Deferred>
          <TemplateSettings data={data} />
        </Deferred>
      )}
    </>
  );
}
function PasswordSettings() {
  const [cur, setCur] = useState("");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pw.length < 8) {
      toast.error("Новый пароль должен быть не короче 8 символов");
      return;
    }
    if (pw !== pw2) {
      toast.error("Пароли не совпадают");
      return;
    }
    setBusy(true);
    const { error } = await supabase.auth.updateUser({
      password: pw,
      current_password: cur,
    } as Parameters<typeof supabase.auth.updateUser>[0]);
    setBusy(false);
    if (error) {
      toast.error(
        /current|invalid|incorrect/i.test(error.message)
          ? "Текущий пароль указан неверно"
          : /same|different/i.test(error.message)
            ? "Новый пароль должен отличаться от текущего"
            : /weak|pwned|leaked/i.test(error.message)
              ? "Пароль слишком простой, выберите другой"
              : "Не удалось сменить пароль",
      );
      return;
    }
    setCur("");
    setPw("");
    setPw2("");
    toast.success("Пароль изменён");
  };
  return (
    <section className="settings-section">
      <h2>Смена пароля</h2>
      <form onSubmit={submit}>
        <div className="form-grid">
          <label className="form-field full">
            Текущий пароль
            <input
              className="field-input"
              type="password"
              autoComplete="current-password"
              value={cur}
              onChange={(e) => setCur(e.target.value)}
              required
            />
          </label>
          <label className="form-field">
            Новый пароль
            <input
              className="field-input"
              type="password"
              autoComplete="new-password"
              minLength={8}
              value={pw}
              onChange={(e) => setPw(e.target.value)}
              required
            />
          </label>
          <label className="form-field">
            Повторите пароль
            <input
              className="field-input"
              type="password"
              autoComplete="new-password"
              minLength={8}
              value={pw2}
              onChange={(e) => setPw2(e.target.value)}
              required
            />
          </label>
        </div>
        <Button className="mt-5" disabled={busy}>
          Сменить пароль
        </Button>
      </form>
    </section>
  );
}
function LogoSettings() {
  const qc = useQueryClient();
  const { data: logo } = useQuery(logoQuery());
  const save = useServerFn(saveLogo);
  const m = useMutation({
    mutationFn: (v: string | null) => save({ data: { logo: v } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["app-logo"] });
      toast.success("Логотип обновлён");
    },
    onError: (e) => toast.error(friendlyError(e)),
  });
  const pick = (f?: File) => {
    if (!f) return;
    if (f.size > 500000) {
      toast.error("Файл больше 500 КБ");
      return;
    }
    const r = new FileReader();
    r.onload = () => m.mutate(String(r.result));
    r.readAsDataURL(f);
  };
  return (
    <section className="settings-section">
      <h2>Логотип</h2>
      <p>PNG, JPG, WEBP или SVG до 500 КБ. Логотип показывается в меню.</p>
      <div className="flex gap-4 items-center mt-5">
        {logo?.logo ? (
          <img src={logo.logo} alt="Текущий логотип" className="brand-logo" />
        ) : (
          <Brand compact />
        )}
        <label className="cursor-pointer">
          <span className="sr-only">Загрузить логотип</span>
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp,image/svg+xml"
            className="text-sm"
            disabled={m.isPending}
            onChange={(e) => {
              pick(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </label>
        {logo?.logo && (
          <Button variant="outline" size="sm" disabled={m.isPending} onClick={() => m.mutate(null)}>
            Вернуть стандартный
          </Button>
        )}
      </div>
    </section>
  );
}
