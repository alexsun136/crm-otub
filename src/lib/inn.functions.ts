import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { innValid } from "./inn";
import { findParty } from "./inn.server";

/** Заполнение карточки контрагента по ИНН: только для сотрудников CRM, ключ сервиса остаётся на сервере. */
export const lookupInn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        inn: z
          .string()
          .trim()
          .regex(/^\d{10}$|^\d{12}$/, "ИНН состоит из 10 или 12 цифр"),
      })
      .refine((value) => innValid(value.inn), "ИНН не проходит проверку контрольной суммы")
      .parse(input),
  )
  .handler(async ({ data }) => findParty(data.inn));
