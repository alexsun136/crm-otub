import { createContext, useCallback, useContext, useEffect, type ReactNode } from "react";
import { useQueries, useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { getCrmPart, changeState, listCrm } from "@/lib/crm.functions";
import { crmParts, type CrmData, type CrmPart } from "@/lib/crm-types";
import { listEntitiesForParts, type ListQuery } from "@/lib/crm-list";
import { mergeCrmParts } from "@/lib/crm-parts";
import { useCrmAuth } from "./auth";
import { accessClosed, friendlyError, loadFailed } from "@/lib/crm-rules";
type StoreValue = {
  data: CrmData | undefined;
  loading: boolean;
  error: string | null;
  /** Перезагружает разделы CRM: без аргументов — все, с аргументами — только перечисленные. */
  refresh: (...scopes: CrmPart[]) => Promise<void>;
};
const Store = createContext<StoreValue>({
  data: undefined,
  loading: true,
  error: null,
  refresh: () => Promise.resolve(),
});
export const useCrm = () => useContext(Store);
export function CrmStoreProvider({ children }: { children: ReactNode }) {
  const { user, signOut } = useCrmAuth();
  const fetchPart = useServerFn(getCrmPart);
  const qc = useQueryClient();
  const owner = user?.id ?? "none";
  // CRM data exists only for a signed-in employee; there is no guest view.
  // Разделы грузятся и кэшируются по отдельности: после сохранения обновляется только затронутое.
  const queries = useQueries({
    queries: crmParts.map((part) => ({
      queryKey: ["crm", owner, part],
      queryFn: () => fetchPart({ data: part }),
      staleTime: 30000,
      enabled: !!user,
      retry: (count: number, error: Error) => count < 2 && error.message !== accessClosed,
    })),
  });
  const failure = queries.find((query) => query.error)?.error ?? null;
  const blocked = !!user && queries.some((query) => query.error?.message === accessClosed);
  // A blocked employee's open session ends here: the server refuses the data, the browser signs out.
  useEffect(() => {
    if (blocked) {
      toast.error(accessClosed);
      void signOut();
    }
  }, [blocked, signOut]);
  const refresh = useCallback(
    (...scopes: CrmPart[]) => {
      const targets = scopes.length ? scopes : crmParts;
      // Постраничные списки живут отдельными запросами; обновляем те, чьи части затронуты.
      const lists = listEntitiesForParts(targets);
      return Promise.all([
        ...targets.map((scope) => qc.invalidateQueries({ queryKey: ["crm", owner, scope] })),
        ...lists.map((entity) => qc.invalidateQueries({ queryKey: ["crm-list", owner, entity] })),
      ]).then(() => undefined);
    },
    [qc, owner],
  );
  const data = queries.every((query) => query.data)
    ? mergeCrmParts(queries.map((query) => query.data!))
    : undefined;
  return (
    <Store.Provider
      value={{
        data,
        loading: queries.some((query) => query.isPending),
        error: failure ? friendlyError(failure, loadFailed) : null,
        refresh,
      }}
    >
      {children}
    </Store.Provider>
  );
}
/**
 * Постраничный список с сервера: поиск и фильтры выполняются в БД, поэтому список
 * не зависит от лимитов снимка. Ключ включает параметры запроса; прежняя страница
 * остаётся на экране, пока грузится новая (placeholderData).
 */
export function useCrmList(query: ListQuery) {
  const { user } = useCrmAuth();
  const call = useServerFn(listCrm);
  const owner = user?.id ?? "none";
  return useQuery({
    queryKey: ["crm-list", owner, query.entity, query],
    queryFn: () => call({ data: query }),
    enabled: !!user,
    staleTime: 30000,
    placeholderData: (previous) => previous,
  });
}
export function useStateChange() {
  const call = useServerFn(changeState);
  const { refresh } = useCrm();
  const mutation = useMutation({
    mutationFn: (data: { entity: "deal" | "task" | "document"; id: string; state: string }) =>
      call({ data: data as never }),
    onSuccess: (_result, data) => {
      // Смена состояния меняет сводку; сделки и задачи лежат в разделе work, документы — в documents.
      void refresh("overview", data.entity === "document" ? "documents" : "work");
      toast.success("Изменения сохранены");
    },
    onError: (e) => toast.error(friendlyError(e)),
  });
  return mutation;
}
