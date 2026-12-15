import { type ReactNode } from 'react';
import { formatDate } from '../format';
import { Card, H2, P } from '../ui';

export function LegalReading({ title, version, date, children }: {
  title: string; version: number | null; date: string | null; children: ReactNode;
}) {
  return <Card>
    <H2>{title}</H2>
    <P soft small>{version === null ? 'সংস্করণ প্রকাশিত হয়নি' : 'সংস্করণ ' + version} · {date ? formatDate(date) : 'তারিখ পাওয়া যায়নি'}</P>
    <Card>{children}</Card>
  </Card>;
}

