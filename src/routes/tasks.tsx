import { createFileRoute } from '@tanstack/react-router';
import { CrmView } from '@/components/crm/views';
import { pageHead } from '@/lib/crm-rules';
export const Route = createFileRoute('/tasks')({ head: () => pageHead('Задачи'), component: Page });
function Page() { return <CrmView section="tasks"/>; }
