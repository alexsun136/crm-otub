import type { Database } from "@/integrations/supabase/types";
import type { Request, RequestService } from "./requests";
type Tables = Database["public"]["Tables"];
export type Client = Tables["clients"]["Row"];
export type Deal = Tables["deals"]["Row"];
export type Task = Tables["tasks"]["Row"];
export type Document = Tables["documents"]["Row"];
export type Employee = Tables["employees"]["Row"];
export type Profile = Tables["profiles"]["Row"];
export type Contact = Tables["contacts"]["Row"];
export type ClientContact = Tables["client_contacts"]["Row"];
export type ClientFile = Tables["client_files"]["Row"];
/** Строка постраничного списка «Контрагенты»: её отдаёт RPC crm_list_clients (этап 2.2). */
export type ClientListRow = {
  id: string;
  name: string;
  short_name: string;
  status: string;
  employee_id: string;
  owner_id: string | null;
  last_contact: string | null;
  created_at: string;
  demo: boolean;
  main_contact: { name: string; phones: string[]; emails: string[] } | null;
  total: number;
};
/** Строка постраничного списка «Документы»: документ целиком и подписи из RPC crm_list_documents. */
export type DocumentListRow = Document & {
  client_name: string | null;
  client_short_name: string | null;
  contact_name: string | null;
  contact_position: string | null;
  proposal_number: string | null;
};
export type DuplicateMatch = {
  id: string;
  number: number;
  title: string;
  employee: string;
  accessible: boolean;
};
export type Interaction = Tables["interactions"]["Row"];
export type DirectoryEntry = Tables["directories"]["Row"];
export type DirectoryKind =
  | "client_status"
  | "deal_stage"
  | "task_status"
  | "document_status"
  | "contract_status"
  | "tender_status"
  | "client_source";
export type Role = "admin" | "leader" | "manager" | "accountant" | "methodist";
export type Line = {
  item_id?: string | undefined;
  name: string;
  doc: string;
  hours: number;
  quantity: number;
  price: number;
  unit: string;
  currency: string;
  service_id?: string | undefined;
  direction_id?: string | undefined;
  direction_name?: string | undefined;
  direction_order?: number | undefined;
  service_order?: number | undefined;
};
export type DocumentTemplate = Tables["document_templates"]["Row"];
export type DocumentFile = Omit<Tables["document_files"]["Row"], "data">;
export type ContractAddendum = Tables["contract_addenda"]["Row"];
export type ContractInvoice = Tables["contract_invoices"]["Row"];
export type ContractFile = Tables["contract_files"]["Row"];
export type ServiceDirection = Tables["service_directions"]["Row"];
export type Service = Tables["services"]["Row"];
export type Organization = Tables["organization"]["Row"];
export type OrganizationAccount = Tables["organization_accounts"]["Row"];
export type OrganizationLicense = Tables["organization_licenses"]["Row"];
export type LicenseFile = Tables["organization_license_files"]["Row"];
export type Characteristic = { name: string; value: string };
export type Overview = {
  active_clients: number;
  open_deals: number;
  open_amount: number;
  today_tasks: number;
  overdue_tasks: number;
  clients_count: number;
  documents_count: number;
};
export type CrmData = {
  clients: Client[];
  deals: Deal[];
  tasks: Task[];
  documents: Document[];
  employees: Employee[];
  contacts: Contact[];
  clientContacts: ClientContact[];
  files: ClientFile[];
  interactions: Interaction[];
  directories: DirectoryEntry[];
  serviceDirections: ServiceDirection[];
  services: Service[];
  templates: DocumentTemplate[];
  documentFiles: DocumentFile[];
  addenda: ContractAddendum[];
  invoices: ContractInvoice[];
  contractFiles: ContractFile[];
  requests: Request[];
  requestServices: RequestService[];
  organization: Organization | null;
  organizationAccounts: OrganizationAccount[];
  organizationLicenses: OrganizationLicense[];
  licenseFiles: LicenseFile[];
  overview: Overview;
  profile: Profile | null;
  roles: { user_id: string; role: Role; facsimile: boolean }[];
  userId: string | null;
  /** Разделы, которые не удалось загрузить с сервера: страница работает без них и предупреждает. */
  warnings?: string[];
};
/** Части CRM: грузятся и обновляются по отдельности — сохранение перезагружает только затронутое. */
export const crmParts = [
  "core",
  "work",
  "overview",
  "clients",
  "documents",
  "requests",
  "organization",
] as const;
export type CrmPart = (typeof crmParts)[number];
export type CrmPartData = {
  core: Pick<
    CrmData,
    "directories" | "serviceDirections" | "services" | "employees" | "profile" | "roles" | "userId"
  >;
  work: Pick<CrmData, "deals" | "tasks">;
  overview: Pick<CrmData, "overview">;
  clients: Pick<CrmData, "clients" | "contacts" | "interactions" | "clientContacts" | "files">;
  documents: Pick<
    CrmData,
    "documents" | "templates" | "documentFiles" | "addenda" | "invoices" | "contractFiles"
  >;
  requests: Pick<CrmData, "requests" | "requestServices">;
  organization: Pick<
    CrmData,
    "organization" | "organizationAccounts" | "organizationLicenses" | "licenseFiles"
  >;
};
/** Ответ сервера по одной части: свои поля и список того, что не загрузилось. */
export type CrmPartPayload = {
  [P in CrmPart]: { part: P; data: CrmPartData[P]; warnings: string[] };
}[CrmPart];
