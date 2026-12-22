const tz = 'Asia/Dhaka';
const day = new Intl.DateTimeFormat('en-CA', { timeZone: tz });
const clock = new Intl.DateTimeFormat('bn-BD', { timeZone: tz, hour: 'numeric', minute: '2-digit', hour12: true });
const date = new Intl.DateTimeFormat('bn-BD', { timeZone: tz, day: 'numeric', month: 'short' });
const dateYear = new Intl.DateTimeFormat('bn-BD', { timeZone: tz, day: 'numeric', month: 'short', year: 'numeric' });

export const dayKey = (iso: string | Date) => day.format(typeof iso === 'string' ? new Date(iso) : iso);
export const clockTime = (iso: string) => clock.format(new Date(iso));

/** "আজ", "গতকাল", else the date (Dhaka time). */
export function dayLabel(iso: string) {
  const key = dayKey(iso);
  const now = new Date();
  if (key === dayKey(now)) return 'আজ';
  if (key === dayKey(new Date(now.getTime() - 86_400_000))) return 'গতকাল';
  return (key.slice(0, 4) === dayKey(now).slice(0, 4) ? date : dateYear).format(new Date(iso));
}

/** Inbox time: clock today, "গতকাল", else the date. */
export function listTime(iso: string) {
  const label = dayLabel(iso);
  return label === 'আজ' ? clockTime(iso) : label;
}
