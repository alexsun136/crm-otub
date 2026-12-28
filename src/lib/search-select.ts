export type SearchSelectOption = { value: string; label: string; hint?: string };

const normalize = (text: string) => text.toLocaleLowerCase("ru").trim();

/**
 * Options that contain every word of the query in their name or hint, so «иванов 770» finds
 * Иванова by ИНН and the order of words does not matter.
 */
export function filterOptions(options: SearchSelectOption[], query: string): SearchSelectOption[] {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  if (!words.length) return options;
  return options.filter((option) => {
    const haystack = normalize(`${option.label} ${option.hint ?? ""}`);
    return words.every((word) => haystack.includes(word));
  });
}
