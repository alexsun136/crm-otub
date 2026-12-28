import { useQuery } from "@tanstack/react-query";
import { getLogo } from "@/lib/crm.functions";
import { useState, type ReactNode } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import {
  LayoutDashboard,
  Building2,
  GraduationCap,
  ShieldCheck,
  GitBranch,
  ListTodo,
  Users,
  Settings,
  Bell,
  ChevronDown,
  PanelLeftOpen,
  ChevronLeft,
  ChevronRight,
  LogOut,
  Shield,
  ArrowRight,
  ClipboardList,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useCrmAuth } from "./auth";
import { useCrm } from "./store";
import { directoryValueByBehavior, roleNames, shortDate } from "@/lib/crm-rules";
export const navigation = [
  { title: "Главная", path: "/" as const, icon: LayoutDashboard },
  { title: "Контрагенты", path: "/clients" as const, icon: Building2 },
  { title: "Обучение", path: "/training" as const, icon: GraduationCap },
  { title: "Охрана труда", path: "/safety" as const, icon: ShieldCheck },
  { title: "Воронка продаж", path: "/pipeline" as const, icon: GitBranch },
  { title: "Задачи", path: "/tasks" as const, icon: ListTodo },
  { title: "Сотрудники", path: "/employees" as const, icon: Users },
  { title: "Заявки", path: "/requests" as const, icon: ClipboardList },
  { title: "Настройки", path: "/settings" as const, icon: Settings },
];
/** Раздел «Заявки» — окно методиста: показываем методисту, руководителю и администратору. */
export const visibleNavigation = (role: string | undefined) =>
  navigation.filter(
    (item) =>
      item.path !== "/requests" || role === "methodist" || role === "leader" || role === "admin",
  );
export const logoQuery = () => ({
  queryKey: ["app-logo"],
  queryFn: () => getLogo(),
  staleTime: 300000,
});
export function Brand({ compact = false }: { compact?: boolean }) {
  const { data: logo } = useQuery(logoQuery());
  return (
    <div className="brand">
      {logo?.logo ? (
        <img src={logo.logo} alt="Логотип" className="brand-logo" />
      ) : (
        <div className="brand-mark">
          <Shield size={26} strokeWidth={1.7} />
          <span className="brand-flame" />
        </div>
      )}
      {!compact && (
        <div>
          <strong>Учебный центр</strong>
          <small>«Управление Безопасности»</small>
        </div>
      )}
    </div>
  );
}
export function CrmShell({ children }: { children: ReactNode }) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobile, setMobile] = useState(false);
  const { user, signOut } = useCrmAuth();
  const { data } = useCrm();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const role = data?.roles.find((r) => r.user_id === user?.id)?.role;
  const name = data?.profile?.display_name ?? "Гость";
  const completed = directoryValueByBehavior(
    data?.directories ?? [],
    "task_status",
    "completed",
    "Выполнена",
  );
  return (
    <div className={`crm-layout ${collapsed ? "is-collapsed" : ""}`}>
      {mobile && <div className="mobile-scrim" onClick={() => setMobile(false)} />}
      <aside className={`crm-sidebar ${mobile ? "mobile-open" : ""}`}>
        <button
          type="button"
          className="sidebar-toggle"
          aria-label={collapsed ? "Развернуть меню" : "Свернуть меню"}
          title={collapsed ? "Развернуть меню" : "Свернуть меню"}
          onClick={() => setCollapsed(!collapsed)}
        >
          {collapsed ? <ChevronRight size={15} /> : <ChevronLeft size={15} />}
        </button>
        <Link to="/" className="brand-link">
          <Brand compact={collapsed} />
        </Link>
        <nav>
          {visibleNavigation(role).map((n) => (
            <Link
              key={n.path}
              to={n.path}
              title={collapsed ? n.title : undefined}
              onClick={() => setMobile(false)}
              className={`nav-item ${(n.path === "/" ? path === "/" : path.startsWith(n.path)) ? "active" : ""}`}
            >
              <n.icon size={18} />
              <span>{n.title}</span>
              {n.path === "/tasks" && !!data?.overview.today_tasks && (
                <b>{data.overview.today_tasks}</b>
              )}
            </Link>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="secure-note">
            <ShieldCheck size={18} />
            <div>
              <strong>Данные защищены</strong>
              <small>Доступ по вашей роли</small>
            </div>
          </div>
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="ghost" className="account-button">
                <span className="avatar">{name.slice(0, 1).toUpperCase()}</span>
                <span className="account-label">
                  <strong>{name}</strong>
                  <small>{user ? roleNames[role ?? "manager"] : "Ознакомительный режим"}</small>
                </span>
                <ChevronDown size={14} />
              </Button>
            </PopoverTrigger>
            <PopoverContent side="top" className="w-60">
              {user ? (
                <>
                  <div className="mb-3 truncate text-sm text-muted-foreground">{user.email}</div>
                  <Button
                    variant="ghost"
                    className="w-full justify-start"
                    onClick={() => void signOut()}
                  >
                    <LogOut />
                    Выйти из аккаунта
                  </Button>
                </>
              ) : (
                <Button asChild className="w-full">
                  <Link to="/auth">
                    Войти в CRM <ArrowRight />
                  </Link>
                </Button>
              )}
            </PopoverContent>
          </Popover>
        </div>
      </aside>
      <div className="crm-main">
        <header className="crm-header">
          <Button
            size="icon"
            variant="ghost"
            className="mobile-toggle"
            aria-label="Открыть меню"
            onClick={() => setMobile(!mobile)}
          >
            <PanelLeftOpen />
          </Button>
          <div className="header-actions">
            {!user && (
              <Button variant="outline" size="sm" asChild>
                <Link to="/auth">Войти</Link>
              </Button>
            )}
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  size="icon"
                  title="Уведомления"
                  className="notification-button"
                >
                  <Bell />
                  {!!data?.overview.overdue_tasks && <i />}
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-80">
                <h3 className="mb-3 font-semibold">Требуют внимания</h3>
                {data?.tasks
                  .filter((t) => t.status !== completed)
                  .slice(0, 4)
                  .map((t) => (
                    <Link to="/tasks" key={t.id} className="notification-row">
                      <ListTodo size={16} />
                      <span>
                        {t.title}
                        <small>{shortDate(t.due_date)}</small>
                      </span>
                    </Link>
                  ))}
              </PopoverContent>
            </Popover>
            <span className="header-avatar">{name.slice(0, 1).toUpperCase()}</span>
          </div>
        </header>
        <main className="crm-content">{children}</main>
        <footer className="crm-footer">
          <span>© 2026 Учебный центр «Управление Безопасности»</span>
          <span>
            <ShieldCheck size={13} /> Данные защищены
          </span>
        </footer>
      </div>
    </div>
  );
}
