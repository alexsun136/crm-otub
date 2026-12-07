import { createContext, useContext, type ReactNode } from 'react';
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { toast } from 'sonner';
import { getDemoCrm, getPrivateCrm, changeState } from '@/lib/crm.functions';
import type { CrmData } from '@/lib/crm-types';
import { useCrmAuth } from './auth';
import { friendlyError, loadFailed } from '@/lib/crm-rules';
const Store = createContext<{ data: CrmData | undefined; loading: boolean; error: string | null; refresh: () => void }>({ data: undefined, loading: true, error: null, refresh: () => {} });
export const useCrm = () => useContext(Store);
export const demoQuery = () => ({ queryKey: ['crm', 'demo'], queryFn: () => getDemoCrm(), staleTime: 60000 });
export function CrmStoreProvider({ children }: { children: ReactNode }) {
  const { user, ready } = useCrmAuth(); const fetchPrivate = useServerFn(getPrivateCrm); const qc = useQueryClient();
  const query = useQuery({ queryKey: ['crm', user?.id ?? 'demo'], queryFn: user ? () => fetchPrivate() : () => getDemoCrm(), staleTime: 30000, enabled: ready || !user });
  return <Store.Provider value={{ data: query.data, loading: query.isPending, error: query.error ? friendlyError(query.error, loadFailed) : null, refresh: () => { void qc.invalidateQueries({ queryKey: ['crm'] }); } }}>{children}</Store.Provider>;
}
export function useStateChange() { const call = useServerFn(changeState); const { refresh } = useCrm(); const mutation = useMutation({ mutationFn: (data: { entity: 'deal' | 'task' | 'document'; id: string; state: string }) => call({ data: data as never }), onSuccess: () => { refresh(); toast.success('Изменения сохранены'); }, onError: e => toast.error(friendlyError(e)) }); return mutation; }
