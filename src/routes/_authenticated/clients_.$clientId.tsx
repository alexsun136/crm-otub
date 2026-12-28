import { createFileRoute } from "@tanstack/react-router";
import { CrmView } from "@/components/crm/views";
import { pageHead } from "@/lib/crm-rules";
export const Route = createFileRoute("/_authenticated/clients_/$clientId")({
  validateSearch: (search: Record<string, unknown>): { tab?: string } =>
    typeof search["tab"] === "string" ? { tab: search["tab"] } : {},
  head: () => pageHead("Карточка контрагента"),
  component: Page,
});
function Page() {
  const { clientId } = Route.useParams();
  return <CrmView section="clients" clientId={clientId} />;
}
