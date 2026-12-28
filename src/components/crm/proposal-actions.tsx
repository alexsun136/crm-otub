import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { friendlyError } from "@/lib/crm-rules";
import { documentFileLink, generateDocument } from "@/lib/crm.functions";
import type { CrmData, Document } from "@/lib/crm-types";
import { useCrm } from "./store";

// The file is fetched and saved under its own name: a link to storage would lose the Russian file name.
export async function saveFile(url: string, name: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error("Не удалось скачать файл. Повторите попытку.");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(await response.blob());
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}
export const documentVersions = (data: CrmData, documentId: string) =>
  data.documentFiles
    .filter((file) => file.document_id === documentId && !file.addendum_id)
    .sort((a, b) => b.version - a.version);
/** Generating a file and downloading one, shared by the documents table and the preview dialog. */
export function useProposalFiles() {
  const { refresh } = useCrm();
  const generateFn = useServerFn(generateDocument);
  const linkFn = useServerFn(documentFileLink);
  const download = useMutation({
    mutationFn: async (fileId: string) => {
      const result = await linkFn({ data: { id: fileId } });
      await saveFile(result.url, result.name);
    },
    onError: (error) => toast.error(friendlyError(error)),
  });
  const generate = useMutation({
    mutationFn: (input: { id: string; facsimile?: boolean }) =>
      generateFn({ data: { id: input.id, facsimile: input.facsimile === true } }),
    onSuccess: (result, input) => {
      refresh("documents");
      toast.success(
        `Документ сформирован${input.facsimile ? " с подписью и печатью" : ""}: версия ${result.version}`,
      );
      download.mutate(result.id);
    },
    onError: (error) => toast.error(friendlyError(error), { duration: 9000 }),
  });
  // The table button gives the latest file, and builds the first one when the proposal has none yet.
  const latest = (data: CrmData, document: Document) => {
    const file = documentVersions(data, document.id)[0];
    if (file) download.mutate(file.id);
    else generate.mutate({ id: document.id });
  };
  return { generate, download, latest, pending: generate.isPending || download.isPending };
}
