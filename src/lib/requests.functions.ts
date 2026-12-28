import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { registerInput, requestIdInput, requestInput } from "./requests";
import {
  deleteRequest,
  methodistRequests,
  registerRequest,
  requestScanLink,
  saveRequest,
  setRequestStatus,
} from "./requests.server";

export const saveTrainingRequest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => requestInput.parse(input))
  .handler(({ data, context }) => saveRequest(context.supabase, context.userId, data));
export const submitTrainingRequest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => requestIdInput.parse(input))
  .handler(({ data, context }) => setRequestStatus(context.supabase, data.id, "submitted"));
export const cancelTrainingRequest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => requestIdInput.parse(input))
  .handler(({ data, context }) => setRequestStatus(context.supabase, data.id, "cancelled"));
export const deleteTrainingRequest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => requestIdInput.parse(input))
  .handler(({ data, context }) => deleteRequest(context.supabase, data.id));
export const registerTrainingRequest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => registerInput.parse(input))
  .handler(({ data, context }) => registerRequest(context.supabase, data));
export const getMethodistRequests = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) => methodistRequests(context.supabase));
export const trainingRequestScan = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ file_id: z.uuid() }).parse(input))
  .handler(({ data, context }) => requestScanLink(context.supabase, context.userId, data.file_id));
