import type { SupabaseClient } from '@supabase/supabase-js';
import type { z } from 'zod';
import type { Database } from '@/integrations/supabase/types';
import { friendlyError } from './crm-rules';
import { requireAdmin } from './crm.server';
import type { OrganizationSource, accountSchema, licenseSchema, organizationSchema } from './organization';

type Db = SupabaseClient<Database>;
function fail(error: { message?: string; code?: string }, scope: string): never { console.error(`[crm] ${scope} failed`, error.message); throw new Error(friendlyError(error)); }
// Licence copies share the private documents bucket, which has no storage policies: only this server code reaches it.
const bucket = 'crm-documents';

/** Values for documents. Uses the service role, so call it only after the caller's access to the document is confirmed. */
export async function readOrganizationSource(): Promise<OrganizationSource> {
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const [organization, accounts, licenses] = await Promise.all([
    supabaseAdmin.from('organization').select('full_name,short_name,inn,kpp,ogrn,legal_address,actual_address,postal_address,phone,email,website,director_position,director_name,director_position_genitive,director_genitive,acts_on_basis').maybeSingle(),
    supabaseAdmin.from('organization_accounts').select('bank,bik,account,correspondent_account,is_primary,status').order('created_at').limit(100),
    supabaseAdmin.from('organization_licenses').select('number,issued_on,authority,status,is_default').order('created_at').limit(200),
  ]);
  for (const result of [organization, accounts, licenses]) if (result.error) fail(result.error, 'organization read');
  return { organization: organization.data, accounts: accounts.data ?? [], licenses: licenses.data ?? [] };
}
export async function saveOrganizationRecord(db: Db, userId: string, data: z.output<typeof organizationSchema>) {
  await requireAdmin(db, userId);
  const result = await db.from('organization').update({ ...data, updated_at: new Date().toISOString() }).eq('id', true).select('id').single();
  if (result.error) fail(result.error, 'organization save');
  return { success: true };
}
export type AccountAction = { action: 'save'; account: z.output<typeof accountSchema> } | { action: 'delete'; id: string };
export async function organizationAccountAction(db: Db, userId: string, input: AccountAction) {
  await requireAdmin(db, userId);
  if (input.action === 'delete') { const removed = await db.from('organization_accounts').delete().eq('id', input.id).select('id').single(); if (removed.error) fail(removed.error, 'account delete'); return { id: removed.data.id }; }
  const { id, ...fields } = input.account;
  // An archived account is not offered to documents, so it cannot stay the main one.
  const row = { ...fields, is_primary: fields.status === 'active' && fields.is_primary };
  const result = id ? await db.from('organization_accounts').update(row).eq('id', id).select('id').single() : await db.from('organization_accounts').insert(row).select('id').single();
  if (result.error) fail(result.error, 'account save');
  return { id: result.data.id };
}
export type LicenseAction = { action: 'save'; license: z.output<typeof licenseSchema> } | { action: 'delete'; id: string };
export async function organizationLicenseAction(db: Db, userId: string, input: LicenseAction) {
  await requireAdmin(db, userId);
  if (input.action === 'delete') {
    const files = await db.from('organization_license_files').select('path').eq('license_id', input.id);
    if (files.error) fail(files.error, 'license files read');
    const removed = await db.from('organization_licenses').delete().eq('id', input.id).select('id').single();
    if (removed.error) fail(removed.error, 'license delete');
    if (files.data.length) { const { supabaseAdmin } = await import('@/integrations/supabase/client.server'); await supabaseAdmin.storage.from(bucket).remove(files.data.map(file => file.path)); }
    return { id: removed.data.id };
  }
  const { id, ...fields } = input.license;
  const result = id ? await db.from('organization_licenses').update(fields).eq('id', id).select('id').single() : await db.from('organization_licenses').insert(fields).select('id').single();
  if (result.error) fail(result.error, 'license save');
  return { id: result.data.id };
}
export async function storeLicenseFile(db: Db, userId: string, licenseId: string, file: File) {
  await requireAdmin(db, userId);
  const license = await db.from('organization_licenses').select('id').eq('id', licenseId).single();
  if (license.error) throw new Error('Лицензия не найдена');
  const author = await db.from('profiles').select('display_name').eq('id', userId).maybeSingle();
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const path = `licenses/${licenseId}/${crypto.randomUUID()}`;
  const uploaded = await supabaseAdmin.storage.from(bucket).upload(path, file, { contentType: file.type || 'application/octet-stream' });
  if (uploaded.error) { console.error('[crm] license file upload failed', uploaded.error.message); throw new Error('Не удалось загрузить файл. Повторите попытку.'); }
  const saved = await db.from('organization_license_files').insert({ license_id: licenseId, name: file.name.trim().slice(0, 250) || 'Файл', path, size: file.size, mime: file.type, uploaded_by: userId, uploaded_by_name: author.data?.display_name ?? '' }).select('id').single();
  if (saved.error) { await supabaseAdmin.storage.from(bucket).remove([path]); fail(saved.error, 'license file save'); }
  return saved.data;
}
export async function licenseFileAction(db: Db, userId: string, action: 'url' | 'delete', id: string) {
  await requireAdmin(db, userId);
  const file = await db.from('organization_license_files').select('id,name,path').eq('id', id).single();
  if (file.error) throw new Error('Файл не найден');
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  if (action === 'url') {
    const signed = await supabaseAdmin.storage.from(bucket).createSignedUrl(file.data.path, 60);
    if (signed.error) { console.error('[crm] license file link failed', signed.error.message); throw new Error('Не удалось открыть файл. Повторите попытку.'); }
    return { url: signed.data.signedUrl, name: file.data.name };
  }
  const removed = await db.from('organization_license_files').delete().eq('id', id).select('id').single();
  if (removed.error) fail(removed.error, 'license file delete');
  await supabaseAdmin.storage.from(bucket).remove([file.data.path]);
  return { url: null, name: '' };
}
