import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check, LoaderCircle, Pencil, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { changeDirectory, directorySchema, type DirectoryInput } from "@/lib/crm.functions";
import { friendlyError } from "@/lib/crm-rules";
import type { CrmData, DirectoryEntry, DirectoryKind } from "@/lib/crm-types";
import { useCrm } from "./store";

const sections: {
  kind: Exclude<DirectoryKind, "tender_status">;
  title: string;
  description: string;
}[] = [
  {
    kind: "client_status",
    title: "Статусы контрагентов",
    description: "Используются в карточке и списке контрагентов.",
  },
  {
    kind: "deal_stage",
    title: "Этапы сделок",
    description: "Обозначают текущий этап воронки продаж.",
  },
  {
    kind: "task_status",
    title: "Статусы задач",
    description: "Помогают отслеживать выполнение задач.",
  },
  {
    kind: "document_status",
    title: "Статусы коммерческих предложений",
    description: "Применяются к коммерческим предложениям.",
  },
  { kind: "contract_status", title: "Статусы договоров", description: "Применяются к договорам." },
  {
    kind: "client_source",
    title: "Источники клиентов",
    description: "Доступны в поле «Источник обращения» контрагента.",
  },
];

export function DirectorySettings({ data }: { data: CrmData }) {
  const admin = data.roles.some((role) => role.user_id === data.userId && role.role === "admin");
  return (
    <div role="tabpanel" id="settings-directories-panel" aria-labelledby="settings-directories-tab">
      <p className="form-notice mb-5">
        {admin
          ? "Переименование обновит существующие записи. Значения, которые уже используются, удалить нельзя."
          : "Значения используются во всех формах CRM. Редактирование доступно только администратору."}
      </p>
      <div className="settings-grid">
        {sections.map((section) => (
          <DirectoryCard
            key={section.kind}
            {...section}
            entries={data.directories
              .filter((entry) => entry.kind === section.kind)
              .sort((a, b) => a.position - b.position)}
            canEdit={admin}
          />
        ))}
      </div>
    </div>
  );
}

function DirectoryCard({
  title,
  description,
  kind,
  entries,
  canEdit,
}: {
  title: string;
  description: string;
  kind: Exclude<DirectoryKind, "tender_status">;
  entries: DirectoryEntry[];
  canEdit: boolean;
}) {
  const call = useServerFn(changeDirectory);
  const { refresh } = useCrm();
  const [newValue, setNewValue] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const mutation = useMutation({
    mutationFn: (input: DirectoryInput) => call({ data: input }),
    onSuccess: (_result, input) => {
      refresh("core");
      setError("");
      setEditing(null);
      setNewValue("");
      toast.success(
        input.action === "add"
          ? "Значение добавлено"
          : input.action === "rename"
            ? "Значение переименовано"
            : "Значение удалено",
      );
    },
    onError: (reason) => setError(friendlyError(reason)),
  });
  const run = (input: DirectoryInput) => {
    const parsed = directorySchema.safeParse(input);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Проверьте значение");
      return;
    }
    setError("");
    mutation.mutate(parsed.data);
  };
  const remove = (entry: DirectoryEntry) => {
    if (window.confirm(`Удалить значение «${entry.value}» из справочника?`))
      run({ action: "delete", id: entry.id });
  };
  return (
    <section className="settings-section">
      <h2>{title}</h2>
      <p className="mb-4">{description}</p>
      {error && (
        <div className="form-error" role="alert">
          {error}
        </div>
      )}
      <div>
        {entries.map((entry) => (
          <div
            className="flex min-h-10 items-center gap-2 border-b border-border py-2 last:border-b-0"
            key={entry.id}
          >
            {editing === entry.id ? (
              <>
                <input
                  className="field-input min-w-0 flex-1"
                  aria-label={`Новое название для ${entry.value}`}
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  maxLength={120}
                  autoFocus
                  disabled={mutation.isPending}
                />
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  title="Сохранить название"
                  disabled={mutation.isPending}
                  onClick={() => run({ action: "rename", id: entry.id, value: draft })}
                >
                  {mutation.isPending ? (
                    <LoaderCircle className="animate-spin" />
                  ) : (
                    <Check size={15} />
                  )}
                </Button>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  title="Отменить редактирование"
                  disabled={mutation.isPending}
                  onClick={() => {
                    setEditing(null);
                    setError("");
                  }}
                >
                  <X size={15} />
                </Button>
              </>
            ) : (
              <>
                <span className="status-badge neutral">{entry.value}</span>
                {canEdit && (
                  <span className="ml-auto flex shrink-0 gap-1">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      title={`Переименовать ${entry.value}`}
                      disabled={mutation.isPending}
                      onClick={() => {
                        setEditing(entry.id);
                        setDraft(entry.value);
                        setError("");
                      }}
                    >
                      <Pencil size={14} />
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      title={
                        entry.behavior
                          ? "Служебное значение можно только переименовать"
                          : `Удалить ${entry.value}`
                      }
                      disabled={mutation.isPending || entry.behavior !== null}
                      onClick={() => remove(entry)}
                    >
                      <Trash2 size={14} />
                    </Button>
                  </span>
                )}
              </>
            )}
          </div>
        ))}
      </div>
      {canEdit && (
        <form
          className="mt-4 flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            run({ action: "add", kind, value: newValue });
          }}
        >
          <label className="sr-only" htmlFor={`directory-${kind}`}>
            Новое значение: {title}
          </label>
          <input
            id={`directory-${kind}`}
            className="field-input min-w-0 flex-1"
            placeholder="Новое значение"
            value={newValue}
            onChange={(event) => setNewValue(event.target.value)}
            maxLength={120}
            required
            disabled={mutation.isPending}
          />
          <Button type="submit" variant="outline" size="sm" disabled={mutation.isPending}>
            {mutation.isPending ? <LoaderCircle className="animate-spin" /> : <Plus />}Добавить
          </Button>
        </form>
      )}
    </section>
  );
}
