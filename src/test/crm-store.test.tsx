import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { crmParts, type CrmPart } from "@/lib/crm-types";

const mocks = vi.hoisted(() => ({
  getPart: vi.fn(),
  changeState: vi.fn(),
  list: vi.fn(),
  signOut: vi.fn(),
  calls: [] as CrmPart[],
  listCalls: [] as { entity: string }[],
}));

vi.mock("@tanstack/react-start", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-start")>()),
  // Серверные функции в тесте — сами моки: стор вызывает их напрямую.
  useServerFn: <T,>(fn: T) => fn,
}));
vi.mock("@/components/crm/auth", () => ({
  useCrmAuth: () => ({ user: { id: "user-1" }, signOut: mocks.signOut }),
}));
vi.mock("@/lib/crm.functions", () => ({
  getCrmPart: mocks.getPart,
  changeState: mocks.changeState,
  listCrm: mocks.list,
}));

const payloads: Record<CrmPart, object> = {
  core: {
    directories: [],
    serviceDirections: [],
    services: [],
    employees: [],
    profile: null,
    roles: [{ user_id: "user-1", role: "manager", facsimile: false }],
    userId: "user-1",
  },
  work: { deals: [], tasks: [] },
  overview: {
    overview: {
      active_clients: 0,
      open_deals: 0,
      open_amount: 0,
      today_tasks: 0,
      overdue_tasks: 0,
      clients_count: 0,
      documents_count: 0,
    },
  },
  clients: { clients: [], contacts: [], interactions: [], clientContacts: [], files: [] },
  documents: {
    documents: [],
    templates: [],
    documentFiles: [],
    addenda: [],
    invoices: [],
    contractFiles: [],
  },
  requests: { requests: [], requestServices: [] },
  organization: {
    organization: null,
    organizationAccounts: [],
    organizationLicenses: [],
    licenseFiles: [],
  },
};
mocks.getPart.mockImplementation(async ({ data }: { data: CrmPart }) => {
  mocks.calls.push(data);
  return { part: data, data: payloads[data], warnings: [] };
});
mocks.changeState.mockResolvedValue({});
mocks.list.mockImplementation(async ({ data }: { data: { entity: string } }) => {
  mocks.listCalls.push(data);
  return { rows: [], total: 0, page: 1, size: 10 };
});

import { CrmStoreProvider, useCrm, useCrmList, useStateChange } from "@/components/crm/store";

let latest: { crm: ReturnType<typeof useCrm>; change: ReturnType<typeof useStateChange> };
function Probe() {
  const crm = useCrm();
  const change = useStateChange();
  latest = { crm, change };
  return <span>{crm.data ? "ready" : (crm.error ?? "loading")}</span>;
}
function show() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <CrmStoreProvider>
        <Probe />
      </CrmStoreProvider>
    </QueryClientProvider>,
  );
}

function ListProbe() {
  const list = useCrmList({ entity: "tasks", page: 1, size: 10, search: "", filters: {} });
  return <span>{list.data ? "list-ready" : "list-loading"}</span>;
}
function showWithList() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <CrmStoreProvider>
        <Probe />
        <ListProbe />
      </CrmStoreProvider>
    </QueryClientProvider>,
  );
}

function ClientListProbe() {
  const list = useCrmList({ entity: "clients", page: 1, size: 10, search: "", filters: {} });
  return <span>{list.data ? "clients-ready" : "clients-loading"}</span>;
}
function DocumentListProbe() {
  const list = useCrmList({
    entity: "documents",
    page: 1,
    size: 10,
    search: "",
    filters: { domain: "training", kind: "Предложение" },
  });
  return <span>{list.data ? "documents-ready" : "documents-loading"}</span>;
}
function showWithLists() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <CrmStoreProvider>
        <Probe />
        <ListProbe />
        <ClientListProbe />
        <DocumentListProbe />
      </CrmStoreProvider>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  mocks.calls.length = 0;
  mocks.listCalls.length = 0;
});

describe("CRM store", () => {
  it("загружает разделы по отдельности и склеивает их в один снимок", async () => {
    show();
    await waitFor(() => expect(latest.crm.data).toBeDefined());
    expect(mocks.calls.slice().sort()).toEqual([...crmParts].sort());
    expect(latest.crm.data?.userId).toBe("user-1");
    expect(latest.crm.data?.warnings).toEqual([]);
  });

  it("обновляет только заказанный раздел", async () => {
    show();
    await waitFor(() => expect(latest.crm.data).toBeDefined());
    mocks.calls.length = 0;
    await act(async () => {
      await latest.crm.refresh("clients");
    });
    await waitFor(() => expect(mocks.calls).toContain("clients"));
    expect(mocks.calls).toEqual(["clients"]);
  });

  it("после смены состояния документа перезагружает документы и сводку", async () => {
    show();
    await waitFor(() => expect(latest.crm.data).toBeDefined());
    mocks.calls.length = 0;
    await act(async () => {
      latest.change.mutate({ entity: "document", id: "document-1", state: "Согласовано" });
    });
    await waitFor(() => expect(mocks.calls.slice().sort()).toEqual(["documents", "overview"]));
  });

  it("после смены стадии сделки перезагружает сделки и сводку", async () => {
    show();
    await waitFor(() => expect(latest.crm.data).toBeDefined());
    mocks.calls.length = 0;
    await act(async () => {
      latest.change.mutate({ entity: "deal", id: "deal-1", state: "Успешно" });
    });
    await waitFor(() => expect(mocks.calls.slice().sort()).toEqual(["overview", "work"]));
  });

  it("refresh work перезагружает и постраничный список задач", async () => {
    const { getByText } = showWithList();
    await waitFor(() => expect(latest.crm.data).toBeDefined());
    await waitFor(() => expect(getByText("list-ready")).toBeDefined());
    mocks.calls.length = 0;
    mocks.listCalls.length = 0;
    await act(async () => {
      await latest.crm.refresh("work");
    });
    await waitFor(() => expect(mocks.listCalls.length).toBeGreaterThan(0));
    expect(mocks.calls).toEqual(["work"]);
    expect(mocks.listCalls.every((q) => q.entity === "tasks")).toBe(true);
  });

  it("refresh clients не трогает список задач", async () => {
    const { getByText } = showWithList();
    await waitFor(() => expect(latest.crm.data).toBeDefined());
    await waitFor(() => expect(getByText("list-ready")).toBeDefined());
    mocks.calls.length = 0;
    mocks.listCalls.length = 0;
    await act(async () => {
      await latest.crm.refresh("clients");
    });
    await waitFor(() => expect(mocks.calls).toEqual(["clients"]));
    expect(mocks.listCalls).toEqual([]);
  });

  it("refresh clients перезагружает постраничный список контрагентов, не трогая задачи", async () => {
    const { getByText } = showWithLists();
    await waitFor(() => expect(latest.crm.data).toBeDefined());
    await waitFor(() => expect(getByText("list-ready")).toBeDefined());
    await waitFor(() => expect(getByText("clients-ready")).toBeDefined());
    await waitFor(() => expect(getByText("documents-ready")).toBeDefined());
    mocks.calls.length = 0;
    mocks.listCalls.length = 0;
    await act(async () => {
      await latest.crm.refresh("clients");
    });
    await waitFor(() => expect(mocks.listCalls.length).toBeGreaterThan(0));
    expect(mocks.calls).toEqual(["clients"]);
    expect(mocks.listCalls.every((q) => q.entity === "clients")).toBe(true);
  });

  it("refresh documents перезагружает список документов, не трогая задачи и контрагентов", async () => {
    const { getByText } = showWithLists();
    await waitFor(() => expect(latest.crm.data).toBeDefined());
    await waitFor(() => expect(getByText("list-ready")).toBeDefined());
    await waitFor(() => expect(getByText("clients-ready")).toBeDefined());
    await waitFor(() => expect(getByText("documents-ready")).toBeDefined());
    mocks.calls.length = 0;
    mocks.listCalls.length = 0;
    await act(async () => {
      await latest.crm.refresh("documents");
    });
    await waitFor(() => expect(mocks.listCalls.length).toBeGreaterThan(0));
    expect(mocks.calls).toEqual(["documents"]);
    expect(mocks.listCalls.every((q) => q.entity === "documents")).toBe(true);
  });
});
