import { createFileRoute } from "@tanstack/react-router";
import { CrmView } from "@/components/crm/views";
import { pageHead } from "@/lib/crm-rules";
export const Route = createFileRoute("/_authenticated/safety")({
  head: () => pageHead("Охрана труда"),
  component: Page,
});
function Page() {
  return <CrmView section="safety" />;
}
