import { createFileRoute } from '@tanstack/react-router';
import { CrmView } from '@/components/crm/views';
import { pageHead } from '@/lib/crm-rules';
export const Route = createFileRoute('/settings')({ head: () => pageHead('Настройки'), component: Page });
function Page() { return <CrmView section="settings"/>; }
