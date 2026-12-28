import { useId, useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { LoaderCircle, Mail, Pencil, UserPlus, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { DateField } from "./date-field";
import { useCrm } from "./store";
import { friendlyError, roleNames } from "@/lib/crm-rules";
import {
  changeRole,
  createEmployee,
  employeeEditSchema,
  employeeRoles,
  employeeSchema,
  saveEmployee,
  sendPasswordLink,
  setEmployeeAccess,
  setEmployeePassword,
  setFacsimileAccess,
} from "@/lib/crm.functions";
import type { CrmData, Role } from "@/lib/crm-types";

type Employee = CrmData["employees"][number];

/** Отдел — не отдельная колонка в базе, поэтому он выводится из должности и роли. */
const departments: Record<Role, string> = {
  admin: "Администрация",
  leader: "Руководство",
  manager: "Отдел продаж",
  accountant: "Бухгалтерия",
  methodist: "Учебный отдел",
};

/** Отдел читается из должности, роль — запасной вариант. Отдельной колонки в базе нет. */
export const employeeDepartment = (role?: Role, jobTitle = "") => {
  if (role === "admin") return "Администрация";
  const title = jobTitle.toLocaleLowerCase("ru-RU");
  if (title.includes("бухгалтер")) return "Бухгалтерия";
  if (title.includes("охраны труда")) return "Отдел охраны труда";
  if (title.includes("обучен") || title.includes("методист") || title.includes("учебн"))
    return "Учебный отдел";
  if (title.includes("продаж") || title.includes("менеджер") || title.includes("руководител"))
    return "Отдел продаж";
  return role ? departments[role] : "—";
};
export const employeeInitial = (name: string) =>
  name.trim().slice(0, 1).toLocaleUpperCase("ru-RU") || "?";
const avatarTone = (name: string) => ((name.trim().charCodeAt(0) || 0) % 6) + 1;

function EmployeeStatus({ active }: { active: boolean }) {
  return (
    <span className={`employee-status ${active ? "active" : "blocked"}`}>
      {active ? "Активен" : "Заблокирован"}
    </span>
  );
}

/** Список сотрудников: строки открывают карточку, где администратор меняет роль, доступ и пароль. */
export function Employees({ data }: { data: CrmData }) {
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Employee | null>(null);
  const role = data.roles.find((item) => item.user_id === data.userId)?.role;
  const admin = role === "admin";
  const roleOf = (userId: string | null): Role | undefined =>
    userId ? data.roles.find((item) => item.user_id === userId)?.role : undefined;
  const currentEditing = editing
    ? (data.employees.find((item) => item.id === editing.id) ?? editing)
    : null;

  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Сотрудники</h1>
          <p>Команда учебного центра, роли и доступ в CRM</p>
        </div>
        {admin && (
          <div className="heading-actions">
            <Button onClick={() => setAdding(true)}>
              <UserPlus />
              Создать пользователя
            </Button>
          </div>
        )}
      </div>
      <div className="table-wrap">
        <table className="crm-table employee-table">
          <thead>
            <tr>
              <th>Имя</th>
              <th>Отдел</th>
              <th>Роль доступа</th>
              <th>Телефон</th>
              <th>Эл. почта</th>
              <th>Статус</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {data.employees.map((employee) => {
              const employeeRole = roleOf(employee.user_id);
              return (
                <tr key={employee.id} className={employee.active ? "" : "is-inactive"}>
                  <td>
                    <div className="employee-person">
                      <span className={`employee-avatar tone-${avatarTone(employee.name)}`}>
                        {employeeInitial(employee.name)}
                      </span>
                      <div>
                        <strong title={employee.name}>{employee.name}</strong>
                        <small>
                          {employee.job_title || "Должность не указана"}
                          {employee.demo ? " · Демо" : ""}
                        </small>
                      </div>
                    </div>
                  </td>
                  <td>{employeeDepartment(employeeRole, employee.job_title)}</td>
                  <td>
                    {employeeRole ? (
                      roleNames[employeeRole]
                    ) : (
                      <span
                        className="employee-no-role"
                        title="У сотрудника нет учётной записи или роли"
                      >
                        Нет доступа
                      </span>
                    )}
                  </td>
                  <td>
                    {employee.phone || "—"}
                    {employee.extension ? (
                      <small className="block text-muted-foreground">
                        доб. {employee.extension}
                      </small>
                    ) : null}
                  </td>
                  <td>
                    {employee.email ? (
                      <a
                        className="employee-email"
                        href={`mailto:${employee.email}`}
                        title={employee.email}
                      >
                        <Mail size={12} />
                        <span>{employee.email}</span>
                      </a>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td>
                    <EmployeeStatus active={employee.active} />
                  </td>
                  <td>
                    {!employee.demo && (
                      <Button
                        variant="ghost"
                        size="icon"
                        title="Открыть карточку сотрудника"
                        aria-label={`Открыть карточку ${employee.name}`}
                        onClick={() => setEditing(employee)}
                      >
                        <Pencil size={15} />
                      </Button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!data.employees.length && (
          <div className="empty-state">
            <Users size={27} />
            <strong>Сотрудников пока нет</strong>
            <p>
              {admin
                ? "Нажмите «Создать пользователя», чтобы добавить первого сотрудника."
                : "Обратитесь к администратору, чтобы добавить сотрудников."}
            </p>
          </div>
        )}
      </div>
      {admin && (adding || currentEditing) && (
        <EmployeeDialog
          employee={currentEditing ?? undefined}
          canManage
          currentUserId={data.userId}
          onClose={() => {
            setAdding(false);
            setEditing(null);
          }}
        />
      )}
    </>
  );
}

type EmployeeFormValues = {
  name: string;
  job_title: string;
  phone: string;
  extension: string;
  birth_date: string;
  hired_at: string;
  email: string;
  role: string;
};
/** Одна форма на создание и правку: пустые поля для нового сотрудника, данные выбранного — для существующего. */
const employeeForm = (employee?: Employee): EmployeeFormValues => ({
  name: employee?.name ?? "",
  job_title: employee?.job_title || "Менеджер",
  phone: employee?.phone ?? "",
  extension: employee?.extension ?? "",
  birth_date: employee?.birth_date ?? "",
  hired_at: employee?.hired_at ?? "",
  email: "",
  role: "manager",
});

export function EmployeeDialog({
  employee,
  onClose,
  canManage = false,
  currentUserId = null,
}: {
  employee?: Employee | undefined;
  onClose: () => void;
  canManage?: boolean;
  currentUserId?: string | null;
}) {
  const editing = !!employee;
  const formId = useId();
  const [values, setValues] = useState(() => employeeForm(employee));
  const [error, setError] = useState("");
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const { data, refresh } = useCrm();
  const roles = data?.roles ?? [];
  const role = employee?.user_id
    ? roles.find((item) => item.user_id === employee.user_id)?.role
    : undefined;
  const isSelf = !!employee?.user_id && employee.user_id === currentUserId;
  const canManageEmployee = editing && canManage && !!employee?.user_id && !employee.demo;
  const create = useServerFn(createEmployee);
  const save = useServerFn(saveEmployee);
  const callRole = useServerFn(changeRole);
  const callAccess = useServerFn(setEmployeeAccess);
  const callLink = useServerFn(sendPasswordLink);
  const callFacsimile = useServerFn(setFacsimileAccess);
  const callPassword = useServerFn(setEmployeePassword);

  const mutation = useMutation({
    mutationFn: (input: unknown) =>
      editing ? save({ data: input as never }) : create({ data: input as never }),
    onSuccess: (result) => {
      refresh("core");
      const extras = (result as { extras?: boolean } | undefined)?.extras;
      if (editing) toast.success("Карточка сотрудника сохранена");
      else if (extras === false)
        toast.warning(
          "Сотрудник добавлен, но телефон и даты не сохранены: в базе нет новых колонок. Примените миграцию 2026-12-25_employee_roles_and_card.sql и внесите их в карточку.",
        );
      else toast.success("Сотрудник добавлен, письмо для установки пароля отправлено");
      onClose();
    },
    onError: (e) => setError(friendlyError(e)),
  });
  const roleMutation = useMutation({
    mutationFn: (input: { user_id: string; role: Role }) => callRole({ data: input }),
    onSuccess: () => {
      refresh("core");
      toast.success("Роль обновлена");
    },
    onError: (e) => toast.error(friendlyError(e)),
  });
  const accessMutation = useMutation({
    mutationFn: (input: { user_id: string; active: boolean }) => callAccess({ data: input }),
    onSuccess: (_result, variables) => {
      refresh("core");
      toast.success(variables.active ? "Доступ восстановлен" : "Доступ заблокирован");
    },
    onError: (e) => toast.error(friendlyError(e)),
  });
  const linkMutation = useMutation({
    mutationFn: (userId: string) =>
      callLink({ data: { user_id: userId, origin: window.location.origin } }),
    onSuccess: () => toast.success("Письмо со ссылкой для установки пароля отправлено"),
    onError: (e) => toast.error(friendlyError(e)),
  });
  const facsimileMutation = useMutation({
    mutationFn: (input: { user_id: string; allowed: boolean }) => callFacsimile({ data: input }),
    onSuccess: (_result, variables) => {
      refresh("core");
      toast.success(
        variables.allowed
          ? "Сотрудник может формировать документы с подписью и печатью"
          : "Право на подпись и печать снято",
      );
    },
    onError: (e) => toast.error(friendlyError(e)),
  });
  const passwordMutation = useMutation({
    mutationFn: (input: { user_id: string; password: string }) => callPassword({ data: input }),
    onSuccess: () => {
      setPassword("");
      setRepeat("");
      setPasswordError("");
      toast.success("Пароль изменён. Передайте его сотруднику лично.");
    },
    onError: (e) => setPasswordError(friendlyError(e)),
  });

  const set = (key: keyof EmployeeFormValues) => (event: { target: { value: string } }) =>
    setValues((current) => ({ ...current, [key]: event.target.value }));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setError("");
    const checked =
      editing && employee
        ? employeeEditSchema.safeParse({ ...values, id: employee.id })
        : employeeSchema.safeParse({ ...values, origin: window.location.origin });
    if (!checked.success) {
      setError(checked.error.issues.map((issue) => issue.message).join("; "));
      return;
    }
    mutation.mutate(checked.data);
  };
  const submitPassword = () => {
    if (!employee?.user_id) return;
    setPasswordError("");
    if (password.length < 8) {
      setPasswordError("Пароль должен быть не короче 8 символов");
      return;
    }
    if (password !== repeat) {
      setPasswordError("Пароли не совпадают");
      return;
    }
    passwordMutation.mutate({ user_id: employee.user_id, password });
  };
  const facsimile = !!roles.find((item) => item.user_id === employee?.user_id)?.facsimile;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="form-dialog">
        <DialogTitle>{editing ? "Карточка сотрудника" : "Новый сотрудник"}</DialogTitle>
        <DialogDescription>
          {editing
            ? "Личные данные, роль и доступ. Почта входа не меняется."
            : "Учётную запись создаёт администратор. Самостоятельная регистрация закрыта."}
        </DialogDescription>
        <form id={formId} onSubmit={submit}>
          {error && (
            <div className="form-error" role="alert">
              {error}
            </div>
          )}
          <div className="form-grid">
            <label className="form-field full">
              Имя и фамилия *
              <input
                className="field-input"
                value={values.name}
                onChange={set("name")}
                required
                maxLength={120}
              />
            </label>
            {editing ? (
              <label className="form-field full">
                Электронная почта
                <input className="field-input" value={employee?.email ?? ""} disabled />
                <small className="field-hint">Почта входа не меняется</small>
              </label>
            ) : (
              <label className="form-field full">
                Электронная почта *
                <input
                  className="field-input"
                  type="email"
                  value={values.email}
                  onChange={set("email")}
                  required
                  maxLength={255}
                  autoComplete="off"
                />
              </label>
            )}
            <label className={editing ? "form-field full" : "form-field"}>
              Должность
              <input
                className="field-input"
                value={values.job_title}
                onChange={set("job_title")}
                maxLength={120}
              />
            </label>
            {!editing && (
              <label className="form-field">
                Роль *
                <select className="field-input" value={values.role} onChange={set("role")}>
                  {employeeRoles.map((item) => (
                    <option key={item} value={item}>
                      {roleNames[item]}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="form-field">
              Телефон
              <input
                className="field-input"
                type="tel"
                value={values.phone}
                onChange={set("phone")}
                maxLength={40}
                autoComplete="off"
                placeholder="+7 (000) 000-00-00"
              />
            </label>
            <label className="form-field">
              Добавочный номер
              <input
                className="field-input"
                value={values.extension}
                onChange={set("extension")}
                maxLength={20}
                inputMode="numeric"
                autoComplete="off"
                placeholder="Например, 214"
              />
            </label>
            <label className="form-field">
              Дата рождения
              <DateField
                value={values.birth_date}
                onChange={(value) => setValues((current) => ({ ...current, birth_date: value }))}
                future={false}
              />
            </label>
            <label className="form-field">
              Дата приёма на работу
              <DateField
                value={values.hired_at}
                onChange={(value) => setValues((current) => ({ ...current, hired_at: value }))}
              />
            </label>
            {!editing && (
              <p className="form-notice form-field full">
                Сотрудник получит письмо со ссылкой и сам задаст пароль. Пароль не знает никто,
                кроме него.
              </p>
            )}
          </div>
          {canManageEmployee && employee && (
            <>
              <section className="employee-manage-section" aria-label="Доступ и роль">
                <h3>Доступ и роль</h3>
                <div className="form-grid">
                  <label className="form-field">
                    Роль доступа
                    <select
                      className="field-input"
                      value={role ?? ""}
                      disabled={isSelf || roleMutation.isPending}
                      onChange={(event) => {
                        const next = event.target.value;
                        if (employee.user_id && (employeeRoles as readonly string[]).includes(next))
                          roleMutation.mutate({ user_id: employee.user_id, role: next as Role });
                      }}
                    >
                      {!role && (
                        <option value="" disabled>
                          Без роли
                        </option>
                      )}
                      {employeeRoles.map((item) => (
                        <option key={item} value={item}>
                          {roleNames[item]}
                        </option>
                      ))}
                    </select>
                    {isSelf && <small className="field-hint">Свою роль изменить нельзя</small>}
                  </label>
                  <div className="form-field">
                    Статус
                    <div className="employee-access-row">
                      <EmployeeStatus active={employee.active} />
                      {!isSelf && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={accessMutation.isPending}
                          onClick={() =>
                            employee.user_id &&
                            accessMutation.mutate({
                              user_id: employee.user_id,
                              active: !employee.active,
                            })
                          }
                        >
                          {employee.active ? "Заблокировать доступ" : "Вернуть доступ"}
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
                {!isSelf && employee.active && (
                  <div className="employee-manage-actions">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={linkMutation.isPending}
                      title="Сотрудник получит письмо и сам задаст пароль"
                      onClick={() => employee.user_id && linkMutation.mutate(employee.user_id)}
                    >
                      {linkMutation.isPending ? <LoaderCircle className="animate-spin" /> : null}
                      Отправить ссылку для пароля
                    </Button>
                  </div>
                )}
              </section>
              <section
                className="employee-manage-section"
                aria-label="Пароль сотрудника"
                onKeyDown={(event) => {
                  if (event.key === "Enter" && event.target instanceof HTMLInputElement) {
                    event.preventDefault();
                    event.stopPropagation();
                    submitPassword();
                  }
                }}
              >
                <h3>Пароль</h3>
                {isSelf ? (
                  <p className="form-notice">
                    Свой пароль меняйте в «Настройках» → «Смена пароля».
                  </p>
                ) : (
                  <>
                    {passwordError && (
                      <div className="form-error" role="alert">
                        {passwordError}
                      </div>
                    )}
                    <div className="form-grid">
                      <label className="form-field">
                        Новый пароль
                        <input
                          className="field-input"
                          type="password"
                          autoComplete="new-password"
                          minLength={8}
                          maxLength={64}
                          value={password}
                          onChange={(event) => {
                            setPassword(event.target.value);
                            setPasswordError("");
                          }}
                        />
                      </label>
                      <label className="form-field">
                        Повторите пароль
                        <input
                          className="field-input"
                          type="password"
                          autoComplete="new-password"
                          minLength={8}
                          maxLength={64}
                          value={repeat}
                          onChange={(event) => {
                            setRepeat(event.target.value);
                            setPasswordError("");
                          }}
                        />
                      </label>
                    </div>
                    <div className="employee-manage-actions">
                      <Button
                        type="button"
                        size="sm"
                        disabled={passwordMutation.isPending}
                        onClick={submitPassword}
                      >
                        {passwordMutation.isPending && <LoaderCircle className="animate-spin" />}
                        Задать пароль
                      </Button>
                      <span className="form-notice">
                        Пароль не сохраняется в CRM — передайте его сотруднику лично.
                      </span>
                    </div>
                  </>
                )}
              </section>
              {role === "admin" ? (
                <p className="form-notice">
                  Подпись и печать в документах: доступно администратору всегда
                </p>
              ) : (
                <label className="same-check">
                  <input
                    type="checkbox"
                    checked={facsimile}
                    disabled={facsimileMutation.isPending}
                    onChange={(event) =>
                      employee.user_id &&
                      facsimileMutation.mutate({
                        user_id: employee.user_id,
                        allowed: event.target.checked,
                      })
                    }
                  />
                  Может формировать документы с подписью и печатью
                </label>
              )}
            </>
          )}
          <div className="form-footer">
            <Button type="button" variant="outline" onClick={onClose}>
              Отмена
            </Button>
            <Button type="submit" form={formId} disabled={mutation.isPending}>
              {mutation.isPending && <LoaderCircle className="animate-spin" />}
              {editing ? "Сохранить" : "Добавить сотрудника"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
