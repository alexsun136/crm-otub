import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { LoaderCircle } from 'lucide-react';
import { documentPreview } from '@/lib/crm.functions';
import { fillDocx } from '@/lib/docx-template';
import { friendlyError } from '@/lib/crm-rules';

// The last template file stays in memory, so reopening a preview does not download it again.
const templateFiles = new Map<string, Uint8Array>();
const pageWidth = 794; const pageHeight = 1123; // A4 in CSS pixels
/** 'width' fills the viewing area, 'page' shows a whole sheet, a number is a fixed scale (1 = real size). */
export type SheetZoom = 'width' | 'page' | number;
export const zoomRange = { min: 0.3, max: 2 };
// A page wider than the viewing area (a landscape appendix) starts at the left edge, so scrolling reaches all of it.
const sheetStyle = '.docx-wrapper{background:transparent!important;padding:0!important;align-items:safe center!important}.docx-wrapper>section.docx{box-shadow:0 0 0 1px #d5dae0!important;margin-bottom:14px!important}.docx-wrapper>section.docx:last-child{margin-bottom:0!important}';

/** Shows a document the way its Word template looks, filled with the current data of the card. Nothing is saved. */
export function DocumentSheet({ documentId, templateId, stamp, fallback, facsimile = false, zoom, onScale, className = '' }: { documentId: string; templateId: string; stamp: string; fallback: ReactNode; facsimile?: boolean; zoom?: SheetZoom; onScale?: (scale: number) => void; className?: string }) {
  const previewFn = useServerFn(documentPreview); const host = useRef<HTMLDivElement>(null); const area = useRef<HTMLDivElement>(null); const sheet = useRef<HTMLDivElement | null>(null); const report = useRef(onScale);
  useEffect(() => { report.current = onScale; }); const [drawn, setDrawn] = useState(false); const [broken, setBroken] = useState(false);
  const query = useQuery({
    queryKey: ['document-preview', documentId, templateId, stamp, facsimile], staleTime: 0, gcTime: 0, retry: false,
    queryFn: async () => {
      const result = await previewFn({ data: { id: documentId, facsimile } }); const key = `${templateId}:${result.templateVersion}`;
      let file = templateFiles.get(key);
      if (!file) {
        const response = await fetch(result.url); if (!response.ok) throw new Error('Не удалось загрузить шаблон. Повторите попытку.');
        file = new Uint8Array(await response.arrayBuffer()); templateFiles.clear(); templateFiles.set(key, file);
      }
      const images = await Promise.all(result.images.map(async image => { const response = await fetch(image.url); if (!response.ok) throw new Error('Не удалось загрузить изображение подписи или печати. Повторите попытку.'); return { key: image.key, data: new Uint8Array(await response.arrayBuffer()), widthMm: image.widthMm, rise: image.rise }; }));
      return fillDocx(file, result.values, result.rows, images);
    },
  });
  const file = query.data;
  useEffect(() => {
    const node = host.current; if (!node || !file || import.meta.env.SSR) return;
    let cancelled = false; const box = document.createElement('div'); const style = document.createElement('style'); style.textContent = sheetStyle;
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
  return <div ref={area} className={`document-sheet ${className}`.trim()}>{!drawn && <div className="sheet-loading"><LoaderCircle className="animate-spin"/>Готовим просмотр по шаблону…</div>}<div ref={host} data-testid="document-sheet" className={drawn ? 'sheet-host' : 'sheet-host sheet-hidden'}/></div>;
}
