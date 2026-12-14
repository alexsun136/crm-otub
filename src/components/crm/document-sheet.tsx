import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { LoaderCircle } from 'lucide-react';
import { documentPreview } from '@/lib/crm.functions';
import { fillDocx } from '@/lib/docx-template';
import { friendlyError } from '@/lib/crm-rules';

// The last template file stays in memory, so reopening a preview does not download it again.
const templateFiles = new Map<string, Uint8Array>();
const pageWidth = 794; // A4 in CSS pixels
const sheetStyle = '.docx-wrapper{background:transparent!important;padding:0!important}.docx-wrapper>section.docx{box-shadow:0 0 0 1px #d5dae0!important;margin-bottom:14px!important}.docx-wrapper>section.docx:last-child{margin-bottom:0!important}';

/** Shows a document the way its Word template looks, filled with the current data of the card. Nothing is saved. */
export function DocumentSheet({ documentId, templateId, stamp, fallback, facsimile = false }: { documentId: string; templateId: string; stamp: string; fallback: ReactNode; facsimile?: boolean }) {
  const previewFn = useServerFn(documentPreview); const host = useRef<HTMLDivElement>(null); const [drawn, setDrawn] = useState(false); const [broken, setBroken] = useState(false);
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
    const fit = () => { box.style.zoom = String(Math.min(1, node.clientWidth / pageWidth)); };
    const observer = new ResizeObserver(fit); observer.observe(node);
    void (async () => {
      const { renderAsync } = await import('@/vendor/docx-preview');
      // Page numbers are left out: the browser breaks pages differently from Word, so they would be wrong.
      await renderAsync(file, box, null, { useBase64URL: true, renderFooters: false });
      if (cancelled) return; box.append(style); root.replaceChildren(box); fit(); setDrawn(true);
    })().catch((error: unknown) => { console.error('[crm] document preview failed', error); if (!cancelled) setBroken(true); });
    return () => { cancelled = true; observer.disconnect(); };
  }, [file]);
  if (query.isError || broken) return <><div className="missing-list" role="alert">{query.isError ? friendlyError(query.error) : 'Не удалось показать документ в оформлении шаблона.'} Ниже — данные документа в простом виде.</div>{fallback}</>;
  return <div className="document-sheet">{!drawn && <div className="sheet-loading"><LoaderCircle className="animate-spin"/>Готовим просмотр по шаблону…</div>}<div ref={host} data-testid="document-sheet" className={drawn ? '' : 'sheet-hidden'}/></div>;
}
