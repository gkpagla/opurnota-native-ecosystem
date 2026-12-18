/** Convert stored Bangladesh or international numbers to WhatsApp's E.164 digits. */
export function whatsappNumber(phone: string | null | undefined): string | null {
  if (!phone || !/^[+\d\s().-]+$/.test(phone)) return null;
  let digits = phone.replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (/^01\d{9}$/.test(digits)) digits = '88' + digits;
  else if (/^1[3-9]\d{8}$/.test(digits)) digits = '880' + digits;
  return /^[1-9]\d{7,14}$/.test(digits) ? digits : null;
}
