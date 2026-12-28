import { useState, useEffect, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { LoaderCircle, CheckCircle2, Shield, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { logoQuery } from "./shell";
import { useCrmAuth } from "./auth";
import { z } from "zod";
const credentials = z.object({
  email: z.email(),
  password: z.string().min(8, "Пароль должен содержать не менее 8 символов").max(128),
});
const noAccount = (m: string) =>
  /signups? not allowed|signup.*disabled/i.test(m)
    ? "Для этой почты нет учётной записи. Обратитесь к администратору CRM."
    : /banned/i.test(m)
      ? "Доступ заблокирован. Обратитесь к администратору."
      : /[а-яё]/i.test(m)
        ? m
        : "Не удалось войти. Повторите попытку.";
/** Sign-in and recovery share a centered form and a corner brand mark. */
function AuthLayout({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
}) {
  const { data: logo } = useQuery(logoQuery());
  return (
    <div className="auth-page">
      <header className="auth-brand">
        {logo?.logo ? (
          <img src={logo.logo} alt="Логотип" className="auth-logo" />
        ) : (
          <>
            <Shield size={56} strokeWidth={1.4} />
            <p className="auth-company">
              Управление
              <br />
              Безопасности<small>Учебно-консалтинговый центр</small>
            </p>
          </>
        )}
      </header>
      <div className="auth-arcs" aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
      </div>
      <main className="auth-main">
        <div className="auth-panel">
          <h1>{title}</h1>
          <p className="auth-subtitle">{subtitle}</p>
          {children}
        </div>
      </main>
    </div>
  );
}
export function SignIn() {
  const { user, ready } = useCrmAuth();
  const navigate = useNavigate();
  const [mode, setMode] = useState<"login" | "forgot">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  useEffect(() => {
    if (ready && user) void navigate({ to: "/" });
  }, [ready, user, navigate]);
  useEffect(() => {
    const p = new URLSearchParams(window.location.hash.slice(1) || window.location.search);
    const d = p.get("error_description") ?? p.get("error");
    if (d) setError(noAccount(d));
  }, []);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setMessage("");
    setBusy(true);
    try {
      if (mode === "forgot") {
        const parsed = z.email().safeParse(email);
        if (!parsed.success) throw new Error("Укажите корректную электронную почту");
        const r = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: `${window.location.origin}/reset-password`,
        });
        if (r.error) throw r.error;
        setMessage(
          "Если учётная запись существует, письмо со ссылкой для восстановления отправлено.",
        );
      } else {
        const p = credentials.safeParse({ email, password });
        if (!p.success) throw new Error(p.error.issues[0]?.message ?? "Проверьте поля");
        const r = await supabase.auth.signInWithPassword({ email, password });
        if (r.error)
          throw new Error(
            r.error.message === "Invalid login credentials"
              ? "Неверная почта или пароль"
              : /banned/i.test(r.error.message)
                ? "Доступ заблокирован. Обратитесь к администратору."
                : "Не удалось войти. Повторите попытку.",
          );
        await navigate({ to: "/" });
      }
    } catch (e) {
      setError(noAccount(e instanceof Error ? e.message : ""));
    } finally {
      setBusy(false);
    }
  };
  const switchMode = (m: typeof mode) => {
    setMode(m);
    setError("");
    setMessage("");
  };
  return (
    <AuthLayout
      title={mode === "forgot" ? "Восстановление доступа" : "Авторизация"}
      subtitle={mode === "forgot" ? "Отправим ссылку на вашу электронную почту" : ""}
    >
      <div className="auth-card">
        {error && (
          <div className="form-error" role="alert">
            {error}
          </div>
        )}
        {message ? (
          <div className="auth-message">
            <CheckCircle2 className="text-primary" />
            {message}
            <Button variant="outline" onClick={() => switchMode("login")}>
              Вернуться ко входу
            </Button>
          </div>
        ) : (
          <form onSubmit={(e) => void submit(e)}>
            <label className="form-field">
              Логин
              <input
                className="field-input"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                maxLength={255}
                autoComplete="email"
              />
            </label>
            {mode === "login" && (
              <label className="form-field">
                Пароль
                <input
                  className="field-input"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  minLength={8}
                  maxLength={128}
                  autoComplete="current-password"
                />
              </label>
            )}
            <button
              type="button"
              className="auth-link"
              onClick={() => switchMode(mode === "login" ? "forgot" : "login")}
            >
              {mode === "login" ? "Забыли пароль?" : "Вернуться ко входу"}
            </button>
            <Button disabled={busy} type="submit">
              {busy && <LoaderCircle className="animate-spin" />}
              {mode === "forgot" ? "Отправить ссылку" : "Войти"}
              {!busy && <ArrowRight aria-hidden="true" />}
            </Button>
          </form>
        )}
      </div>
      <p className="auth-note">Учётные записи создаёт администратор CRM.</p>
    </AuthLayout>
  );
}
export function ResetPassword() {
  const { recovery, user, ready } = useCrmAuth();
  const [link, setLink] = useState<"recovery" | "setup" | null>(null);
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  // The link kind is read once, before the sign-in library clears the address.
  useEffect(() => {
    const type = new URLSearchParams(window.location.hash.slice(1)).get("type");
    if (new URLSearchParams(window.location.search).get("setup") === "1" || type === "invite")
      setLink("setup");
    else if (type === "recovery") setLink("recovery");
  }, []);
  const setup = link === "setup";
  const valid = recovery || (link !== null && ready && !!user);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    if (!valid) {
      setError("Откройте ссылку из письма.");
      return;
    }
    if (password.length < 8 || password !== repeat) {
      setError("Пароли должны совпадать и содержать не менее 8 символов.");
      return;
    }
    setBusy(true);
    const r = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (r.error) {
      console.error("[crm] password update failed", r.error.message);
      setError(
        /weak|pwned|leaked/i.test(r.error.message)
          ? "Пароль слишком простой или встречается в утечках. Выберите другой."
          : /different|same/i.test(r.error.message)
            ? "Новый пароль должен отличаться от прежнего."
            : "Не удалось сохранить пароль. Откройте ссылку из письма ещё раз.",
      );
    } else setDone(true);
  };
  return (
    <AuthLayout
      title={setup ? "Установка пароля" : "Новый пароль"}
      subtitle={
        done
          ? "Пароль сохранён"
          : valid
            ? setup
              ? "Придумайте пароль для входа в CRM"
              : "Установите новый пароль для входа"
            : link !== null && !ready
              ? "Проверяем ссылку…"
              : "Ссылка недействительна или устарела"
      }
    >
      <div className="auth-card">
        {error && (
          <div className="form-error" role="alert">
            {error}
          </div>
        )}
        {done ? (
          <Button asChild>
            <Link to="/">Перейти в CRM</Link>
          </Button>
        ) : valid ? (
          <form onSubmit={(e) => void submit(e)}>
            <label className="form-field">
              Новый пароль
              <input
                type="password"
                className="field-input"
                required
                minLength={8}
                maxLength={128}
                autoComplete="new-password"
                placeholder="Не менее 8 символов"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            <label className="form-field">
              Повторите пароль
              <input
                type="password"
                className="field-input"
                required
                minLength={8}
                maxLength={128}
                autoComplete="new-password"
                value={repeat}
                onChange={(e) => setRepeat(e.target.value)}
              />
            </label>
            <Button disabled={busy}>
              {busy && <LoaderCircle className="animate-spin" />}Сохранить пароль
            </Button>
          </form>
        ) : (
          <>
            <p className="auth-note">
              Запросите новую ссылку на странице входа или у администратора.
            </p>
            <Button asChild variant="outline">
              <Link to="/auth">Вернуться ко входу</Link>
            </Button>
          </>
        )}
      </div>
    </AuthLayout>
  );
}
