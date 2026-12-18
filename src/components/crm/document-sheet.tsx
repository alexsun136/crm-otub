import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { LoaderCircle, PanelRightClose, PanelRightOpen, Pencil, Save, X, ZoomIn, ZoomOut } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { documentPreview } from '@/lib/crm.functions';
import { fillDocx } from '@/lib/docx-template';
import { friendlyError } from '@/lib/crm-rules';
import { saveContractClauses } from '@/lib/contract.functions';
import { templateClauses, validateClauseEdits, type ClauseEdits } from '@/lib/contract-text';
import { useCrm } from './store';

// The last template file stays in memory, so reopening a preview does not download it again.
const templateFiles = new Map<string, Uint8Array>();
const pageWidth = 794; const pageHeight = 1123; // A4 in CSS pixels
/** 'width' fills the viewing area, 'page' shows a whole sheet, a number is a fixed scale (1 = real size). */
export type SheetZoom = 'width' | 'page' | number;
export const zoomRange = { min: 0.3, max: 2 };
// A page wider than the viewing area (a landscape appendix) starts at the left edge, so scrolling reaches all of it.
const sheetStyle = '.docx-wrapper{background:transparent!important;padding:0!important;align-items:safe center!important}.docx-wrapper>section.docx{box-shadow:0 0 0 1px #d5dae0!important;margin-bottom:14px!important}.docx-wrapper>section.docx:last-child{margin-bottom:0!important}';

/** Shows a document the way its Word template looks, filled with the current data of the card. Nothing is saved. */
export function DocumentSheet({ documentId, templateId, stamp, fallback, facsimile = false, zoom, onScale, className = '', textEditor }: { documentId: string; templateId: string; stamp: string; fallback: ReactNode; facsimile?: boolean; zoom?: SheetZoom; onScale?: (scale: number) => void; className?: string; textEditor?: { onState: (editing: boolean, dirty: boolean) => void } | undefined }) {
  const previewFn = useServerFn(documentPreview); const host = useRef<HTMLDivElement>(null); const area = useRef<HTMLDivElement>(null); const sheet = useRef<HTMLDivElement | null>(null); const report = useRef(onScale);
  const saveFn = useServerFn(saveContractClauses); const { refresh } = useCrm();
  const [editing, setEditing] = useState(false); const [dirty, setDirty] = useState(false); const [reset, setReset] = useState(false); const draft = useRef<ClauseEdits>({});
  const editorReport = useRef(textEditor?.onState); useEffect(() => { editorReport.current = textEditor?.onState; });
  useEffect(() => { editorReport.current?.(editing, dirty); }, [editing, dirty]);
  useEffect(() => { if (!dirty) return; const guard = (event: BeforeUnloadEvent) => { event.preventDefault(); }; window.addEventListener('beforeunload', guard); return () => window.removeEventListener('beforeunload', guard); }, [dirty]);
  useEffect(() => { report.current = onScale; }); const [drawn, setDrawn] = useState(false); const [broken, setBroken] = useState(false);
  const query = useQuery({
    queryKey: ['document-preview', documentId, templateId, stamp, facsimile], staleTime: 0, gcTime: 0, retry: false, refetchOnWindowFocus: false, enabled: !editing, placeholderData: previous => previous,
    queryFn: async () => {
      const result = await previewFn({ data: { id: documentId, facsimile } }); const key = `${templateId}:${result.templateVersion}`;
      let file = templateFiles.get(key);
      if (!file) {
        const response = await fetch(result.url); if (!response.ok) throw new Error('Не удалось загрузить шаблон. Повторите попытку.');
        file = new Uint8Array(await response.arrayBuffer()); templateFiles.clear(); templateFiles.set(key, file);
      }
      const images = await Promise.all(result.images.map(async image => { const response = await fetch(image.url); if (!response.ok) throw new Error('Не удалось загрузить изображение подписи или печати. Повторите попытку.'); return { key: image.key, data: new Uint8Array(await response.arrayBuffer()), widthMm: image.widthMm, rise: image.rise }; }));
      if (result.contract && !result.clauses.stale) validateClauseEdits(file, result.clauses.edits);
      return { file: fillDocx(file, result.values, result.rows, images, result.contract ? { edits: result.clauses.stale ? {} : result.clauses.edits, annotate: true } : undefined), original: file, result, clauses: result.contract ? templateClauses(file) : [] };
    },
  });
  const file = query.data?.file;
  const save = useMutation({ mutationFn: () => {
    const current = query.data; if (!current) throw new Error('Дождитесь загрузки договора');
    if (current.result.clauses.stale && !reset) throw new Error('Шаблон изменился. Сначала сбросьте старые правки.');
    return saveFn({ data: { documentId, templateId, templateVersion: current.result.templateVersion, revision: current.result.textRevision, stamp: current.result.documentStamp, edits: draft.current } });
  }, onSuccess: () => { setEditing(false); setDirty(false); setReset(false); refresh(); void query.refetch(); toast.success('Текст сохранён. Сформируйте новую версию Word, чтобы скачать договор с правками.'); }, onError: error => toast.error(friendlyError(error)) });
  useEffect(() => {
    const node = host.current; if (!node || !file || import.meta.env.SSR) return;
    let cancelled = false; const box = document.createElement('div'); const style = document.createElement('style'); style.textContent = sheetStyle + 'p[data-crm-clause][contenteditable="true"]{outline:1px dashed #F0831F;outline-offset:3px;cursor:text}p[data-crm-clause][contenteditable="true"]:focus{outline:2px solid #F0831F;background:#fff8ee}';
    // A shadow root keeps the CRM styles out of the document and the document's styles out of the CRM.
    const root = node.shadowRoot ?? node.attachShadow({ mode: 'open' });
    void (async () => {
      const { renderAsync } = await import('@/vendor/docx-preview');
      // Page numbers are left out: the browser breaks pages differently from Word, so they would be wrong.
      await renderAsync(file, box, null, { useBase64URL: true, renderFooters: false });
      if (cancelled) return; box.append(style); root.replaceChildren(box); sheet.current = box; setDrawn(true);
    })().catch((error: unknown) => { console.error('[crm] document preview failed', error); if (!cancelled) setBroken(true); });
    return () => { cancelled = true; };
  }, [file]);
  useEffect(() => {
    const box = sheet.current; const current = query.data; if (!box || !drawn || !current) return;
    const nodes = box.querySelectorAll<HTMLElement>('p[data-crm-clause]');
    for (const node of nodes) {
      node.contentEditable = editing && !save.isPending && (!current.result.clauses.stale || reset) ? 'plaintext-only' : 'false';
      // Attribute true is used by the visual outline; plaintext-only is enforced by the input handlers below.
      if (node.isContentEditable) node.contentEditable = 'true';
      if (editing) { node.setAttribute('role', 'textbox'); node.setAttribute('aria-label', `Текст пункта ${node.dataset['crmClause']}`); node.tabIndex = 0; } else { node.removeAttribute('role'); node.removeAttribute('aria-label'); node.removeAttribute('tabindex'); }
    }
    const input = (event: Event) => {
      const target = event.target; if (!(target instanceof HTMLElement) || !target.matches('p[data-crm-clause]') || !editing) return;
      const id = target.dataset['crmClause']; if (!id) return;
      const text = target.innerText.replace(/[\r\n]+/g, ' '); const original = current.clauses.find(clause => clause.id === id)?.text;
      if (text === original) delete draft.current[id]; else draft.current[id] = text;
      setDirty(reset || JSON.stringify(draft.current) !== JSON.stringify(current.result.clauses.edits));
    };
    const beforeInput = (event: Event) => { const e = event as InputEvent; if (e.inputType === 'insertParagraph' || e.inputType === 'insertLineBreak' || e.inputType.startsWith('format')) event.preventDefault(); };
    const paste = (event: Event) => { const e = event as ClipboardEvent; event.preventDefault(); const text = e.clipboardData?.getData('text/plain').replace(/[\r\n\t]+/g, ' ') ?? ''; document.execCommand('insertText', false, text); };
    const drop = (event: Event) => event.preventDefault();
    box.addEventListener('input', input); box.addEventListener('beforeinput', beforeInput); box.addEventListener('paste', paste); box.addEventListener('drop', drop);
    return () => { box.removeEventListener('input', input); box.removeEventListener('beforeinput', beforeInput); box.removeEventListener('paste', paste); box.removeEventListener('drop', drop); };
  }, [drawn, editing, save.isPending, reset, query.data]);
  useEffect(() => {
    const frame = area.current; const box = sheet.current; if (!drawn || !frame || !box) return;
    const fit = () => {
      const style = getComputedStyle(frame); const width = frame.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight); const height = frame.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
      // Fitting follows the first page; its size comes from the template, A4 when it cannot be read.
      const first = box.querySelector('section.docx'); const page = first ? getComputedStyle(first) : null;
      const byWidth = width / (parseFloat(page?.width ?? '') || pageWidth); const byHeight = height / (parseFloat(page?.minHeight ?? '') || pageHeight);
      // Without a chosen zoom the sheet only shrinks to fit, as in the simple preview dialogs.
      const wanted = zoom === undefined ? Math.min(1, byWidth) : zoom === 'width' ? byWidth : zoom === 'page' ? Math.min(byWidth, byHeight) : zoom;
      const scale = Math.max(0.2, Math.min(zoomRange.max, wanted)); box.style.zoom = String(scale); report.current?.(scale);
    };
    const observer = new ResizeObserver(fit); observer.observe(frame); fit();
    return () => observer.disconnect();
  }, [drawn, zoom]);
  if (query.isError || broken) return <><div className="missing-list" role="alert">{query.isError ? friendlyError(query.error) : 'Не удалось показать документ в оформлении шаблона.'} Ниже — данные документа в простом виде.</div>{fallback}</>;
  const begin = () => { draft.current = { ...(query.data?.result.clauses.edits ?? {}) }; setEditing(true); setDirty(false); setReset(false); };
  const cancel = () => { if (dirty && !window.confirm('Отменить несохранённые правки текста?')) return; setEditing(false); setDirty(false); setReset(false); void query.refetch(); };
  const restore = () => { if (!window.confirm('Вернуть все пункты к тексту текущего шаблона? Изменение сохранится только после «Сохранить текст».')) return; draft.current = {}; for (const node of sheet.current?.querySelectorAll<HTMLElement>('p[data-crm-clause]') ?? []) { const clause = query.data?.clauses.find(item => item.id === node.dataset['crmClause']); if (clause) node.textContent = clause.text; } setReset(true); setDirty(true); };
  return <>{textEditor && drawn && <div className="contract-text-bar" aria-label="Редактирование текста договора">
    {!editing ? <Button variant="outline" size="sm" onClick={begin} disabled={!query.data?.clauses.length}><Pencil />Редактировать текст</Button> : <><Button size="sm" disabled={!dirty || save.isPending} onClick={() => save.mutate()}>{save.isPending ? <LoaderCircle className="animate-spin" /> : <Save />}Сохранить текст</Button><Button variant="outline" size="sm" disabled={save.isPending} onClick={cancel}><X />Отменить</Button><Button variant="ghost" size="sm" disabled={save.isPending} onClick={restore}>Сбросить правки</Button></>}
    <span role="status">{editing ? dirty ? 'Есть несохранённые правки' : 'Нажмите на выделенный пункт и измените текст' : 'Правки текста попадут в новую версию Word'}</span>
    {editing && <p>Доступны пронумерованные пункты без подставляемых данных и ссылок. Реквизиты и таблицы меняются через «Изменить». Внутри пункта — только текст, без добавления абзацев.</p>}
    {query.data?.result.clauses.stale && <p role="alert">Шаблон изменился. Старые правки не применены. Для работы с новым шаблоном нажмите «Редактировать текст» → «Сбросить правки» и сохраните текст.</p>}
  </div>}<div ref={area} className={`document-sheet ${className}`.trim()}>{!drawn && <div className="sheet-loading"><LoaderCircle className="animate-spin"/>Готовим просмотр по шаблону…</div>}<div ref={host} data-testid="document-sheet" className={drawn ? 'sheet-host' : 'sheet-host sheet-hidden'}/></div></>;
}

/** Zoom buttons and the side panel switch above a document; the window keeps the zoom, the shown scale and the panel state. */
export function SheetToolbar({ ready, zoom, setZoom, scale, panel, setPanel, note }: { ready: boolean; zoom: SheetZoom; setZoom: (zoom: SheetZoom) => void; scale: number; panel: boolean; setPanel: (open: boolean) => void; note: string }) {
  // Steps land on the next round ten percent from what is on the screen now (87% → 90% or 80%).
  const step = (direction: 1 | -1) => setZoom(Math.max(zoomRange.min, Math.min(zoomRange.max, (direction > 0 ? Math.floor(scale * 10 + 0.001) + 1 : Math.ceil(scale * 10 - 0.001) - 1) / 10)));
  return <div className="viewer-bar" role="toolbar" aria-label="Масштаб документа">
    {ready && <>
      <Button variant="ghost" size="icon" aria-label="Уменьшить" title="Уменьшить" disabled={scale <= zoomRange.min + 0.001} onClick={() => step(-1)}><ZoomOut /></Button>
      <output aria-label="Текущий масштаб">{Math.round(scale * 100)}%</output>
      <Button variant="ghost" size="icon" aria-label="Увеличить" title="Увеличить" disabled={scale >= zoomRange.max - 0.001} onClick={() => step(1)}><ZoomIn /></Button>
      <Button variant="ghost" size="sm" aria-pressed={zoom === 'width'} onClick={() => setZoom('width')}>По ширине</Button>
      <Button variant="ghost" size="sm" aria-pressed={zoom === 'page'} onClick={() => setZoom('page')}>Целая страница</Button>
    </>}
    <span className="viewer-mode">{note}</span>
    <Button variant="ghost" size="sm" aria-expanded={panel} onClick={() => setPanel(!panel)}>{panel ? <PanelRightClose /> : <PanelRightOpen />}{panel ? 'Скрыть сведения' : 'Показать сведения'}</Button>
  </div>;
}
