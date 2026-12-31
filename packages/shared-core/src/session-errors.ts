/**
 * Server (database) error texts that still say "call" are matched by installed apps, so the server keeps them.
 * Before an error is shown to a person, known ones are replaced with Bengali "সেশন" text. Unknown texts pass through.
 */
const KNOWN: [RegExp, string][] = [
  [/A call is already active/i, 'আপনার একটি সেশন আগে থেকেই চলছে।'],
  [/Call access required/i, 'এই সেশনে আপনার অনুমতি নেই।'],
  [/Call request not found/i, 'সেশনের অনুরোধটি পাওয়া যায়নি।'],
  [/Call not found/i, 'সেশন পাওয়া যায়নি।'],
  [/Cannot call yourself/i, 'নিজের সাথে সেশন করা যায় না।'],
  [/Invalid call type/i, 'সেশনের ধরন ঠিক নয়।'],
  [/Only callers can start calls/i, 'শুধু গেস্ট সেশন শুরু করতে পারেন।'],
  [/Only listeners can accept calls/i, 'শুধু শ্রোতা সেশন গ্রহণ করতে পারেন।'],
  [/Call rate changed/i, 'সেশন ফি বদলেছে। আবার চেষ্টা করুন।'],
  [/Call answer temporarily reserved/i, 'সেশনটি এখন অন্য একজনের জন্য রাখা আছে।'],
];
export function sessionUserMessage(raw: string | undefined | null, fallback = ''): string {
  const text = raw ?? '';
  for (const [rx, bn] of KNOWN) if (rx.test(text)) return bn;
  return text || fallback;
}
