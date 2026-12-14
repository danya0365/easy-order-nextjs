/**
 * Helpers for `datetime-local` inputs, which carry Bangkok wall time without an
 * offset. The app is single-locale `th`, so we always reinterpret/format in
 * UTC+7 rather than relying on the server's local timezone.
 */

/** `datetime-local` value (Bangkok wall time) → ISO instant, or null if empty. */
export function bangkokLocalToIso(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  // Safari may omit seconds; normalise to `YYYY-MM-DDTHH:mm:ss`.
  const withSeconds = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)
    ? `${value}:00`
    : value;
  const date = new Date(`${withSeconds}+07:00`);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** ISO instant → `datetime-local` value in Bangkok wall time ("" when null). */
export function isoToBangkokLocal(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Date(date.getTime() + 7 * 3600_000).toISOString().slice(0, 16);
}
