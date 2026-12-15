/**
 * Paid live chat rules (GK 2026-12-15). Pure functions, shared by the apps (instant feedback before sending)
 * and mirrored exactly by the server in supabase/sandbox/migrations/20261218000000_paid_chat.sql.
 * The server is the authority: it re-checks every rule and is the only place money moves.
 *
 *   Guest   pays ৳1 for every message (admin can change the price).
 *   Listener gets 10 free messages per day (admin can change the count), then pays ৳1 per message.
 *   The day resets at midnight Asia/Dhaka. All chat money goes to the platform. Amounts are paisa.
 *   A message is at most 120 words and never empty.
 *   No number at all (any English or Bangla digit, or 5+ spelled-out number words in a row), no e-mail, links or
 *   outside apps (WhatsApp, Telegram, ...) in Guest-Listener chat (GK 2026-12-15: no digit count). Admin support chat has no such rule.
 *   First offence = warning, after that = chat suspension (7 days by default, admin can lift it).
 */

export interface ChatSettings {
  guestPricePaisa: number;
  listenerPricePaisa: number;
  listenerFreePerDay: number;
  maxWords: number;
  maxChars: number;
  suspensionDays: number;
  warnFirst: boolean;
}

export const DEFAULT_CHAT_SETTINGS: Readonly<ChatSettings> = Object.freeze({
  guestPricePaisa: 100,
  listenerPricePaisa: 100,
  listenerFreePerDay: 10,
  maxWords: 120,
  maxChars: 1000,
  suspensionDays: 7,
  warnFirst: true,
});

export type ContactKind = 'number' | 'email' | 'link' | 'app';

const BN_DIGITS = '০১২৩৪৫৬৭৮৯';

/**
 * Number words that people use to hide a phone number. Replaced in this exact order (same as the SQL).
 * Spelled-out words count only when 5 or more come in a row, so normal talk ("ek dui kotha") is fine.
 * Very common short words ("ek", "at") are left out on purpose.
 */
export const CHAT_NUMBER_WORDS: ReadonlyArray<readonly [string, string]> = Object.freeze([
  ['zero', '0'], ['one', '1'], ['two', '2'], ['three', '3'], ['four', '4'], ['five', '5'], ['six', '6'],
  ['seven', '7'], ['eight', '8'], ['nine', '9'],
  ['শূন্য', '0'], ['এক', '1'], ['দুই', '2'], ['তিন', '3'], ['চার', '4'], ['পাঁচ', '5'], ['ছয়', '6'],
  ['সাত', '7'], ['আট', '8'], ['নয়', '9'],
  ['shunno', '0'], ['sunno', '0'], ['dui', '2'], ['tin', '3'], ['char', '4'], ['panch', '5'], ['pach', '5'],
  ['chhoy', '6'], ['choy', '6'], ['saat', '7'], ['noy', '9'],
] as const);

/** Outside apps / contact words, matched as whole words ("insta" inside "instant" or ইমো inside ইমোশন is fine). */
export const CHAT_APP_WORDS: readonly string[] = Object.freeze([
  'whatsapp', 'whats app', 'watsapp', 'whatsap', 'telegram', 'imo', 'viber', 'messenger', 'instagram', 'insta',
  'facebook', 'snapchat', 'gmail', 'yahoo', 'hotmail', 'skype', 'botim', 'wechat', 'line id', 'fb id',
  'ইমো', 'ইমোতে', 'ইমোর',
]);

/** Bangla app names: a Bangla ending may follow (টেলিগ্রামে, ফেসবুকের), so only the start must be a word start. */
export const CHAT_APP_PREFIXES: readonly string[] = Object.freeze([
  'হোয়াটসঅ্যাপ', 'হোয়াটসআপ', 'হোয়াটস অ্যাপ', 'হোয়াটসাপ', 'টেলিগ্রাম', 'ভাইবার', 'মেসেঞ্জার', 'ফেসবুক',
  'ইনস্টাগ্রাম', 'জিমেইল', 'স্কাইপ',
]);

// Character classes kept ASCII/explicit so JavaScript and PostgreSQL regexes behave the same.
const WORD_CHARS = 'a-z0-9\u0980-\u09ff';
const SEPARATORS = ' \\t\\n\\r._,/()+*#-';

/** Lower-case, Bangla digits to 0-9, the Bangla য় written as two characters joined into one, number words to digits. */
export function normalizeChatText(text: string): string {
  let t = text.toLowerCase().replace(/\u09af\u09bc/g, '\u09df');
  t = t.replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d)));
  for (const [word, digit] of CHAT_NUMBER_WORDS) t = t.split(word.replace(/\u09af\u09bc/g, '\u09df')).join(digit);
  return t;
}

const ANY_DIGIT = /[0-9]/;
const SPELLED = /[0-9]{5,}/;
const JOIN_DIGITS = new RegExp(`([0-9])[${SEPARATORS}]+(?=[0-9])`, 'g');
const EMAIL = /[a-z0-9._%+-]+ ?(@|\(at\)|\[at\]) ?[a-z0-9-]+/;
const LINK = /(https?:\/\/|www\.|t\.me\/|wa\.me\/|bit\.ly|[a-z0-9-]+(\.| dot )(com|net|org|info|xyz|me|io|bd|link|ly|co|in|app|site|online|top|shop)(?![a-z]))/;
const fixYa = (w: string) => w.replace(/\u09af\u09bc/g, '\u09df');
const APP = new RegExp(`(^|[^${WORD_CHARS}])((${CHAT_APP_WORDS.map(fixYa).join('|')})([^${WORD_CHARS}]|$)|(${CHAT_APP_PREFIXES.map(fixYa).join('|')}))`);

/** Which kind of contact detail the text holds, or null. Order: number, email, link, app. */
export function findContactInfo(text: string): ContactKind | null {
  if (ANY_DIGIT.test(text.replace(/[০-৯]/g, '0'))) return 'number';
  const t = normalizeChatText(text);
  if (SPELLED.test(t.replace(JOIN_DIGITS, '$1'))) return 'number';
  if (EMAIL.test(t)) return 'email';
  if (LINK.test(t)) return 'link';
  if (APP.test(t)) return 'app';
  return null;
}

export function countWords(text: string): number {
  const t = text.trim();
  return t === '' ? 0 : t.split(/[ \t\n\r]+/).length;
}

export type ChatMessageCheck =
  | { ok: true; body: string; words: number }
  | { ok: false; reason: 'empty' | 'too_long' | 'contact'; words: number; contact?: ContactKind };

/** Same checks, same order as chat_send on the server (before any money moves). */
export function checkChatMessage(raw: string, settings: Pick<ChatSettings, 'maxWords' | 'maxChars'> = DEFAULT_CHAT_SETTINGS): ChatMessageCheck {
  const body = raw.trim();
  const words = countWords(body);
  if (words === 0) return { ok: false, reason: 'empty', words };
  if (words > settings.maxWords || body.length > settings.maxChars) return { ok: false, reason: 'too_long', words };
  const contact = findContactInfo(body);
  if (contact) return { ok: false, reason: 'contact', words, contact };
  return { ok: true, body, words };
}

/** What one message costs the sender. `freeUsedToday` = Listener's free messages already used today (Dhaka). */
export function chatMessageCharge(role: 'a' | 'b', freeUsedToday: number, settings: ChatSettings = DEFAULT_CHAT_SETTINGS) {
  if (role === 'a') return { free: false, paisa: settings.guestPricePaisa, freeLeftAfter: 0 };
  const left = Math.max(0, settings.listenerFreePerDay - freeUsedToday);
  if (left > 0) return { free: true, paisa: 0, freeLeftAfter: left - 1 };
  return { free: false, paisa: settings.listenerPricePaisa, freeLeftAfter: 0 };
}

/** Warning on the first offence (when the admin keeps warnFirst on), suspension after that. */
export function contactViolationOutcome(earlierViolations: number, settings: Pick<ChatSettings, 'warnFirst' | 'suspensionDays'> = DEFAULT_CHAT_SETTINGS) {
  if (settings.warnFirst && earlierViolations === 0) return { action: 'warning' as const };
  return { action: 'suspend' as const, days: settings.suspensionDays };
}
