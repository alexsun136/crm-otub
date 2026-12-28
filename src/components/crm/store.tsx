import { createContext, useContext, useEffect, type ReactNode } from "react";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { getPrivateCrm, changeState } from "@/lib/crm.functions";
import type { CrmData } from "@/lib/crm-types";
import { useCrmAuth } from "./auth";
import { accessClosed, friendlyError, loadFailed } from "@/lib/crm-rules";
const Store = createContext<{
  data: CrmData | undefined;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
}>({ data: undefined, loading: true, error: null, refresh: () => Promise.resolve() });
export const useCrm = () => useContext(Store);
export function CrmStoreProvider({ children }: { children: ReactNode }) {
  const { user, signOut } = useCrmAuth();
  const fetchPrivate = useServerFn(getPrivateCrm);
  const qc = useQueryClient();
  // CRM data exists only for a signed-in employee; there is no guest view.
  const query = useQuery({
    queryKey: ["crm", user?.id ?? "none"],
    queryFn: () => fetchPrivate(),
    staleTime: 30000,
    enabled: !!user,
    retry: (count, error) => count < 2 && error.message !== accessClosed,
  });
  const blocked = !!user && query.error?.message === accessClosed;
  // A blocked employee's open session ends here: the server refuses the data, the browser signs out.
  useEffect(() => {
    if (blocked) {
      toast.error(accessClosed);
      void signOut();
    }
  }, [blocked, signOut]);
  return (
    <Store.Provider
      value={{
        data: query.data,
        loading: query.isPending,
        error: query.error ? friendlyError(query.error, loadFailed) : null,
        refresh: () => qc.invalidateQueries({ queryKey: ["crm"] }),
      }}
    >
      {children}
    </Store.Provider>
  );
}
export function useStateChange() {
  const call = useServerFn(changeState);
  const { refresh } = useCrm();
  const mutation = useMutation({
    mutationFn: (data: { entity: "deal" | "task" | "document"; id: string; state: string }) =>
      call({ data: data as never }),
    onSuccess: () => {
      refresh();
      toast.success("Изменения сохранены");
    },
    onError: (e) => toast.error(friendlyError(e)),
  });
  return mutation;
}
