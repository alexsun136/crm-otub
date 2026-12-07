import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import type { CrmData, DirectoryKind, Overview } from './crm-types';
import { friendlyError, loadFailed } from './crm-rules';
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
export async function readCrm(db: SupabaseClient<Database>, userId: string | null): Promise<CrmData> {
  const [clients, deals, tasks, documents, employees, contacts, interactions, directories, overview] = await Promise.all([
    db.from('clients').select('*').order('updated_at', { ascending: false }).limit(500),
    db.from('deals').select('*').order('updated_at', { ascending: false }).limit(500),
    db.from('tasks').select('*').order('due_date').limit(500),
    db.from('documents').select('*').order('updated_at', { ascending: false }).limit(500),
    db.from('employees').select('*').order('name').limit(200),
    db.from('contacts').select('*').order('created_at', { ascending: false }).limit(500),
    db.from('interactions').select('*').order('created_at', { ascending: false }).limit(500),
    db.from('directories').select('*').order('position').limit(500),
    db.rpc('crm_overview'),
  ]);
  for (const result of [clients, deals, tasks, documents, employees, contacts, interactions, directories, overview]) if (result.error) { console.error('[crm] load failed', result.error.message); throw new Error(friendlyError(result.error, loadFailed)); }
  let profile = null; let roles: CrmData['roles'] = [];
  if (userId) { const [p, r] = await Promise.all([db.from('profiles').select('*').eq('id', userId).single(), db.from('user_roles').select('user_id,role').limit(200)]); if (p.error) { console.error('[crm] profile load failed', p.error.message); throw new Error(friendlyError(p.error, loadFailed)); } profile = p.data; roles = r.data ?? []; }
  return { clients: clients.data ?? [], deals: deals.data ?? [], tasks: tasks.data ?? [], documents: documents.data ?? [], employees: employees.data ?? [], contacts: contacts.data ?? [], interactions: interactions.data ?? [], directories: directories.data ?? [], overview: overview.data as Overview, profile, roles, userId };
}
