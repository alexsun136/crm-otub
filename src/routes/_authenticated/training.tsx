import { createFileRoute } from "@tanstack/react-router";
import { CrmView } from "@/components/crm/views";
import { pageHead } from "@/lib/crm-rules";
export const Route = createFileRoute("/_authenticated/training")({
  head: () => pageHead("Услуги по обучению"),
  component: Page,
});
function Page() {
  return <CrmView section="training" />;
}
