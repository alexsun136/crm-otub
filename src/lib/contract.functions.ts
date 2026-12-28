import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { addendumSchema, contractFlowSchema, invoiceSchema } from "./contract";
import {
  contractFileLink,
  contractPositions,
  deleteAddendum,
  deleteContractFile,
  deleteInvoice,
  generateAddendum,
  saveAddendum,
  saveContractFlow,
  saveInvoice,
  signAddendum,
  storeContractFile,
} from "./contract.server";

export const saveContractAddendum = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => addendumSchema.parse(input))
  .handler(({ data, context }) => saveAddendum(context.supabase, context.userId, data));
const signInput = z.object({
  id: z.uuid(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Укажите дату подписания"),
});
export const signContractAddendum = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => signInput.parse(input))
  .handler(({ data, context }) =>
    signAddendum(context.supabase, context.userId, data.id, data.date),
  );
export const getContractPositions = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ document_id: z.uuid() }).parse(input))
  .handler(({ data, context }) => contractPositions(context.supabase, data.document_id));
export const saveContractInvoice = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => invoiceSchema.parse(input))
  .handler(({ data, context }) => saveInvoice(context.supabase, context.userId, data));
export const setContractFlow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => contractFlowSchema.parse(input))
  .handler(({ data, context }) => saveContractFlow(context.supabase, data));
const action = z.object({
  action: z.enum([
    "addendum_delete",
    "addendum_generate",
    "invoice_delete",
    "file_url",
    "file_delete",
  ]),
  id: z.uuid(),
  facsimile: z.boolean().optional(),
});
export type ContractAction = z.infer<typeof action>;
/** One entry point for the small actions of the contract card; every branch reads its row as the caller first. */
export const changeContract = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => action.parse(input))
  .handler(async ({ data, context }) => {
    const db = context.supabase;
    const empty = {
      url: null as string | null,
      name: "",
      fileId: null as string | null,
      version: null as number | null,
    };
    if (data.action === "file_url") return { ...empty, ...(await contractFileLink(db, data.id)) };
    if (data.action === "addendum_generate") {
      const file = await generateAddendum(db, context.userId, data.id, data.facsimile === true);
      return { ...empty, fileId: file.id, version: file.version };
    }
    if (data.action === "addendum_delete") await deleteAddendum(db, data.id);
    else if (data.action === "invoice_delete") await deleteInvoice(db, data.id);
    else await deleteContractFile(db, data.id);
    return empty;
  });
const maxFileSize = 20 * 1024 * 1024;
export const uploadContractFile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => {
    if (!(input instanceof FormData)) throw new Error("Выберите файл");
    const file = input.get("file");
    const optional = (name: string) => {
      const value = input.get(name);
      return value ? z.uuid().parse(value) : null;
    };
    if (!(file instanceof File) || file.size === 0) throw new Error("Выберите файл");
    if (file.size > maxFileSize) throw new Error("Файл больше 20 МБ");
    return {
      documentId: z.uuid().parse(input.get("document_id")),
      addendumId: optional("addendum_id"),
      invoiceId: optional("invoice_id"),
      requestId: optional("request_id"),
      kind: z
        .enum(["scan", "edited", "invoice", "act", "purchase", "other"])
        .parse(input.get("kind") ?? "other"),
      file,
    };
  })
  .handler(({ data, context }) => storeContractFile(context.supabase, context.userId, data));
