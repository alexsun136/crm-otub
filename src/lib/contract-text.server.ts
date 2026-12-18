import { documentBucket, fail, type Db } from './crm.server';
import { validateClauseEdits, type ClauseEdits } from './contract-text';

export async function saveContractText(db: Db, input: { documentId: string; templateId: string; templateVersion: number; revision: number; stamp: string; edits: ClauseEdits }) {
  const active = await db.rpc('crm_is_active');
  if (active.error || !active.data) throw new Error('Учётная запись заблокирована. Войдите под действующей учётной записью.');
  const doc = await db.from('documents').select('*').eq('id', input.documentId).single();
  if (doc.error || doc.data.kind !== 'Договор' || doc.data.demo) throw new Error('Договор недоступен для редактирования');
  if (doc.data.template_id !== input.templateId || doc.data.text_revision !== input.revision || doc.data.updated_at !== input.stamp) throw new Error('Договор изменился в другом окне. Закройте просмотр и откройте его снова, чтобы не потерять чужие правки.');
  const template = await db.from('document_templates').select('*').eq('id', input.templateId).single();
  if (template.error || !template.data.file_path || template.data.version !== input.templateVersion) throw new Error('Шаблон изменился. Закройте просмотр и откройте договор снова.');
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const file = await supabaseAdmin.storage.from(documentBucket).download(template.data.file_path);
  if (file.error) { console.error('[crm] clause template download failed', file.error.message); throw new Error('Не удалось прочитать шаблон. Повторите попытку.'); }
  validateClauseEdits(new Uint8Array(await file.data.arrayBuffer()), input.edits);
  const saved = await db.from('documents').update({ contract_text: { templateId: input.templateId, templateVersion: input.templateVersion, edits: input.edits }, updated_at: new Date().toISOString() }).eq('id', input.documentId).eq('template_id', input.templateId).eq('text_revision', input.revision).eq('updated_at', input.stamp).select('id,text_revision').maybeSingle();
  if (saved.error) fail(saved.error, 'contract text save');
  if (!saved.data) throw new Error('Договор изменился в другом окне. Откройте его заново и повторите правки.');
  return saved.data;
}