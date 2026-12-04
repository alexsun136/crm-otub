import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { publicClient, readCrm } from './crm.server';
import { clientStatuses, dealStages, documentStatuses, lineSchema } from './crm-rules';
const text = z.string().trim().max(3000).default('');
const email = z.union([z.email(), z.literal('')]).default('');
const id = z.uuid().optional();
const assigned = { id, employee_id: z.uuid() };
const clientInput = z.object({ entity: z.literal('client'), ...assigned, name: z.string().trim().min(1,'Укажите наименование').max(250), short_name: text, type: z.enum(['Компания','Частное лицо']), phone: z.string().max(40).default(''), email, contact_name: text, status: z.enum(clientStatuses), address: text, inn: z.string().max(12).default(''), kpp: z.string().max(9).default(''), ogrn: z.string().max(15).default(''), account: z.string().max(20).default(''), bank: text, bik: z.string().max(9).default(''), correspondent_account: z.string().max(20).default(''), source: text, comment: text });
const dealInput = z.object({ entity: z.literal('deal'), ...assigned, client_id: z.uuid(), title: z.string().trim().min(1).max(250), amount: z.coerce.number().min(0).max(1e12), stage: z.enum(dealStages), close_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), comment: text });
const taskInput = z.object({ entity: z.literal('task'), ...assigned, client_id: z.uuid().nullable(), deal_id: z.uuid().nullable(), title: z.string().trim().min(1).max(250), due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), due_time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), status: z.enum(['Новая','В работе','Выполнена']), priority: z.enum(['Обычный','Высокий','Низкий']), comment: text });
const documentInput = z.object({ entity: z.literal('document'), ...assigned, client_id: z.uuid(), deal_id: z.uuid().nullable(), kind: z.enum(['Предложение','Договор']), domain: z.enum(['training','safety']), number: z.string().trim().min(1).max(80), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), status: z.enum(documentStatuses), payment_terms: text, comment: text, items: z.array(lineSchema).min(1).max(100) });
const contactInput = z.object({ entity: z.literal('contact'), id, client_id: z.uuid(), name: z.string().trim().min(1).max(120), phone: z.string().max(40), email, position: text });
const interactionInput = z.object({ entity: z.literal('interaction'), id, client_id: z.uuid(), text: z.string().trim().min(1).max(3000), kind: z.enum(['Звонок','Письмо','Встреча','Заметка']) });
export const saveSchema = z.discriminatedUnion('entity', [clientInput, dealInput, taskInput, documentInput, contactInput, interactionInput]);
export type SaveInput = z.input<typeof saveSchema>;
export const getDemoCrm = createServerFn({ method: 'GET' }).handler(() => readCrm(publicClient(), null));
export const getPrivateCrm = createServerFn({ method: 'GET' }).middleware([requireSupabaseAuth]).handler(({ context }) => readCrm(context.supabase, context.userId));
export const saveRecord = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((input: unknown) => saveSchema.parse(input)).handler(async ({ data, context }) => {
  const db = context.supabase; const supervisorResult = await db.rpc('is_supervisor'); if (supervisorResult.error) throw new Error(supervisorResult.error.message); const supervisor = supervisorResult.data === true;
  let owner = context.userId;
  if ('employee_id' in data) { const employee = await db.from('employees').select('user_id').eq('id', data.employee_id).single(); if (employee.error) throw new Error('Ответственный сотрудник недоступен'); if (employee.data.user_id && employee.data.user_id !== context.userId && !supervisor) throw new Error('Можно назначить только себя'); owner = employee.data.user_id ?? context.userId; }
  if ('client_id' in data && data.client_id) { const client = await db.from('clients').select('id,demo,owner_id').eq('id', data.client_id).single(); if (client.error) throw new Error('Клиент недоступен'); if ((data.entity === 'contact' || data.entity === 'interaction') && client.data.demo) throw new Error('Демонстрационные карточки доступны только для просмотра'); if (data.entity === 'contact' || data.entity === 'interaction') owner = client.data.owner_id ?? context.userId; }
  if ('deal_id' in data && data.deal_id) { const deal = await db.from('deals').select('client_id').eq('id', data.deal_id).single(); if (deal.error || deal.data.client_id !== data.client_id) throw new Error('Сделка не относится к выбранному клиенту'); }
  const { entity, id: recordId, ...values } = data;
  const common = { owner_id: owner, demo: false, updated_at: new Date().toISOString() };
  let result;
  switch (entity) {
    case 'client': { const v = clientInput.parse(data); const { entity: _e, id: _i, ...fields } = v; result = recordId ? await db.from('clients').update({ ...fields, ...common }).eq('id', recordId).select('id').single() : await db.from('clients').insert({ ...fields, ...common }).select('id').single(); break; }
    case 'deal': { const v = dealInput.parse(data); const { entity: _e, id: _i, ...fields } = v; result = recordId ? await db.from('deals').update({ ...fields, ...common }).eq('id', recordId).select('id').single() : await db.from('deals').insert({ ...fields, ...common }).select('id').single(); break; }
    case 'task': { const v = taskInput.parse(data); const { entity: _e, id: _i, ...fields } = v; result = recordId ? await db.from('tasks').update({ ...fields, ...common }).eq('id', recordId).select('id').single() : await db.from('tasks').insert({ ...fields, ...common }).select('id').single(); break; }
    case 'document': { const v = documentInput.parse(data); const { entity: _e, id: _i, ...fields } = v; result = recordId ? await db.from('documents').update({ ...fields, ...common }).eq('id', recordId).select('id').single() : await db.from('documents').insert({ ...fields, ...common }).select('id').single(); break; }
    case 'contact': { const v = contactInput.parse(data); const { entity: _e, id: _i, ...fields } = v; result = await db.from('contacts').insert({ ...fields, owner_id: owner }).select('id').single(); break; }
    case 'interaction': { const v = interactionInput.parse(data); const { entity: _e, id: _i, ...fields } = v; result = await db.from('interactions').insert({ ...fields, owner_id: owner }).select('id').single(); if (!result.error) await db.from('clients').update({ last_contact: new Date().toISOString().slice(0,10) }).eq('id', fields.client_id); break; }
  }
  void values;
  if (result.error) throw new Error(result.error.message); return result.data;
});
export const changeState = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((input: unknown) => z.discriminatedUnion('entity', [z.object({ entity: z.literal('deal'), id: z.uuid(), state: z.enum(dealStages) }), z.object({ entity: z.literal('task'), id: z.uuid(), state: z.enum(['Новая','В работе','Выполнена']) }), z.object({ entity: z.literal('document'), id: z.uuid(), state: z.enum(documentStatuses) })]).parse(input)).handler(async ({ data, context }) => {
  const db = context.supabase; const stamp = { updated_at: new Date().toISOString() };
  const result = data.entity === 'deal' ? await db.from('deals').update({ stage: data.state, ...stamp }).eq('id', data.id).select('id').single() : data.entity === 'task' ? await db.from('tasks').update({ status: data.state, ...stamp }).eq('id', data.id).select('id').single() : await db.from('documents').update({ status: data.state, ...stamp }).eq('id', data.id).select('id').single();
  if (result.error) throw new Error('Изменение не сохранено: ' + result.error.message); return result.data;
});
export const saveProfile = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((input: unknown) => z.object({ display_name: z.string().trim().min(1).max(120), phone: z.string().max(40) }).parse(input)).handler(async ({ data, context }) => { const result = await context.supabase.from('profiles').update(data).eq('id', context.userId); if (result.error) throw new Error(result.error.message); const e = await context.supabase.from('employees').update({ name: data.display_name, phone: data.phone }).eq('user_id', context.userId); if(e.error) throw new Error(e.error.message); return { success: true }; });
export const changeRole = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((input: unknown) => z.object({ user_id: z.uuid(), role: z.enum(['admin','leader','manager']) }).parse(input)).handler(async ({ data, context }) => { const allowed = await context.supabase.rpc('has_role', { _user_id: context.userId, _role: 'admin' }); if (!allowed.data) throw new Error('Только администратор может менять роли'); if(data.user_id === context.userId) throw new Error('Нельзя изменить собственную роль'); const r = await context.supabase.from('user_roles').update({ role: data.role }).eq('user_id', data.user_id).select('id').single(); if(r.error) throw new Error(r.error.message); return { success: true }; });
