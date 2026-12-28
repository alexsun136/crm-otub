import { z } from "zod";

/** Статусы заявки на обучение: черновик → отправлена → зарегистрирована; отмена из любого статуса. */
export const requestStatuses = ["draft", "submitted", "registered", "cancelled"] as const;
export type RequestStatus = (typeof requestStatuses)[number];
export const requestStatusNames: Record<RequestStatus, string> = {
  draft: "Черновик",
  submitted: "Отправлена",
  registered: "Зарегистрирована",
  cancelled: "Отменена",
};
export const requestStatusLabel = (status: string) =>
  requestStatusNames[status as RequestStatus] ?? status;

export type RequestService = {
  id: string;
  request_id: string;
  item_id: string;
  name: string;
  unit_price: number;
  quantity: number;
};
export type Request = {
  id: string;
  document_id: string;
  item_id: string;
  program_name: string;
  unit_price: number;
  learners_count: number;
  amount: number;
  status: RequestStatus;
  desired_start: string | null;
  comment: string;
  invoice_id: string | null;
  reg_number: string;
  reg_year: number | null;
  registered_at: string | null;
  created_by: string | null;
  demo: boolean;
  created_at: string;
  updated_at: string;
};
export type MethodistRequest = {
  id: string;
  company: string;
  program_name: string;
  learners_count: number;
  status: RequestStatus;
  scan_name: string | null;
  scan_file_id: string | null;
};

export const requestServiceSchema = z.object({
  item_id: z.uuid(),
  quantity: z.number().int().min(1).max(100000),
});
export const requestInput = z.object({
  id: z.uuid().optional(),
  document_id: z.uuid(),
  item_id: z.uuid(),
  learners_count: z.number().int().min(1).max(100000),
  desired_start: z.string().date().nullable().optional(),
  comment: z.string().max(3000).optional(),
  invoice_id: z.uuid().nullable().optional(),
  services: z.array(requestServiceSchema).max(200).default([]),
});
export type RequestInput = z.infer<typeof requestInput>;
export const registerInput = z.object({
  id: z.uuid(),
  reg_number: z.string().trim().min(1).max(80),
  reg_year: z.number().int().min(1900).max(2100),
});
export const requestIdInput = z.object({ id: z.uuid() });

/** Зарезервированное количество по позициям: неотменённые заявки (черновик тоже резервирует). */
export function reservedByPosition(
  requests: readonly Pick<Request, "id" | "item_id" | "learners_count" | "status">[],
  services: readonly Pick<RequestService, "request_id" | "item_id" | "quantity">[],
): Map<string, number> {
  const activeIds = new Set(
    requests.filter((request) => request.status !== "cancelled").map((request) => request.id),
  );
  const reserved = new Map<string, number>();
  const add = (itemId: string, quantity: number) =>
    reserved.set(itemId, (reserved.get(itemId) ?? 0) + quantity);
  for (const request of requests)
    if (request.status !== "cancelled") add(request.item_id, request.learners_count);
  for (const service of services)
    if (activeIds.has(service.request_id)) add(service.item_id, service.quantity);
  return reserved;
}

/** Остаток позиции для фиксированной стоимости; у рамочного договора ограничений нет (null). */
export function positionRemainder(
  quantity: number,
  reserved: number,
  framework: boolean,
): number | null {
  return framework ? null : Math.max(quantity - reserved, 0);
}

/** Сумма заявки для предпросмотра в форме (итоговое значение считает база). */
export function requestPreviewAmount(
  learners: number,
  unitPrice: number,
  services: readonly { unit_price: number; quantity: number }[],
): number {
  return (
    Math.round(
      (learners * unitPrice +
        services.reduce((sum, service) => sum + service.unit_price * service.quantity, 0)) *
        100,
    ) / 100
  );
}
