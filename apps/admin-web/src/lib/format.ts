import { parseTaka, taka } from '@opurnota/shared-core';

export { parseTaka, taka };

const dhakaDateTime = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Dhaka',
});

/** All admin times are shown in Dhaka time. */
export function dhakaTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '—' : dhakaDateTime.format(date);
}

/** Paisa to a plain taka string for inputs (e.g. 1250 -> "12.50"). */
export function paisaToInput(paisa: number): string {
  return (paisa / 100).toFixed(paisa % 100 === 0 ? 0 : 2);
}

export const ROLE_NAMES = { a: 'Guest', b: 'Listener', admin: 'Admin' } as const;
