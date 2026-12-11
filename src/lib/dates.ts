/**
 * Date helpers shared by the activity editors.
 *
 * `<input type="datetime-local">` expects a `YYYY-MM-DDTHH:mm` string in the
 * browser's local time. These two helpers convert between that wire format
 * and `Date` objects without dragging in a date library.
 */

/** Format a Date as a `datetime-local` input value (local time, no seconds). */
export function formatDateForInput(d: Date): string {
  const pad = (n: number) => n.toString().padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Parse a `datetime-local` input value back into a Date; undefined if invalid. */
export function parseInputDate(value: string | undefined): Date | undefined {
  if (!value) return undefined;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return undefined;
  return d;
}
