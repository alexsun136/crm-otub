import { createFileRoute } from "@tanstack/react-router";
import { ResetPassword } from "@/components/crm/sign-in";
import { pageHead } from "@/lib/crm-rules";
export const Route = createFileRoute("/reset-password")({
  head: () => pageHead("Восстановление пароля"),
  component: ResetPassword,
});
