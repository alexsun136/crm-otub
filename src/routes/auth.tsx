import { createFileRoute } from "@tanstack/react-router";
import { SignIn } from "@/components/crm/sign-in";
import { pageHead } from "@/lib/crm-rules";
export const Route = createFileRoute("/auth")({
  head: () => pageHead("Вход в CRM"),
  component: SignIn,
});
