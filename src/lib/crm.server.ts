import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import type { CrmData, DirectoryEntry, DirectoryKind, Overview, Service, ServiceDirection } from './crm-types';
import { directoryBehaviorValues, directoryValueByBehavior, friendlyError, loadFailed, todayDate } from './crm-rules';

const demoDirectorySeed: ReadonlyArray<readonly [DirectoryKind, string, number, string | null]> = [
  ['client_status', 'Новый', 10, null],
  ['client_status', 'В работе', 20, null],
  ['client_status', 'Активный', 30, 'active'],
  ['client_status', 'Неактивный', 40, null],
  ['deal_stage', 'Новая заявка', 10, null],
  ['deal_stage', 'Переговоры', 20, null],
  ['deal_stage', 'Предложение', 30, null],
  ['deal_stage', 'Договор', 40, null],
  ['deal_stage', 'Успешно', 50, 'won'],
  ['deal_stage', 'Отказ', 60, 'lost'],
  ['task_status', 'Новая', 10, null],
  ['task_status', 'В работе', 20, null],
  ['task_status', 'Выполнена', 30, 'completed'],
  ['document_status', 'Черновик', 10, null],
  ['document_status', 'Подготовлено', 20, null],
  ['document_status', 'Отправлено клиенту', 30, null],
  ['document_status', 'Согласовано', 40, null],
  ['document_status', 'Отклонено', 50, null],
  ['client_source', 'Сайт', 10, null],
  ['client_source', 'Входящий звонок', 20, null],
  ['client_source', 'Рекомендация', 30, null],
  ['client_source', 'Выставка', 40, null],
  ['client_source', 'Другое', 50, null],
];
const demoDirectories: DirectoryEntry[] = demoDirectorySeed.map(([kind, value, position, behavior], index) => ({
  id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
  kind,
  value,
  position,
  behavior,
}));

const demoStamp = '2026-01-12T09:00:00.000Z';
const demoDirectionId = (index: number) => `00000000-0000-4000-9000-${String(index).padStart(12, '0')}`;
const demoServiceDirections: ServiceDirection[] = ['Обучение', 'Охрана труда', 'Экология'].map((name, index) => ({ id: demoDirectionId(index + 1), number: index + 1, name, description: '', status: 'active', created_at: demoStamp, updated_at: demoStamp }));
const demoServiceSeed: ReadonlyArray<readonly [number, 'training' | 'other', string, number, number | null, string[]]> = [
  [1, 'training', 'Обучение по охране труда (программа А)', 2500, 16, ['Протокол проверки знания требований ОТ']],
  [1, 'training', 'Пожарная безопасность для руководителей', 3500, 72, ['Удостоверение о повышении квалификации']],
  [2, 'other', 'Оценка профессиональных рисков', 30000, null, []],
  [3, 'other', 'Разработка паспорта отходов', 12000, null, []],
];
const demoServices: Service[] = demoServiceSeed.map(([direction, kind, name, price, hours, issued], index) => ({ id: `00000000-0000-4000-a000-${String(index + 1).padStart(12, '0')}`, number: index + 1, direction_id: demoDirectionId(direction), kind, name, description: '', price, currency: 'Рубль', unit: kind === 'training' ? 'Человек' : 'Услуга', hours, issued_documents: issued, characteristics: [], status: 'active', created_at: demoStamp, updated_at: demoStamp }));

export async function requireAdmin(db: SupabaseClient<Database>, userId: string) { const r = await db.rpc('has_role', { _user_id: userId, _role: 'admin' }); if (r.error || r.data !== true) throw new Error('Это действие доступно только администратору'); }
export async function requireDirectoryValue(db: SupabaseClient<Database>, kind: DirectoryKind, value: string, allowBlank = false) {
  if (allowBlank && !value) return;
  const result = await db.from('directories').select('id').eq('kind', kind).eq('value', value).maybeSingle();
  if (result.error) { console.error('[crm] directory validation failed', result.error.message); throw new Error(friendlyError(result.error)); }
  if (!result.data) throw new Error('Выбранное значение отсутствует в справочнике');
}
export function publicClient() {
  const url = process.env['SUPABASE_URL']; const key = process.env['SUPABASE_PUBLISHABLE_KEY'];
  if (!url || !key) throw new Error('Хранилище недоступно');
  return createClient<Database>(url, key, { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: (input, init) => { const h = new Headers(init?.headers); if (key.startsWith('sb_') && h.get('Authorization') === `Bearer ${key}`) h.delete('Authorization'); h.set('apikey', key); return fetch(input, { ...init, headers: h }); } } });
}
function makeDemoOverview(clients: CrmData['clients'], deals: CrmData['deals'], tasks: CrmData['tasks'], documents: CrmData['documents']): Overview {
  const activeStatus = directoryValueByBehavior(demoDirectories, 'client_status', 'active', 'Активный');
  const closedStages = directoryBehaviorValues(demoDirectories, 'deal_stage', ['won', 'lost']);
  const completedStatus = directoryValueByBehavior(demoDirectories, 'task_status', 'completed', 'Выполнена');
  const openDeals = deals.filter(deal => !closedStages.includes(deal.stage));
  const openTasks = tasks.filter(task => task.status !== completedStatus);
  const today = todayDate();
  return {
    active_clients: clients.filter(client => client.status === activeStatus).length,
    open_deals: openDeals.length,
    open_amount: openDeals.reduce((sum, deal) => sum + deal.amount, 0),
    today_tasks: openTasks.filter(task => task.due_date === today).length,
    overdue_tasks: openTasks.filter(task => task.due_date < today).length,
    clients_count: clients.length,
    documents_count: documents.length,
  };
}

export async function readCrm(db: SupabaseClient<Database>, userId: string | null): Promise<CrmData> {
  const directoriesRequest = userId ? db.from('directories').select('*').order('position').limit(500) : null;
  const overviewRequest = userId ? db.rpc('crm_overview') : null;
  const catalogRequest = userId ? Promise.all([db.from('service_directions').select('*').order('name').limit(500), db.from('services').select('*').order('name').limit(2000)]) : null;
  const [clients, deals, tasks, documents, employees, contacts, interactions] = await Promise.all([
    db.from('clients').select('*').order('updated_at', { ascending: false }).limit(500),
    db.from('deals').select('*').order('updated_at', { ascending: false }).limit(500),
    db.from('tasks').select('*').order('due_date').limit(500),
    db.from('documents').select('*').order('updated_at', { ascending: false }).limit(500),
    db.from('employees').select('*').order('name').limit(200),
    db.from('contacts').select('*').order('created_at', { ascending: false }).limit(500),
    db.from('interactions').select('*').order('created_at', { ascending: false }).limit(500),
  ]);
  const directories = directoriesRequest ? await directoriesRequest : { data: demoDirectories, error: null };
  const overview = overviewRequest ? await overviewRequest : { data: makeDemoOverview(clients.data ?? [], deals.data ?? [], tasks.data ?? [], documents.data ?? []), error: null };
  const [serviceDirections, services] = catalogRequest ? await catalogRequest : [{ data: demoServiceDirections, error: null }, { data: demoServices, error: null }];
  for (const result of [clients, deals, tasks, documents, employees, contacts, interactions, directories, overview, serviceDirections, services]) if (result.error) { console.error('[crm] load failed', result.error.message); throw new Error(friendlyError(result.error, loadFailed)); }
  let profile = null; let roles: CrmData['roles'] = [];
  if (userId) { const [p, r] = await Promise.all([db.from('profiles').select('*').eq('id', userId).single(), db.from('user_roles').select('user_id,role').limit(200)]); if (p.error) { console.error('[crm] profile load failed', p.error.message); throw new Error(friendlyError(p.error, loadFailed)); } profile = p.data; roles = r.data ?? []; }
  return { clients: clients.data ?? [], deals: deals.data ?? [], tasks: tasks.data ?? [], documents: documents.data ?? [], employees: employees.data ?? [], contacts: contacts.data ?? [], interactions: interactions.data ?? [], directories: directories.data ?? [], serviceDirections: serviceDirections.data ?? [], services: services.data ?? [], overview: overview.data as Overview, profile, roles, userId };
}
