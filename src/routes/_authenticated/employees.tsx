import { createFileRoute } from "@tanstack/react-router";
import { CrmView } from "@/components/crm/views";
import { pageHead } from "@/lib/crm-rules";
export const Route = createFileRoute("/_authenticated/employees")({
  head: () => pageHead("Сотрудники"),
  component: Page,
});
function Page() {
  return <CrmView section="employees" />;
}
