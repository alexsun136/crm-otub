import { useEffect, useRef, useState } from "react";
import { CalendarDays } from "lucide-react";
import { ru } from "react-day-picker/locale";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { todayDate } from "@/lib/crm-rules";
import {
  dateProblem,
  dateToIso,
  formatRuDate,
  isoToDate,
  maskDate,
  parseRuDate,
} from "@/lib/dates";

const monthName = (date: Date) => {
  const name = date.toLocaleString("ru-RU", { month: "long" });
  return name.charAt(0).toUpperCase() + name.slice(1);
};

/**
 * The one date control of the CRM: typed as ДД.ММ.ГГГГ or picked in a calendar, reported as ГГГГ-ММ-ДД ('' when empty).
 * `future={false}` forbids dates after today (birth date, passport issue date).
 */
export function DateField({
  value,
  onChange,
  name,
  id,
  required = false,
  future = true,
  disabled = false,
}: {
  value: string;
  onChange: (value: string) => void;
  name?: string;
  id?: string;
  required?: boolean;
  future?: boolean;
  disabled?: boolean;
}) {
  const [text, setText] = useState(() => formatRuDate(value));
  const [seen, setSeen] = useState(value);
  const [open, setOpen] = useState(false);
  const [left, setLeft] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  // The value changed from outside (form reset, another record): show it unless it is what the user has just typed.
  if (value !== seen) {
    setSeen(value);
    if ((parseRuDate(text) ?? "") !== value) setText(formatRuDate(value));
  }
  const today = todayDate();
  const problem = dateProblem(text, { today, future });
  const shown = problem && (left || text.length === 10) ? problem : "";
  useEffect(() => {
    input.current?.setCustomValidity(problem);
  }, [problem]);
  const type = (raw: string) => {
    const next = maskDate(raw);
    setText(next);
    const parsed = dateProblem(next, { today, future }) ? "" : (parseRuDate(next) ?? "");
    if (parsed !== value) onChange(parsed);
  };
  const pick = (next: string) => {
    setText(formatRuDate(next));
    setLeft(false);
    if (next !== value) onChange(next);
    setOpen(false);
  };
  const todayAsDate = isoToDate(today) ?? new Date();
  const selected = isoToDate(value);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <span className="date-field">
          <input
            ref={input}
            id={id}
            name={name}
            className="field-input"
            type="text"
            inputMode="numeric"
            autoComplete="off"
            placeholder="ДД.ММ.ГГГГ"
            maxLength={10}
            required={required}
            disabled={disabled}
            aria-invalid={shown ? true : undefined}
            value={text}
            onChange={(event) => type(event.target.value)}
            onBlur={() => setLeft(true)}
            onInvalid={(event) => {
              setLeft(true);
              event.currentTarget.closest("details:not([open])")?.setAttribute("open", "");
            }}
          />
          <PopoverTrigger asChild>
            <button
              type="button"
              className="date-field-button"
              disabled={disabled}
              aria-label="Открыть календарь"
              title="Открыть календарь"
            >
              <CalendarDays size={16} aria-hidden="true" />
            </button>
          </PopoverTrigger>
        </span>
      </PopoverAnchor>
      {shown && (
        <small className="field-hint error" role="alert">
          {shown}
        </small>
      )}
      <PopoverContent align="start" className="date-popover">
        <Calendar
          mode="single"
          locale={ru}
          captionLayout="dropdown"
          selected={selected}
          defaultMonth={selected ?? todayAsDate}
          today={todayAsDate}
          startMonth={new Date(1920, 0)}
          endMonth={future ? new Date(todayAsDate.getFullYear() + 10, 11) : todayAsDate}
          {...(future ? {} : { disabled: { after: todayAsDate } })}
          onSelect={(date) => {
            if (date) pick(dateToIso(date));
            else setOpen(false);
          }}
          formatters={{ formatMonthDropdown: monthName }}
          className="date-calendar pointer-events-auto"
          classNames={{ root: "w-full", today: "date-today", outside: "date-outside" }}
        />
        <div className="date-popover-footer">
          <button type="button" onClick={() => pick(today)}>
            Сегодня
          </button>
          <button type="button" disabled={required || !text} onClick={() => pick("")}>
            Очистить
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
