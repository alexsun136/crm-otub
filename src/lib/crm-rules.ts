import { z } from 'zod';

export const clientStatuses = ['Новый', 'В работе', 'Активный', 'Неактивный'] as const;
export const dealStages = ['Новая заявка', 'Переговоры', 'Предложение', 'Договор', 'Успешно', 'Отказ'] as const;
export const documentStatuses = ['Черновик', 'Подготовлено', 'Отправлено клиенту', 'Согласовано', 'Отклонено'] as const;
export const taskStatuses = ['Новая', 'В работе', 'Выполнена'] as const;
export const clientSources = ['Сайт', 'Входящий звонок', 'Рекомендация', 'Выставка', 'Другое'] as const;
export const lineSchema = z.object({ name: z.string().trim().min(1).max(250), hours: z.coerce.number().int().min(1).max(10000), quantity: z.coerce.number().int().min(1).max(100000), price: z.coerce.number().min(0).max(100000000) });
export function proposalTotal(items: { quantity: number; price: number }[]) { return Math.round(items.reduce((sum, item) => sum + item.quantity * item.price, 0) * 100) / 100; }
export function isOverdue(task: { due_date: string; status: string }, today: string) { return task.status !== 'Выполнена' && task.due_date < today; }
export function canAccess(owner: string | null, user: string, role: string) { return owner === user || role === 'admin' || role === 'leader'; }
export function duplicateClients<T extends { phone: string; email: string }>(clients: T[], phone: string, email: string) {
  const normalized = phone.replace(/\D/g, '');
  return clients.filter(c => (normalized.length > 0 && c.phone.replace(/\D/g, '') === normalized) || (email.trim().length > 0 && c.email.trim().toLowerCase() === email.trim().toLowerCase()));
}
export const money = (value: number) => new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', maximumFractionDigits: 0 }).format(value);
export const shortDate = (value: string) => new Date(value).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
export const todayDate = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Moscow' });
export const pageHead = (title: string) => ({ meta: [{ title: `${title} · Управление Безопасности` }, { name: 'description', content: `${title} — CRM учебного центра «Управление Безопасности».` }, { property: 'og:title', content: `${title} · Управление Безопасности` }, { property: 'og:description', content: `Рабочее пространство учебного центра: ${title.toLowerCase()}.` }, { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary_large_image' }] });
export const roleNames = { admin: 'Администратор', leader: 'Руководитель', manager: 'Менеджер' } as const;
export const saveFailed = 'Не удалось сохранить данные. Повторите попытку.';
export const loadFailed = 'Не удалось загрузить данные. Проверьте подключение и повторите попытку.';
/** Turns a database or network failure into a message the employee can act on; never leaks technical text. */
export function friendlyError(error: { message?: string; code?: string } | null | undefined, fallback: string = saveFailed) {
  const message = error?.message ?? ''; const code = error?.code;
  if (code === '42501' || /row-level security|permission denied/i.test(message)) return 'Недостаточно прав для этого действия';
  if (code === 'PGRST116') return 'Запись не найдена или у вас нет к ней доступа';
  if (code === '23505') return 'Такая запись уже существует';
  if (code === '23503') return 'Связанная запись недоступна или используется';
  if (/unauthorized|jwt|token/i.test(message)) return 'Сеанс истёк. Войдите в CRM заново.';
  return /[а-яё]/i.test(message) ? message : fallback;
}
