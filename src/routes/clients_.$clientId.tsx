import { createFileRoute } from '@tanstack/react-router';
import { CrmView } from '@/components/crm/views';
import { pageHead } from '@/lib/crm-rules';
export const Route = createFileRoute('/clients_/$clientId')({ head: () => pageHead('Карточка контрагента'), component: Page });
function Page() { const { clientId } = Route.useParams(); return <CrmView section="clients" clientId={clientId}/>; }
