import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { CrmData, Document } from "@/lib/crm-types";
import { ContractCard } from "@/components/crm/contract-card";
import { ProposalCard } from "@/components/crm/proposal-card";

const mocks = vi.hoisted(() => ({ data: {} as CrmData, preview: vi.fn() }));
vi.mock("@tanstack/react-start", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-start")>()),
  useServerFn: () => mocks.preview,
}));
vi.mock("@/components/crm/store", () => ({
  useCrm: () => ({ data: mocks.data, refresh: vi.fn() }),
  useStateChange: () => ({ isPending: false, mutate: vi.fn() }),
}));
vi.mock("@/components/crm/forms", () => ({ parseLines: () => [] }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("Document preview is loaded on demand", () => {
  it("keeps invoices and acts in accounting and uploads an act for the current contract", async () => {
    const document = {
      id: "document-1",
      kind: "Договор",
      number: "7-2026/УЦ",
      date: "2026-12-17",
      contract_type: "Рамочный",
      status: "Черновик",
      total: 0,
    } as Document;
    mocks.data = {
      documents: [document],
      templates: [],
      clients: [],
      contacts: [],
      employees: [],
      clientContacts: [],
      deals: [],
      directories: [],
      roles: [{ user_id: "user-1", role: "admin", facsimile: false }],
      userId: "user-1",
      documentFiles: [],
      invoices: [],
      addenda: [],
      contractFiles: [
        {
          id: "act-1",
          document_id: document.id,
          addendum_id: null,
          invoice_id: null,
          kind: "act",
          name: "Акт № 1.docx",
          size: 100,
          created_at: "2026-12-19",
        },
        {
          id: "act-2",
          document_id: "other-contract",
          addendum_id: null,
          invoice_id: null,
          kind: "act",
          name: "Чужой акт.docx",
          size: 100,
          created_at: "2026-12-19",
        },
      ],
    } as unknown as CrmData;
    mocks.preview.mockResolvedValue({ id: "new-act" });
    const queryClient = new QueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <ContractCard id={document.id} onClose={vi.fn()} open={vi.fn()} />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole("tab", { name: /Бухгалтерия/ }));
    expect(screen.getByRole("button", { name: "Добавить счёт" })).toBeVisible();
    expect(screen.getByText("Акт № 1.docx")).toBeVisible();
    expect(screen.queryByText("Чужой акт.docx")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Скачать Акт № 1.docx" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Удалить Акт № 1.docx" })).toBeVisible();
    const file = new File(["акт"], "Новый акт.docx", {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    });
    fireEvent.change(screen.getByLabelText("Загрузить акт"), { target: { files: [file] } });
    await waitFor(() => expect(mocks.preview).toHaveBeenCalledTimes(1));
    const input = mocks.preview.mock.calls[0]?.[0]?.data as FormData;
    expect(input.get("kind")).toBe("act");
    expect(input.get("document_id")).toBe(document.id);
    expect(input.get("file")).toBe(file);
    fireEvent.click(screen.getByRole("tab", { name: "Файлы и сканы" }));
    expect(screen.queryByText("Акт № 1.docx")).not.toBeInTheDocument();
    queryClient.clear();
  });
  it("opens procurement files on their own tab and uploads them to the current contract", async () => {
    const document = {
      id: "tender-1",
      kind: "Контракт",
      number: "Зак-123/26",
      date: "2026-12-21",
      domain: "training",
      status: "Действует",
      total: 4800,
      purchase_number: "123456",
      purchase_url: "https://example.org/purchase/1",
      purchase_subject: "Обучение",
      service_start: "2026-12-21",
      service_end: "2027-03-31",
    } as Document;
    mocks.data = {
      documents: [document],
      templates: [],
      clients: [],
      contacts: [],
      employees: [],
      clientContacts: [],
      deals: [],
      directories: [],
      roles: [{ user_id: "user-1", role: "admin", facsimile: false }],
      userId: "user-1",
      documentFiles: [],
      invoices: [],
      addenda: [],
      contractFiles: [],
    } as unknown as CrmData;
    mocks.preview.mockResolvedValue({ id: "new-file" });
    const queryClient = new QueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <ContractCard id={document.id} onClose={vi.fn()} open={vi.fn()} />
      </QueryClientProvider>,
    );
    expect(mocks.preview).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Просмотреть документ" })).not.toBeInTheDocument();
    expect(screen.getByText("31.03.2027")).toBeVisible();
    fireEvent.click(screen.getByRole("tab", { name: "Сведения о закупке" }));
    expect(screen.getByRole("link", { name: document.purchase_url })).toHaveAttribute(
      "href",
      document.purchase_url,
    );
    const file = new File(["закупка"], "Закупка.docx");
    fireEvent.change(screen.getByLabelText("Загрузить файл закупки"), {
      target: { files: [file] },
    });
    await waitFor(() => expect(mocks.preview).toHaveBeenCalledTimes(1));
    const input = mocks.preview.mock.calls[0]?.[0]?.data as FormData;
    expect(input.get("kind")).toBe("purchase");
    expect(input.get("document_id")).toBe(document.id);
    fireEvent.click(screen.getByRole("tab", { name: "Бухгалтерия" }));
    expect(screen.getByRole("button", { name: "Добавить счёт" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Загрузить акт" })).toBeVisible();
    fireEvent.click(screen.getByRole("tab", { name: "Доп. соглашения" }));
    expect(screen.getByRole("button", { name: "Создать дополнительное соглашение" })).toBeVisible();
    queryClient.clear();
  });
  it.each(["Договор", "Предложение"] as const)(
    "%s opens without requesting a preview and returns to the same card",
    async (kind) => {
      const document = {
        id: "document-1",
        kind,
        number: "7-2026/УЦ",
        date: "2026-12-17",
        updated_at: "2026-12-19",
        template_id: "template-1",
        contract_type: "С фиксированной стоимостью",
        status: "Черновик",
        vat_text: "",
        comment: "",
        valid_days: 60,
        total: 0,
      } as Document;
      mocks.data = {
        documents: [document],
        templates: [
          {
            id: "template-1",
            name: "Шаблон",
            required_vars: [],
            variables: [],
            contract_types: [],
          },
        ],
        clients: [],
        contacts: [],
        employees: [],
        clientContacts: [],
        deals: [],
        directories: [],
        roles: [],
        documentFiles: [],
        contractFiles: [],
        invoices: [],
        addenda: [],
      } as unknown as CrmData;
      // The failure exercises the real viewer's fallback without downloading any private file.
      mocks.preview.mockRejectedValue(new Error("Проверочный шаблон недоступен"));
      const closed = vi.fn();
      const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(
        <QueryClientProvider client={queryClient}>
          {kind === "Договор" ? (
            <ContractCard id={document.id} onClose={closed} open={vi.fn()} />
          ) : (
            <ProposalCard id={document.id} onClose={closed} open={vi.fn()} />
          )}
        </QueryClientProvider>,
      );
      expect(mocks.preview).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: "Просмотреть документ" }));
      await waitFor(() => expect(mocks.preview).toHaveBeenCalledTimes(1));
      expect(mocks.preview).toHaveBeenCalledWith({ data: { id: document.id, facsimile: false } });
      fireEvent.click(screen.getByRole("button", { name: "Назад к карточке" }));
      expect(closed).not.toHaveBeenCalled();
      expect(screen.getByRole("button", { name: "Просмотреть документ" })).toBeVisible();
      expect(screen.queryByRole("button", { name: "Назад к карточке" })).not.toBeInTheDocument();
      queryClient.clear();
    },
  );
});
