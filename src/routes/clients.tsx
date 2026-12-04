import { createFileRoute } from '@tanstack/react-router';
import { CrmView } from '@/components/crm/views';
import { pageHead } from '@/lib/crm-rules';
export const Route = createFileRoute('/clients')({ head: () => pageHead('Контрагенты'), component: Page });
function Page() { return <CrmView section="clients"/>; }
