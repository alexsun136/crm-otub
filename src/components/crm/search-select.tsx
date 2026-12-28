import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { filterOptions, type SearchSelectOption } from "@/lib/search-select";

/**
 * A picker for long lists: the closed control shows the chosen value, and the list is narrowed by
 * typing instead of scrolling through every record. Required fields stay controlled by the form.
 */
export function SearchSelect({
  label,
  name,
  value,
  onChange,
  options,
  required = false,
  disabled = false,
  placeholder = "Не выбрано",
  searchPlaceholder = "Поиск по названию или ИНН",
  emptyText = "Ничего не найдено",
}: {
  label: string;
  name?: string;
  value: string;
  onChange: (value: string) => void;
  options: SearchSelectOption[];
  required?: boolean;
  disabled?: boolean;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const filtered = useMemo(() => filterOptions(options, query), [options, query]);
  // An empty row mirrors the «Не выбрано» option of a plain select; while searching it would only be noise.
  const rows = query.trim() ? filtered : [{ value: "", label: placeholder }, ...options];
  const selected = options.find((option) => option.value === value);
  const activeRow = rows[Math.min(active, rows.length - 1)];
  // Radix не фокусирует содержимое поповера (onOpenAutoFocus отменён), поэтому курсор ставим сами:
  // иначе после открытия фокус остаётся на кнопке и набирать поиск нельзя без лишнего клика.
  const focusSearch = (node: HTMLInputElement | null) => node?.focus();

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActive(
      Math.max(
        0,
        rows.findIndex((row) => row.value === value),
      ),
    );
    // Only a fresh opening resets the search, not every change of the rows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    // Not every environment implements scrollIntoView (jsdom does not), so the highlight is best-effort.
    list.current
      ?.querySelector<HTMLElement>('[data-active="true"]')
      ?.scrollIntoView?.({ block: "nearest" });
  }, [open, active]);

  const choose = (next: string) => {
    onChange(next);
    setOpen(false);
    setQuery("");
  };
  const key = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((current) => Math.min(Math.max(current + step, 0), rows.length - 1));
    } else if (event.key === "Enter") {
      // The list lives in a portal, but Enter must never reach the form and save a half-filled document.
      event.preventDefault();
      if (activeRow) choose(activeRow.value);
    } else if (event.key === "Tab") {
      setOpen(false);
    }
  };

  return (
    <div className="form-field search-select">
      <span id={`${id}-label`}>
        {label}
        {required ? " *" : ""}
      </span>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            data-field={name}
            className="field-input search-select-trigger"
            disabled={disabled}
            aria-haspopup="listbox"
            aria-expanded={open}
            aria-labelledby={`${id}-label`}
            aria-required={required || undefined}
            title={selected?.label ?? placeholder}
          >
            <span className={selected ? "search-select-value" : "search-select-placeholder"}>
              {selected?.label ?? placeholder}
            </span>
            <ChevronDown size={14} aria-hidden="true" />
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          className="search-select-popover"
          onOpenAutoFocus={(event) => event.preventDefault()}
        >
          <div className="search-select-search">
            <Search size={14} aria-hidden="true" />
            <input
              ref={focusSearch}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setActive(0);
              }}
              onKeyDown={key}
              placeholder={searchPlaceholder}
              aria-label={`Поиск: ${label}`}
              aria-controls={`${id}-list`}
              aria-autocomplete="list"
            />
          </div>
          <div
            className="search-select-list"
            ref={list}
            role="listbox"
            id={`${id}-list`}
            aria-labelledby={`${id}-label`}
          >
            {rows.map((row, index) => (
              <button
                key={row.value || "empty"}
                type="button"
                role="option"
                aria-selected={row.value === value}
                data-active={index === Math.min(active, rows.length - 1)}
                className="search-select-option"
                onClick={() => choose(row.value)}
                onMouseEnter={() => setActive(index)}
              >
                <span className="search-select-option-label">{row.label}</span>
                {row.hint && <small className="search-select-option-hint">{row.hint}</small>}
                {row.value === value && row.value !== "" && <Check size={13} aria-hidden="true" />}
              </button>
            ))}
            {!rows.length && <p className="search-select-empty">{emptyText}</p>}
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}
