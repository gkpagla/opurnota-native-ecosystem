// Pure SMS parsing for bKash / Rocket / Nagad. No Deno or network here so it can be unit-tested.
// Formats below come from real samples (bKash, Rocket, Nagad).
export type Parsed = { method: 'bkash' | 'nagad' | 'rocket'; kind: 'payment' | 'balance'; trx?: string; paisa?: number; sender?: string; tail?: string; balance?: number; timeMs?: number };

const money = (s: string) => Math.round(parseFloat(s.replace(/,/g, '')) * 100);
const MON: Record<string, number> = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };
// Dhaka is UTC+6 all year (no daylight saving).
const dhaka = (y: number, mo: number, d: number, h: number, mi: number, s = 0) => {
  const t = Date.UTC(y, mo - 1, d, h - 6, mi, s);
  return Number.isFinite(t) && mo >= 1 && mo <= 12 && d >= 1 && d <= 31 ? t : undefined;
};
/** O and 0 look alike in IDs: both sides (SMS and what the user types) are compared in this form. */
export const canon = (id: string) => id.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/O/g, '0');

export function parseSms(from: string, text: string): Parsed | null {
  const f = from.trim().toLowerCase(); const t = text.replace(/\s+/g, ' ').trim();
  if (f === 'bkash') {
    const bal = t.match(/^.*Balance\s+Tk\s*([\d,]+(?:\.\d+)?)/i);   // greedy prefix = LAST balance in the text
    // Anchored at both ends. Anything between the number and "Fee" (a sender's Ref) is ignored; the fixed tail decides.
    const pay = t.match(/^You have received Tk\s*([\d,]+(?:\.\d+)?)\s+from\s+\+?(\d{8,15})\b.*\sFee Tk\s*[\d,.]+\.\s*Balance Tk\s*([\d,]+(?:\.\d+)?)\.\s*TrxID\s+([A-Z0-9]{6,20})\s+at\s+(\d{2})\/(\d{2})\/(\d{4})\s+(\d{1,2}):(\d{2})$/i);
    if (pay) return { method: 'bkash', kind: 'payment', paisa: money(pay[1]!), sender: pay[2]!, trx: canon(pay[4]!), balance: money(pay[3]!), timeMs: dhaka(+pay[7]!, +pay[6]!, +pay[5]!, +pay[8]!, +pay[9]!) };
    return bal ? { method: 'bkash', kind: 'balance', balance: money(bal[1]!) } : null;   // sent / cash-out etc: balance only, never a payment
  }
  if (f === '16216' || f === 'rocket') {
    const bal = t.match(/^.*Balance:?\s*Tk\s*([\d,]+(?:\.\d+)?)/i);
    const pay = t.match(/^Tk\s*([\d,]+(?:\.\d+)?)\s+received\s+from\b.*Fee:\s*Tk\s*[\d,.]*,?\s*Your A\/C Balance:\s*Tk\s*([\d,]+(?:\.\d+)?)\s+Txn\s*Id:?\s*(\d{6,20})\s+Date:?\s*(\d{1,2})-([A-Z]{3})-(\d{2})\s+(\d{1,2}):(\d{2}):(\d{2})\s*(am|pm)\.?(?:\s*Download\s+\S+)?$/i);
    if (pay) {
      let h = +pay[7]! % 12; if (pay[10]!.toLowerCase() === 'pm') h += 12;
      const tail = t.match(/^Tk\s*[\d,]+(?:\.\d+)?\s+received\s+from\s+A\/C:?\s*\**\s*(\d{2,4})\b/i)?.[1];   // Rocket shows only the last digits of the sender account
      return { method: 'rocket', kind: 'payment', paisa: money(pay[1]!), tail, trx: canon(pay[3]!), balance: money(pay[2]!), timeMs: dhaka(2000 + +pay[6]!, MON[pay[5]!.toUpperCase()] ?? 0, +pay[4]!, h, +pay[8]!, +pay[9]!) };
    }
    return bal ? { method: 'rocket', kind: 'balance', balance: money(bal[1]!) } : null;  // interest credit, sent, etc.
  }
  if (f === 'nagad') {
    const bal = t.match(/^.*Balance:?\s*Tk\s*([\d,]+(?:\.\d+)?)/i);
    // Ref (typed by the sender, any text or N/A) sits between Sender and TxnID: ignored; greedy + end anchor = real tail wins.
    const pay = t.match(/^Money Received\.?\s*Amount:?\s*Tk\s*([\d,]+(?:\.\d+)?)\s+Sender:?\s*\+?(\d{8,15})\b.*\sTxn\s*ID:?\s*([A-Z0-9]{6,20})\s+Balance:?\s*Tk\s*([\d,]+(?:\.\d+)?)\s+(\d{2})\/(\d{2})\/(\d{4})\s+(\d{1,2}):(\d{2})$/i);
    if (pay) return { method: 'nagad', kind: 'payment', paisa: money(pay[1]!), sender: pay[2]!, trx: canon(pay[3]!), balance: money(pay[4]!), timeMs: dhaka(+pay[7]!, +pay[6]!, +pay[5]!, +pay[8]!, +pay[9]!) };
    return bal ? { method: 'nagad', kind: 'balance', balance: money(bal[1]!) } : null;
  }
  return null;
}

/** Nagad app notification ("রিসিভড মানি" / "টাকার পরিমাণ: 50 টাকা, অ্যাকাউন্ট: 01715-527599"). Only the real Nagad package is accepted. */
export const NAGAD_PKG = 'com.konasl.nagad';
const bn = (t: string) => t.replace(/[০-৯]/g, (c) => String('০১২৩৪৫৬৭৮৯'.indexOf(c)));
export function parseNagadNotif(pkg: string, text: string): { paisa: number; number: string } | null {
  if (pkg.trim() !== NAGAD_PKG) return null;
  const t = bn(text.replace(/\s+/g, ' ')).trim();
  if (!/রিসিভড মানি|received money/i.test(t)) return null;          // only money-in notifications
  const a = t.match(/টাকার পরিমাণ:?\s*([\d,]+(?:\.\d+)?)\s*টাকা/);
  const n = t.match(/অ্যাকাউন্ট:?\s*\+?([\d\- ]{10,18})/);
  if (!a || !n) return null;
  let d = n[1]!.replace(/\D/g, ''); if (d.startsWith('880')) d = d.slice(2); if (d.length === 10 && d[0] === '1') d = '0' + d;
  if (!/^01\d{9}$/.test(d)) return null;
  const paisa = money(a[1]!); return paisa > 0 ? { paisa, number: d } : null;
}
