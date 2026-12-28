import { useState, type ChangeEvent, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ChevronLeft,
  ChevronRight,
  LoaderCircle,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { catalogSchema, changeCatalog, type CatalogInput } from "@/lib/crm.functions";
import {
  catalogStatusNames,
  characteristicSchema,
  directionLabel,
  friendlyError,
  issuedDocumentOptions,
  money,
  openDirectionIds,
  orderedDirections,
} from "@/lib/crm-rules";
import { importColumns, parseServiceImport, type ServiceImportResult } from "@/lib/service-import";
import { readSheet } from "@/lib/xlsx";
import type { Characteristic, CrmData, Service, ServiceDirection } from "@/lib/crm-types";
import { useCrm } from "./store";

const pageSize = 15;
const fullDate = (value: string) =>
  new Date(value).toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" });
const statusName = (status: string) =>
  status === "archived" ? catalogStatusNames.archived : catalogStatusNames.active;
const parseCharacteristics = (value: unknown): Characteristic[] => {
  const parsed = characteristicSchema.array().safeParse(value);
  return parsed.success ? parsed.data : [];
};

type DirectionForm = { direction?: ServiceDirection; parentId?: string };
type ServiceForm = { service?: Service; directionId: string };

function useCatalogChange(onDone: () => void) {
  const call = useServerFn(changeCatalog);
  const { refresh } = useCrm();
  const [error, setError] = useState("");
  const mutation = useMutation({
    mutationFn: (input: CatalogInput) => call({ data: input }),
    onSuccess: (_result, input) => {
      refresh("core");
      setError("");
      toast.success(
        input.action === "service_import"
          ? `Загружено услуг: ${input.services.length}`
          : input.action.endsWith("delete")
            ? "Запись удалена"
            : "Изменения сохранены",
      );
      onDone();
    },
    onError: (reason) => {
      const message = friendlyError(reason);
      setError(message);
      toast.error(message);
    },
  });
  const run = (input: CatalogInput) => {
    const parsed = catalogSchema.safeParse(input);
    if (!parsed.success) {
      setError(parsed.error.issues.map((issue) => issue.message).join("; "));
      return;
    }
    setError("");
    mutation.mutate(input);
  };
  return { run, error, pending: mutation.isPending };
}

export function ServiceSettings({ data }: { data: CrmData }) {
  const admin = data.roles.some((role) => role.user_id === data.userId && role.role === "admin");
  const [selected, setSelected] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [directionForm, setDirectionForm] = useState<DirectionForm | null>(null);
  const [serviceForm, setServiceForm] = useState<ServiceForm | null>(null);
  const [importing, setImporting] = useState(false);
  const directions = orderedDirections(data.serviceDirections);
  const current = directions.find((direction) => direction.id === selected);
  const remove = useCatalogChange(() => undefined);
  const query = search.trim().toLowerCase();
  // A main direction shows its own services together with the services of its sub-directions.
  const scopeOf = (id: string) =>
    new Set([
      id,
      ...directions
        .filter((direction) => direction.parent_id === id)
        .map((direction) => direction.id),
    ]);
  const scope = current ? scopeOf(current.id) : null;
  const showDirection = !scope || scope.size > 1;
  const filtered = data.services.filter(
    (service) =>
      (!scope || scope.has(service.direction_id)) && service.name.toLowerCase().includes(query),
  );
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const shownPage = Math.min(page, pages);
  const rows = filtered.slice((shownPage - 1) * pageSize, shownPage * pageSize);
  const directionName = (id: string) =>
    current
      ? (directions.find((direction) => direction.id === id)?.name ?? "—")
      : directionLabel(directions, id);
  const countOf = (id: string) => {
    const ids = scopeOf(id);
    return data.services.filter((service) => ids.has(service.direction_id)).length;
  };
  const pick = (id: string) => {
    setSelected(id);
    setPage(1);
  };
  const open = openDirectionIds(directions);
  const newServiceDirection =
    current && open.has(current.id)
      ? current.id
      : (directions.find((direction) => open.has(direction.id))?.id ?? "");
  const removeDirection = (direction: ServiceDirection) => {
    if (window.confirm(`Удалить направление «${direction.name}»?`)) {
      remove.run({ action: "direction_delete", id: direction.id });
      if (countOf(direction.id) === 0) pick("");
    }
  };
  const removeService = (service: Service) => {
    if (
      window.confirm(
        `Удалить услугу «${service.name}»? В ранее созданных документах она сохранится.`,
      )
    )
      remove.run({ action: "service_delete", id: service.id });
  };
  return (
    <div role="tabpanel" id="settings-services-panel" aria-labelledby="settings-services-tab">
      <p className="form-notice mb-5">
        {admin
          ? "Услуги из справочника подставляются в предложения и договоры. Изменения не затрагивают уже созданные документы."
          : "Услуги подставляются в предложения и договоры. Редактирование справочника доступно только администратору."}
      </p>
      <div className="services-layout">
        <aside className="services-directions" aria-label="Направления услуг">
          <h2>Направления</h2>
          <button
            type="button"
            className={`direction-item ${selected === "" ? "selected" : ""}`}
            aria-pressed={selected === ""}
            onClick={() => pick("")}
          >
            <span>Все направления</span>
            <b>{data.services.length}</b>
          </button>
          {directions.map((direction) => (
            <button
              type="button"
              key={direction.id}
              className={`direction-item ${direction.parent_id ? "child" : ""} ${selected === direction.id ? "selected" : ""}`}
              aria-pressed={selected === direction.id}
              onClick={() => pick(direction.id)}
            >
              <span>
                {direction.name}
                {direction.status === "archived" && <em> · в архиве</em>}
              </span>
              <b>{countOf(direction.id)}</b>
            </button>
          ))}
          {directions.length === 0 && (
            <p className="text-xs text-muted-foreground">Направлений пока нет.</p>
          )}
          {admin && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-3 w-full"
              onClick={() =>
                setDirectionForm({ parentId: current ? (current.parent_id ?? current.id) : "" })
              }
            >
              <Plus />
              Добавить направление
            </Button>
          )}
        </aside>
        <div className="min-w-0">
          {current && (
            <section className="direction-card" aria-label={`Направление ${current.name}`}>
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                <div className="min-w-0">
                  <h2 className="truncate">{directionLabel(directions, current.id)}</h2>
                  <p>{current.description || "Описание не заполнено."}</p>
                </div>
                {admin && (
                  <span className="flex shrink-0 gap-1">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      title="Изменить направление"
                      onClick={() => setDirectionForm({ direction: current })}
                    >
                      <Pencil size={14} />
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      title="Удалить направление"
                      disabled={remove.pending}
                      onClick={() => removeDirection(current)}
                    >
                      <Trash2 size={14} />
                    </Button>
                  </span>
                )}
              </div>
              <dl>
                <div>
                  <dt>ID</dt>
                  <dd>№ {current.number}</dd>
                </div>
                <div>
                  <dt>Вид услуг</dt>
                  <dd>{current.training ? "Обучение" : "Другие услуги"}</dd>
                </div>
                <div>
                  <dt>Статус</dt>
                  <dd>{statusName(current.status)}</dd>
                </div>
                <div>
                  <dt>Создано</dt>
                  <dd>{fullDate(current.created_at)}</dd>
                </div>
                <div>
                  <dt>Изменено</dt>
                  <dd>{fullDate(current.updated_at)}</dd>
                </div>
              </dl>
            </section>
          )}
          {remove.error && (
            <div className="form-error mb-4" role="alert">
              {remove.error}
            </div>
          )}
          <div className="toolbar">
            <div className="search-box">
              <Search />
              <input
                className="field-input"
                aria-label="Поиск услуг по названию"
                placeholder="Поиск услуг по названию"
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setPage(1);
                }}
              />
            </div>
            {admin && (
              <span className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" onClick={() => setImporting(true)}>
                  <Upload />
                  Импорт из Excel
                </Button>
                <Button
                  type="button"
                  disabled={!newServiceDirection}
                  title={newServiceDirection ? undefined : "Сначала добавьте активное направление"}
                  onClick={() => setServiceForm({ directionId: newServiceDirection })}
                >
                  <Plus />
                  Добавить услугу
                </Button>
              </span>
            )}
          </div>
          {rows.length === 0 ? (
            <div className="empty-state">
              <strong>Услуг пока нет</strong>
              <p>
                {query
                  ? "По вашему запросу ничего не найдено."
                  : admin
                    ? "Добавьте первую услугу в это направление."
                    : "Администратор ещё не добавил услуги."}
              </p>
            </div>
          ) : (
            <div className="table-wrap">
              <table className="crm-table services-table">
                <thead>
                  <tr>
                    <th>Название</th>
                    {showDirection && <th>Направление</th>}
                    <th>Цена</th>
                    <th>Ед. измерения</th>
                    <th>Часы</th>
                    {admin && (
                      <th>
                        <span className="sr-only">Действия</span>
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((service) => (
                    <tr key={service.id}>
                      <td className="service-name">
                        <button
                          type="button"
                          title={service.name}
                          onClick={() =>
                            setServiceForm({ service, directionId: service.direction_id })
                          }
                        >
                          {service.name}
                        </button>
                        {service.status === "archived" && (
                          <span className="status-badge neutral mt-1">
                            {statusName(service.status)}
                          </span>
                        )}
                      </td>
                      {showDirection && <td>{directionName(service.direction_id)}</td>}
                      <td>{money(service.price)}</td>
                      <td>{service.unit}</td>
                      <td>{service.hours ?? "—"}</td>
                      {admin && (
                        <td>
                          <span className="flex gap-1">
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              title={`Изменить услугу ${service.name}`}
                              onClick={() =>
                                setServiceForm({ service, directionId: service.direction_id })
                              }
                            >
                              <Pencil size={14} />
                            </Button>
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              title={`Удалить услугу ${service.name}`}
                              disabled={remove.pending}
                              onClick={() => removeService(service)}
                            >
                              <Trash2 size={14} />
                            </Button>
                          </span>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="mt-4 flex items-center justify-between gap-3 text-xs text-muted-foreground">
            <span>Всего: {filtered.length}</span>
            {pages > 1 && (
              <span className="flex items-center gap-2">
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  title="Предыдущая страница"
                  disabled={shownPage === 1}
                  onClick={() => setPage(shownPage - 1)}
                >
                  <ChevronLeft size={15} />
                </Button>
                {shownPage} из {pages}
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  title="Следующая страница"
                  disabled={shownPage === pages}
                  onClick={() => setPage(shownPage + 1)}
                >
                  <ChevronRight size={15} />
                </Button>
              </span>
            )}
          </div>
        </div>
      </div>
      <Dialog
        open={!!directionForm}
        onOpenChange={(open) => {
          if (!open) setDirectionForm(null);
        }}
      >
        <DialogContent className="form-dialog">
          {directionForm && (
            <DirectionDialog
              key={directionForm.direction?.id ?? "new"}
              form={directionForm}
              directions={directions}
              onClose={() => setDirectionForm(null)}
            />
          )}
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!serviceForm}
        onOpenChange={(open) => {
          if (!open) setServiceForm(null);
        }}
      >
        <DialogContent className="form-dialog">
          {serviceForm && (
            <ServiceDialog
              key={serviceForm.service?.id ?? "new"}
              form={serviceForm}
              directions={directions}
              canEdit={admin}
              onClose={() => setServiceForm(null)}
            />
          )}
        </DialogContent>
      </Dialog>
      <Dialog open={importing} onOpenChange={setImporting}>
        <DialogContent className="form-dialog">
          {importing && (
            <ImportDialog
              directions={directions}
              services={data.services}
              onClose={() => setImporting(false)}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function DirectionDialog({
  form,
  directions,
  onClose,
}: {
  form: DirectionForm;
  directions: ServiceDirection[];
  onClose: () => void;
}) {
  const existing = form.direction;
  const change = useCatalogChange(onClose);
  const [name, setName] = useState(existing?.name ?? "");
  const [description, setDescription] = useState(existing?.description ?? "");
  const [status, setStatus] = useState(existing?.status === "archived" ? "archived" : "active");
  const [parentId, setParentId] = useState(
    existing ? (existing.parent_id ?? "") : (form.parentId ?? ""),
  );
  const roots = directions.filter(
    (direction) => !direction.parent_id && direction.id !== existing?.id,
  );
  const hasChildren =
    !!existing && directions.some((direction) => direction.parent_id === existing.id);
  const training = parentId
    ? !!roots.find((direction) => direction.id === parentId)?.training
    : !!existing?.training;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    change.run({
      action: "direction_save",
      direction: {
        ...(existing ? { id: existing.id } : {}),
        name,
        description,
        status: status === "archived" ? "archived" : "active",
        parent_id: parentId || null,
      },
    });
  };
  return (
    <>
      <DialogTitle>{existing ? "Направление услуг" : "Новое направление"}</DialogTitle>
      <DialogDescription>Направление объединяет несколько видов услуг.</DialogDescription>
      <form onSubmit={submit}>
        {change.error && (
          <div className="form-error" role="alert">
            {change.error}
          </div>
        )}
        <div className="form-grid">
          <label className="form-field full">
            Название *
            <input
              className="field-input"
              value={name}
              onChange={(event) => setName(event.target.value)}
              required
              maxLength={120}
              placeholder="Например, «Пожарная безопасность»"
            />
          </label>
          <label className="form-field full">
            Входит в направление
            <select
              className="field-input"
              value={parentId}
              onChange={(event) => setParentId(event.target.value)}
              disabled={hasChildren}
            >
              <option value="">Нет, это основное направление</option>
              {roots.map((direction) => (
                <option key={direction.id} value={direction.id}>
                  {direction.name}
                </option>
              ))}
            </select>
            <span className="field-hint">
              {hasChildren
                ? "У направления есть поднаправления, поэтому вложить его в другое нельзя."
                : training
                  ? "Услуги этого направления — обучение: с часами и выдаваемым документом."
                  : "Услуги этого направления оформляются без часов и выдаваемого документа."}
            </span>
          </label>
          <label className="form-field full">
            Описание
            <textarea
              className="field-input"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              maxLength={1000}
              placeholder="Какие услуги входят в направление"
            />
          </label>
          <label className="form-field">
            Статус
            <select
              className="field-input"
              value={status}
              onChange={(event) => setStatus(event.target.value)}
            >
              <option value="active">{catalogStatusNames.active}</option>
              <option value="archived">{catalogStatusNames.archived}</option>
            </select>
          </label>
          {existing && (
            <div className="form-field">
              <span>ID</span>
              <span className="font-normal text-muted-foreground">
                № {existing.number} · создано {fullDate(existing.created_at)} · изменено{" "}
                {fullDate(existing.updated_at)}
              </span>
            </div>
          )}
        </div>
        <div className="form-footer">
          <Button type="button" variant="outline" onClick={onClose}>
            Отмена
          </Button>
          <Button type="submit" disabled={change.pending}>
            {change.pending && <LoaderCircle className="animate-spin" />}Сохранить
          </Button>
        </div>
      </form>
    </>
  );
}

function ServiceDialog({
  form,
  directions,
  canEdit,
  onClose,
}: {
  form: ServiceForm;
  directions: ServiceDirection[];
  canEdit: boolean;
  onClose: () => void;
}) {
  const existing = form.service;
  const change = useCatalogChange(onClose);
  const [directionId, setDirectionId] = useState(form.directionId);
  const [name, setName] = useState(existing?.name ?? "");
  const [description, setDescription] = useState(existing?.description ?? "");
  const [price, setPrice] = useState(existing ? String(existing.price) : "");
  const [currency, setCurrency] = useState(existing?.currency ?? "Рубль");
  const isTraining = (id: string) =>
    !!directions.find((direction) => direction.id === id)?.training;
  const [unit, setUnit] = useState(
    existing?.unit ?? (isTraining(form.directionId) ? "Человек" : "Услуга"),
  );
  // Hours and the issued document belong only to «Обучение» and its sub-directions.
  const kind = isTraining(directionId) ? ("training" as const) : ("other" as const);
  const [hours, setHours] = useState(existing?.hours ? String(existing.hours) : "");
  const [issued, setIssued] = useState<string[]>(existing?.issued_documents ?? []);
  const [characteristics, setCharacteristics] = useState<Characteristic[]>(() =>
    parseCharacteristics(existing?.characteristics),
  );
  const [status, setStatus] = useState(existing?.status === "archived" ? "archived" : "active");
  // An archived direction stays visible on the cards that already use it, but cannot be picked for another service.
  const open = openDirectionIds(directions);
  const options = directions.filter(
    (direction) => open.has(direction.id) || direction.id === existing?.direction_id,
  );
  const switchDirection = (next: string) => {
    setDirectionId(next);
    if (unit === "Человек" || unit === "Услуга" || unit === "")
      setUnit(isTraining(next) ? "Человек" : "Услуга");
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const base = {
      ...(existing ? { id: existing.id } : {}),
      direction_id: directionId,
      name,
      description,
      price,
      currency,
      unit,
      characteristics,
      status: status === "archived" ? ("archived" as const) : ("active" as const),
    };
    change.run({
      action: "service_save",
      service:
        kind === "training"
          ? {
              kind,
              ...base,
              hours,
              issued_documents: issued as (typeof issuedDocumentOptions)[number][],
            }
          : { kind, ...base },
    });
  };
  return (
    <>
      <DialogTitle>{existing ? "Карточка услуги" : "Новая услуга"}</DialogTitle>
      <DialogDescription>
        {existing
          ? `ID № ${existing.number} · изменено ${fullDate(existing.updated_at)}`
          : "Услугу можно будет добавить в предложение или договор."}
      </DialogDescription>
      <form onSubmit={submit}>
        {change.error && (
          <div className="form-error" role="alert">
            {change.error}
          </div>
        )}
        <fieldset disabled={!canEdit} className="form-grid min-w-0">
          <label className="form-field full">
            Направление *
            <select
              className="field-input"
              value={directionId}
              onChange={(event) => switchDirection(event.target.value)}
              required
            >
              <option value="">Не выбрано</option>
              {options.map((direction) => (
                <option key={direction.id} value={direction.id}>
                  {directionLabel(directions, direction.id)}
                  {open.has(direction.id) ? "" : " (в архиве)"}
                </option>
              ))}
            </select>
            <span className="field-hint">
              {kind === "training"
                ? "Обучение: указываются часы и выдаваемый документ."
                : "Часы и выдаваемый документ указываются только для направления «Обучение»."}
            </span>
          </label>
          <label className="form-field full">
            Название *
            <input
              className="field-input"
              value={name}
              onChange={(event) => setName(event.target.value)}
              required
              maxLength={1000}
            />
          </label>
          <label className="form-field full">
            Описание
            <textarea
              className="field-input"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              maxLength={3000}
              placeholder="Содержание и результат услуги"
            />
          </label>
          <label className="form-field">
            {kind === "training" ? "Базовая цена за 1 слушателя *" : "Базовая цена *"}
            <input
              className="field-input"
              type="number"
              min={0}
              step="0.01"
              value={price}
              onChange={(event) => setPrice(event.target.value)}
              required
            />
          </label>
          <label className="form-field">
            Валюта *
            <input
              className="field-input"
              value={currency}
              onChange={(event) => setCurrency(event.target.value)}
              required
              maxLength={40}
            />
          </label>
          <label className="form-field">
            Единица измерения
            <input
              className="field-input"
              value={unit}
              onChange={(event) => setUnit(event.target.value)}
              maxLength={40}
            />
          </label>
          {kind === "training" && (
            <label className="form-field">
              Кол-во часов *
              <input
                className="field-input"
                type="number"
                min={1}
                step={1}
                value={hours}
                onChange={(event) => setHours(event.target.value)}
                required
              />
            </label>
          )}
          {kind === "training" && (
            <div className="form-field full" role="group" aria-label="Выдаваемый документ">
              <span>
                Выдаваемый документ *{" "}
                <span className="font-normal text-muted-foreground">(можно выбрать несколько)</span>
              </span>
              <div className="check-list">
                {issuedDocumentOptions.map((option) => (
                  <label key={option}>
                    <input
                      type="checkbox"
                      checked={issued.includes(option)}
                      onChange={(event) =>
                        setIssued(
                          event.target.checked
                            ? [...issued, option]
                            : issued.filter((item) => item !== option),
                        )
                      }
                    />
                    {option}
                  </label>
                ))}
              </div>
            </div>
          )}
          <label className="form-field">
            Статус
            <select
              className="field-input"
              value={status}
              onChange={(event) => setStatus(event.target.value)}
            >
              <option value="active">{catalogStatusNames.active}</option>
              <option value="archived">{catalogStatusNames.archived}</option>
            </select>
          </label>
          <div className="form-subtitle">Характеристики</div>
          <div className="form-field full">
            {characteristics.length === 0 && (
              <span className="font-normal text-muted-foreground">Характеристик пока нет.</span>
            )}
            {characteristics.map((item, index) => (
              <div className="characteristic-row" key={index}>
                <input
                  className="field-input"
                  aria-label={`Название характеристики ${index + 1}`}
                  placeholder="Название, например «Форма обучения»"
                  value={item.name}
                  required
                  maxLength={120}
                  onChange={(event) =>
                    setCharacteristics(
                      characteristics.map((row, i) =>
                        i === index ? { ...row, name: event.target.value } : row,
                      ),
                    )
                  }
                />
                <input
                  className="field-input"
                  aria-label={`Значение характеристики ${index + 1}`}
                  placeholder="Значение"
                  value={item.value}
                  maxLength={500}
                  onChange={(event) =>
                    setCharacteristics(
                      characteristics.map((row, i) =>
                        i === index ? { ...row, value: event.target.value } : row,
                      ),
                    )
                  }
                />
                {canEdit && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    title={`Удалить характеристику ${index + 1}`}
                    onClick={() =>
                      setCharacteristics(characteristics.filter((_, i) => i !== index))
                    }
                  >
                    <Trash2 size={14} />
                  </Button>
                )}
              </div>
            ))}
            {canEdit && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-2 self-start"
                onClick={() => setCharacteristics([...characteristics, { name: "", value: "" }])}
              >
                <Plus />
                Добавить характеристику
              </Button>
            )}
          </div>
        </fieldset>
        <div className="form-footer">
          <Button type="button" variant="outline" onClick={onClose}>
            {canEdit ? "Отмена" : "Закрыть"}
          </Button>
          {canEdit && (
            <Button type="submit" disabled={change.pending}>
              {change.pending && <LoaderCircle className="animate-spin" />}Сохранить
            </Button>
          )}
        </div>
      </form>
    </>
  );
}

function ImportDialog({
  directions,
  services,
  onClose,
}: {
  directions: ServiceDirection[];
  services: Service[];
  onClose: () => void;
}) {
  const change = useCatalogChange(onClose);
  const [result, setResult] = useState<ServiceImportResult | null>(null);
  const [fileError, setFileError] = useState("");
  const pickFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    setResult(null);
    setFileError("");
    if (!file) return;
    if (!/\.xlsx$/i.test(file.name)) {
      setFileError(
        "Нужен файл Excel в формате .xlsx. Старый формат .xls сохраните заново как «Книга Excel (.xlsx)».",
      );
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setFileError("Файл больше 5 МБ. Разделите его на части.");
      return;
    }
    try {
      setResult(
        parseServiceImport(
          readSheet(new Uint8Array(await file.arrayBuffer())),
          directions,
          services,
        ),
      );
    } catch {
      setFileError(
        "Не удалось прочитать файл. Откройте его в Excel и сохраните как «Книга Excel (.xlsx)».",
      );
    }
  };
  const ready = result?.services.length ?? 0;
  const shownErrors = result?.errors.slice(0, 15) ?? [];
  const hiddenErrors = (result?.errors.length ?? 0) - shownErrors.length;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (result && ready > 0) change.run({ action: "service_import", services: result.services });
  };
  return (
    <>
      <DialogTitle>Импорт услуг из Excel</DialogTitle>
      <DialogDescription>
        Каждая строка файла — одна услуга. Первая строка — заголовки столбцов.
      </DialogDescription>
      <form onSubmit={submit}>
        {change.error && (
          <div className="form-error" role="alert">
            {change.error}
          </div>
        )}
        <div className="form-grid">
          <div className="form-notice full">
            <p>
              Столбцы: {importColumns.join(", ")}. Обязательны направление, название и цена; для
              обучения — ещё часы и выдаваемые документы (несколько через точку с запятой).
            </p>
            <p className="mt-2">
              Поднаправление пишется вместе с основным: «Обучение / Пожарная безопасность».
              Направления должны уже быть в справочнике.
            </p>
            <p className="mt-2">
              <a
                className="font-semibold text-primary underline"
                href="/downloads/shablon-uslug.xlsx"
                download="shablon-uslug.xlsx"
              >
                Скачать шаблон
              </a>
            </p>
          </div>
          <label className="form-field full">
            Файл .xlsx *
            <input
              className="field-input"
              type="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={pickFile}
              disabled={change.pending}
            />
          </label>
          {fileError && (
            <div className="form-error full" role="alert">
              {fileError}
            </div>
          )}
          {result && (
            <div className="form-field full" aria-live="polite">
              <span>
                Готово к загрузке: {ready}
                {result.skipped > 0 && (
                  <span className="font-normal text-muted-foreground">
                    {" "}
                    · уже есть в справочнике и пропущено: {result.skipped}
                  </span>
                )}
              </span>
              {result.errors.length > 0 && (
                <>
                  <span className="font-normal text-destructive">
                    Строки с ошибками загружены не будут ({result.errors.length}):
                  </span>
                  <ul className="import-errors">
                    {shownErrors.map((message) => (
                      <li key={message}>{message}</li>
                    ))}
                    {hiddenErrors > 0 && <li>…и ещё {hiddenErrors}</li>}
                  </ul>
                </>
              )}
            </div>
          )}
        </div>
        <div className="form-footer">
          <Button type="button" variant="outline" onClick={onClose}>
            Отмена
          </Button>
          <Button type="submit" disabled={change.pending || ready === 0}>
            {change.pending && <LoaderCircle className="animate-spin" />}
            {ready > 0 ? `Загрузить услуги: ${ready}` : "Загрузить"}
          </Button>
        </div>
      </form>
    </>
  );
}
