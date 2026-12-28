import { useState } from "react";
import {
  CircleAlert,
  CircleCheck,
  Download,
  FilePlus2,
  FileText,
  LoaderCircle,
  Pencil,
  Send,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { canAccess, directoryValues, fullDate, money } from "@/lib/crm-rules";
import { missingMessage, missingProposalData, validityText } from "@/lib/proposal";
import { DocumentPreviewDialog } from "./document-sheet";
import { parseLines, type FormState } from "./forms";
import { documentVersions, useProposalFiles } from "./proposal-actions";
import { useCrm, useStateChange } from "./store";

const stamp = (value: string) =>
  new Date(value).toLocaleString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Moscow",
  });

/** The proposal window: the document in the centre, its facts and file versions in a side panel, the main actions in the header. */
export function ProposalCard({
  id,
  onClose,
  open,
}: {
  id: string;
  onClose: () => void;
  open: (state: FormState) => void;
}) {
  const { data } = useCrm();
  const files = useProposalFiles();
  const change = useStateChange();
  const [preview, setPreview] = useState(false);
  const proposal = data?.documents.find((document) => document.id === id);
  if (!data || !proposal) return null;
  // Бухгалтер читает все КП, но меняет и формирует файл только владелец, руководитель или администратор.
  const editable = canAccess(
    proposal.owner_id,
    data.userId ?? "",
    data.roles.find((item) => item.user_id === data.userId)?.role ?? "",
  );
  const client = data.clients.find((item) => item.id === proposal.client_id);
  const employee = data.employees.find((item) => item.id === proposal.employee_id);
  const person = data.contacts.find((item) => item.id === proposal.contact_id);
  const link = data.clientContacts.find(
    (item) => item.client_id === proposal.client_id && item.contact_id === proposal.contact_id,
  );
  const deal = data.deals.find((item) => item.id === proposal.deal_id);
  const contracts = data.documents.filter((item) => item.proposal_id === proposal.id);
  const template = data.templates.find((item) => item.id === proposal.template_id);
  const versions = documentVersions(data, proposal.id);
  const latest = versions[0];
  const lines = parseLines(proposal.items);
  const statuses = directoryValues(data.directories, "document_status");
  const missing = template
    ? missingProposalData(
        {
          number: proposal.number,
          date: proposal.date,
          validDays: proposal.valid_days,
          vat: proposal.vat_text,
          extra: proposal.comment,
          lines,
          client: client ?? null,
          contact: person
            ? {
                name: person.name,
                phone: person.phone,
                email: person.email,
                position: link?.position ?? "",
              }
            : null,
          manager: employee ?? null,
        },
        template.required_vars,
      )
    : [];
  const author = (userId: string | null) =>
    data.employees.find((item) => item.user_id === userId)?.name;
  const plain = (
    <div className="table-wrap">
      <table className="crm-table">
        <thead>
          <tr>
            <th>Услуга</th>
            <th>Часы</th>
            <th>Кол-во</th>
            <th>Ед. изм.</th>
            <th>Цена</th>
            <th>Сумма</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((line, index) => (
            <tr key={index}>
              <td>
                {line.name}
                {line.doc && <small className="block text-muted-foreground">{line.doc}</small>}
              </td>
              <td>{line.hours || "—"}</td>
              <td>{line.quantity}</td>
              <td>{line.unit}</td>
              <td>{money(line.price)}</td>
              <td>{money(line.quantity * line.price)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
  return (
    <Dialog
      open
      onOpenChange={(state) => {
        if (!state) onClose();
      }}
    >
      <DialogContent className="form-dialog contract-dialog document-card-dialog">
        <header className="contract-head">
          <div className="contract-title">
            <DialogTitle className="flex gap-2 items-center">
              <FileText />
              КП № {proposal.number} от {fullDate(proposal.date)}
            </DialogTitle>
            <DialogDescription>
              {client?.short_name || client?.name || "Контрагент не указан"} ·{" "}
              <strong>{money(proposal.total)}</strong>
            </DialogDescription>
          </div>
          <select
            className="field-input"
            aria-label="Статус предложения"
            value={proposal.status}
            disabled={change.isPending || !editable}
            title={!editable ? "Статус меняет ответственный менеджер или руководитель" : undefined}
            onChange={(event) => {
              const state = statuses.find((status) => status === event.target.value);
              if (state) change.mutate({ entity: "document", id: proposal.id, state });
            }}
          >
            {!statuses.includes(proposal.status) && <option>{proposal.status}</option>}
            {statuses.map((status) => (
              <option key={status}>{status}</option>
            ))}
          </select>
          <div className="contract-head-actions">
            <Button variant="outline" size="sm" onClick={() => setPreview(true)}>
              <FileText />
              Просмотреть документ
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={!editable}
              title={!editable ? "Изменяет ответственный менеджер или руководитель" : undefined}
              onClick={() => {
                onClose();
                open({ kind: "document", id: proposal.id });
              }}
            >
              <Pencil />
              Изменить
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={!editable}
              title={
                !editable ? "Договор создаёт ответственный менеджер или руководитель" : undefined
              }
              onClick={() => {
                onClose();
                open({
                  kind: "document",
                  documentKind: "Договор",
                  domain: proposal.domain === "safety" ? "safety" : "training",
                  proposalId: proposal.id,
                });
              }}
            >
              <FilePlus2 />
              Создать договор
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="not-ready"
              title="Отправка из CRM пока не подключена"
              onClick={() =>
                toast.info(
                  "Отправка из CRM пока не подключена. Скачайте файл и отправьте его клиенту вручную.",
                )
              }
            >
              <Send />
              Отправить<small>скоро</small>
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={!latest || files.pending}
              title={
                latest
                  ? `Версия ${latest.version} от ${stamp(latest.created_at)}`
                  : "Файл ещё не сформирован"
              }
              onClick={() => {
                if (latest) files.download.mutate(latest.id);
              }}
            >
              <Download />
              Скачать последнюю версию
            </Button>
            <Button
              size="sm"
              disabled={!editable || !template || missing.length > 0 || files.pending}
              title={
                !editable
                  ? "Формирует ответственный менеджер или руководитель"
                  : !template
                    ? "Выберите шаблон в карточке КП"
                    : missing.length > 0
                      ? "Сначала заполните недостающие данные"
                      : undefined
              }
              onClick={() => files.generate.mutate({ id: proposal.id })}
            >
              {files.generate.isPending ? <LoaderCircle className="animate-spin" /> : <FileText />}
              {versions.length ? "Сформировать новую версию" : "Сформировать КП"}
            </Button>
          </div>
        </header>
        <div className="document-card-body">
          <aside
            className="contract-side document-card-details"
            aria-label="Сведения о предложении"
          >
            {missing.length > 0 ? (
              <div className="missing-list" role="alert">
                <CircleAlert />
                {missingMessage(missing)}
              </div>
            ) : template ? (
              <div className="ready-note">
                <CircleCheck />
                Данных карточки достаточно, КП можно формировать.
              </div>
            ) : (
              <div className="missing-list" role="alert">
                <CircleAlert />
                Шаблон не выбран: файл Word сформировать нельзя.
              </div>
            )}
            <dl className="detail-fields contract-facts">
              <div>
                <dt>Заказчик</dt>
                <dd>{client?.name ?? "—"}</dd>
              </div>
              <div>
                <dt>Контактное лицо</dt>
                <dd>
                  {person ? (
                    <>
                      {person.name}
                      {link?.position ? `, ${link.position}` : ""}
                      {(person.phone || person.email) && (
                        <small className="block text-muted-foreground">
                          {[person.phone, person.email].filter(Boolean).join(" · ")}
                        </small>
                      )}
                    </>
                  ) : (
                    "—"
                  )}
                </dd>
              </div>
              <div>
                <dt>Сумма</dt>
                <dd>
                  <strong>{money(proposal.total)}</strong> · {proposal.vat_text}
                </dd>
              </div>
              <div>
                <dt>Срок действия</dt>
                <dd>{validityText(proposal.valid_days)}</dd>
              </div>
              <div>
                <dt>Условия оплаты</dt>
                <dd>{proposal.payment_terms || "—"}</dd>
              </div>
              <div>
                <dt>Дополнительные условия</dt>
                <dd>{proposal.comment || "—"}</dd>
              </div>
              <div>
                <dt>Ответственный менеджер</dt>
                <dd>{employee?.name ?? "—"}</dd>
              </div>
              <div>
                <dt>Сделка</dt>
                <dd>{deal?.title ?? "—"}</dd>
              </div>
              <div>
                <dt>Договор по этому КП</dt>
                <dd>
                  {contracts.length
                    ? contracts
                        .map((contract) => `№ ${contract.number} от ${fullDate(contract.date)}`)
                        .join(", ")
                    : "Не создан"}
                </dd>
              </div>
              <div>
                <dt>Шаблон</dt>
                <dd>{template ? `${template.name}, версия ${template.version}` : "Не выбран"}</dd>
              </div>
            </dl>
            <section className="side-versions">
              <h3>Версии файла{versions.length > 0 && <b>{versions.length}</b>}</h3>
              {versions.length === 0 ? (
                <p className="form-notice">
                  Файл ещё не сформирован. Кнопка «Сформировать КП» — вверху окна.
                </p>
              ) : (
                <p className="form-notice">
                  Каждое формирование сохраняет новую версию; прежние не меняются.
                </p>
              )}
              <div className="version-list">
                {versions.map((file) => (
                  <div className="version-row" key={file.id}>
                    <div>
                      <strong>Версия {file.version}</strong>
                      {file === latest ? " · последняя" : ""}
                      <small>
                        {stamp(file.created_at)}
                        {author(file.created_by) ? ` · ${author(file.created_by)}` : ""}
                      </small>
                      <small>
                        {file.file_name} · шаблон «{file.template_name}», версия{" "}
                        {file.template_version}
                      </small>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={files.pending}
                      onClick={() => files.download.mutate(file.id)}
                    >
                      <Download />
                      DOCX
                    </Button>
                  </div>
                ))}
              </div>
            </section>
          </aside>
        </div>
        {preview && (
          <DocumentPreviewDialog
            title={`КП № ${proposal.number} от ${fullDate(proposal.date)}`}
            documentId={proposal.id}
            {...(template ? { templateId: template.id } : {})}
            stamp={proposal.updated_at}
            fallback={plain}
            onClose={() => setPreview(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
