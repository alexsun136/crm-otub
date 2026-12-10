import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { accountSchema, licenseSchema, organizationSchema } from './organization';
import { licenseFileAction, organizationAccountAction, organizationLicenseAction, saveOrganizationRecord, storeLicenseFile } from './organization.server';

// The organisation card is admin-only: every helper below checks the role, and the table policies repeat the rule for direct requests.
export const saveOrganization = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((input: unknown) => organizationSchema.parse(input)).handler(({ data, context }) => saveOrganizationRecord(context.supabase, context.userId, data));
export const changeOrganizationAccount = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((input: unknown) => z.discriminatedUnion('action', [z.object({ action: z.literal('save'), account: accountSchema }), z.object({ action: z.literal('delete'), id: z.uuid() })]).parse(input)).handler(({ data, context }) => organizationAccountAction(context.supabase, context.userId, data));
export const changeOrganizationLicense = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((input: unknown) => z.discriminatedUnion('action', [z.object({ action: z.literal('save'), license: licenseSchema }), z.object({ action: z.literal('delete'), id: z.uuid() })]).parse(input)).handler(({ data, context }) => organizationLicenseAction(context.supabase, context.userId, data));
const maxFileSize = 20 * 1024 * 1024;
export const uploadLicenseFile = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((input: unknown) => {
  if (!(input instanceof FormData)) throw new Error('Выберите файл');
  const file = input.get('file'); const licenseId = z.uuid().parse(input.get('license_id'));
  if (!(file instanceof File) || file.size === 0) throw new Error('Выберите файл');
  if (file.size > maxFileSize) throw new Error('Файл больше 20 МБ');
  return { licenseId, file };
}).handler(({ data, context }) => storeLicenseFile(context.supabase, context.userId, data.licenseId, data.file));
export const changeLicenseFile = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((input: unknown) => z.object({ action: z.enum(['url', 'delete']), id: z.uuid() }).parse(input)).handler(({ data, context }) => licenseFileAction(context.supabase, context.userId, data.action, data.id));
