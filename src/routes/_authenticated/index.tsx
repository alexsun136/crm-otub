import { createFileRoute } from "@tanstack/react-router";
import { CrmView } from '@/components/crm/views';
import { pageHead } from '@/lib/crm-rules';
export const Route = createFileRoute("/_authenticated/")({
  head: () => pageHead('Главная'),
  component: Index,
});
function Index() {
  return <CrmView section="home" />;
}
