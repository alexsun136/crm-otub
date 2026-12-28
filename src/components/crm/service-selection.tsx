import { useMemo, useState } from "react";
import { Search, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import type { Line, Service, ServiceDirection } from "@/lib/crm-types";
import { directionLabel, money, orderedDirections, selectableServices } from "@/lib/crm-rules";
import { addedServiceIds, appendServices, branchIds } from "@/lib/service-selection";

export function ServiceSelection({
  directions,
  services,
  items,
  onAdd,
  onClose,
}: {
  directions: ServiceDirection[];
  services: Service[];
  items: Line[];
  onAdd: (services: Service[]) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [direction, setDirection] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [onlySelected, setOnlySelected] = useState(false);
  const available = useMemo(() => selectableServices(directions, services), [directions, services]);
  const added = addedServiceIds(available, items);
  const branches = useMemo(
    () => new Map(directions.map((d) => [d.id, branchIds(directions, d.id)])),
    [directions],
  );
  const ordered = orderedDirections(directions).filter((d) =>
    available.some((s) => branches.get(d.id)?.has(s.direction_id)),
  );
  const visible = available.filter(
    (s) =>
      (!direction || branches.get(direction)?.has(s.direction_id)) &&
      s.name.toLocaleLowerCase("ru").includes(query.trim().toLocaleLowerCase("ru")) &&
      (!onlySelected || selected.has(s.id)),
  );
  const pending = available.filter((s) => selected.has(s.id) && !added.has(s.id));
  const tooMany = appendServices(items, pending, false).length > 100;
  const toggle = (ids: string[], checked: boolean) =>
    setSelected((current) => {
      const next = new Set(current);
      for (const id of ids)
        if (!added.has(id)) {
          if (checked) next.add(id);
          else next.delete(id);
        }
      return next;
    });
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="service-selection-dialog">
        <DialogTitle>Выбор услуг</DialogTitle>
        <DialogDescription>
          Отметьте услуги или целое направление вместе с поднаправлениями. В документ попадут
          наименования и цены из справочника.
        </DialogDescription>
        <div className="service-selection-search">
          <Search size={18} />
          <input
            className="field-input"
            aria-label="Поиск услуг по названию"
            placeholder="Поиск услуг по названию"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <div className="service-selection-body">
          <aside className="service-selection-directions" aria-label="Направления услуг">
            <Button
              type="button"
              variant="ghost"
              aria-pressed={!direction}
              onClick={() => setDirection("")}
            >
              Все направления
            </Button>
            {ordered.map((d) => {
              const group = available.filter((s) => branches.get(d.id)?.has(s.direction_id));
              const editable = group.filter((s) => !added.has(s.id));
              const count = group.filter((s) => selected.has(s.id) || added.has(s.id)).length;
              return (
                <div
                  key={d.id}
                  className={`service-selection-direction ${d.parent_id ? "child" : ""}`}
                >
                  <Checkbox
                    aria-label={`Выбрать направление ${d.name}`}
                    disabled={!editable.length}
                    checked={count === group.length ? true : count ? "indeterminate" : false}
                    onCheckedChange={(checked) =>
                      toggle(
                        editable.map((s) => s.id),
                        checked === true,
                      )
                    }
                  />
                  <button
                    type="button"
                    className="service-selection-filter"
                    aria-pressed={direction === d.id}
                    onClick={() => setDirection(d.id)}
                  >
                    {d.name}
                    <small>
                      {count} / {group.length}
                    </small>
                  </button>
                </div>
              );
            })}
          </aside>
          <section className="service-selection-results" aria-label="Список услуг">
            <div className="service-selection-tools">
              <span>Найдено: {visible.length}</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!visible.some((s) => !added.has(s.id) && !selected.has(s.id))}
                onClick={() =>
                  toggle(
                    visible.map((s) => s.id),
                    true,
                  )
                }
              >
                Выбрать все найденные
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-pressed={onlySelected}
                onClick={() => setOnlySelected(!onlySelected)}
              >
                Только выбранные
              </Button>
            </div>
            <div className="service-selection-list">
              {visible.map((s) => (
                <label key={s.id} className="service-selection-row">
                  <Checkbox
                    aria-label={`Выбрать услугу ${s.name}`}
                    disabled={added.has(s.id)}
                    checked={added.has(s.id) || selected.has(s.id)}
                    onCheckedChange={(checked) => toggle([s.id], checked === true)}
                  />
                  <span>
                    <strong>{s.name}</strong>
                    <small>
                      {directionLabel(directions, s.direction_id)}
                      {s.hours ? ` · ${s.hours} ч.` : ""}
                      {added.has(s.id) ? " · Уже в документе" : ""}
                    </small>
                  </span>
                  <b>{money(s.price)}</b>
                </label>
              ))}
              {!visible.length && (
                <p className="form-notice">Услуги не найдены. Измените поиск или направление.</p>
              )}
            </div>
          </section>
        </div>
        {tooMany && (
          <p className="form-error" role="alert">
            В документе может быть не больше 100 позиций. Снимите часть галочек.
          </p>
        )}
        <div className="service-selection-footer">
          <span role="status">Выбрано: {pending.length}</span>
          <Button
            type="button"
            variant="ghost"
            disabled={!selected.size}
            onClick={() => setSelected(new Set())}
          >
            Снять выбор
          </Button>
          <Button type="button" variant="outline" onClick={onClose}>
            Отмена
          </Button>
          <Button
            type="button"
            disabled={!pending.length || tooMany}
            onClick={() => {
              onAdd(pending);
              onClose();
            }}
          >
            <Plus />
            Добавить в документ ({pending.length})
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
