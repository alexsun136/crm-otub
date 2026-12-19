import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { CrmData, Document } from '@/lib/crm-types';
import { ContractCard } from '@/components/crm/contract-card';
import { ProposalCard } from '@/components/crm/proposal-card';

const mocks = vi.hoisted(() => ({ data: {} as CrmData, preview: vi.fn() }));
vi.mock('@tanstack/react-start', async importOriginal => ({ ...await importOriginal<typeof import('@tanstack/react-start')>(), useServerFn: () => mocks.preview }));
vi.mock('@/components/crm/store', () => ({ useCrm: () => ({ data: mocks.data, refresh: vi.fn() }), useStateChange: () => ({ isPending: false, mutate: vi.fn() }) }));
vi.mock('@/components/crm/forms', () => ({ parseLines: () => [] }));

afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('Document preview is loaded on demand', () => {
  it.each(['Договор', 'Предложение'] as const)('%s opens without requesting a preview and returns to the same card', async kind => {
    const document = { id: 'document-1', kind, number: '7-2026/УЦ', date: '2026-12-17', updated_at: '2026-12-19', template_id: 'template-1', contract_type: 'С фиксированной стоимостью', status: 'Черновик', vat_text: '', comment: '', valid_days: 60, total: 0 } as Document;
    mocks.data = { documents: [document], templates: [{ id: 'template-1', name: 'Шаблон', required_vars: [], variables: [], contract_types: [] }], clients: [], contacts: [], employees: [], clientContacts: [], deals: [], directories: [], roles: [], documentFiles: [], contractFiles: [], invoices: [], addenda: [] } as unknown as CrmData;
    // The failure exercises the real viewer's fallback without downloading any private file.
    mocks.preview.mockRejectedValue(new Error('Проверочный шаблон недоступен'));
    const closed = vi.fn();
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={queryClient}>{kind === 'Договор' ? <ContractCard id={document.id} onClose={closed} open={vi.fn()} /> : <ProposalCard id={document.id} onClose={closed} open={vi.fn()} />}</QueryClientProvider>);
    expect(mocks.preview).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Просмотреть документ' }));
    await waitFor(() => expect(mocks.preview).toHaveBeenCalledTimes(1));
    expect(mocks.preview).toHaveBeenCalledWith({ data: { id: document.id, facsimile: false } });
    fireEvent.click(screen.getByRole('button', { name: 'Назад к карточке' }));
    expect(closed).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Просмотреть документ' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Назад к карточке' })).not.toBeInTheDocument();
    queryClient.clear();
  });
});