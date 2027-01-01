import { Card, H2, P } from '../ui';

const BN_MONTHS = ['জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর'];
const bnNum = (n: number) => String(n).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[Number(d)] ?? d);
/** Same rule as the server function support_private.next_payout_day (10th, 20th, 30th or month end). */
function nextPayoutLabel(): string {
  const dhaka = new Date(Date.now() + 6 * 3600 * 1000);
  const y = dhaka.getUTCFullYear(); const m = dhaka.getUTCMonth(); const d = dhaka.getUTCDate();
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const third = Math.min(30, last);
  let ty = y; let tm = m; let td: number;
  if (d < 10) td = 10; else if (d < 20) td = 20; else if (d < third) td = third;
  else { td = 10; tm = m + 1; if (tm > 11) { tm = 0; ty = y + 1; } }
  return `${bnNum(td)} ${BN_MONTHS[tm]}`;
}


/** Withdrawal rules in Bangla. Fixed numbers: update when payout.settings or the cash_request limits change. */
export function WithdrawRulesCard({ payout = false }: { payout?: boolean }) {
  return (
    <Card>
      <H2>উত্তোলনের নিয়ম</H2>
      <P small>{'• পেমেন্ট মাসে তিনবার হয়: প্রতি মাসের ১০, ২০ ও ৩০ তারিখে (ফেব্রুয়ারিতে মাসের শেষ দিন)।'}</P>
      <P small>{'• ১-৯ তারিখের রিকোয়েস্ট ১০ তারিখে, ১০-১৯ তারিখের রিকোয়েস্ট ২০ তারিখে, ২০-২৯ তারিখের রিকোয়েস্ট ৩০ তারিখে পাবেন।'}</P>
      <P small>{'• ৩০ ও ৩১ তারিখের রিকোয়েস্ট পরের মাসের ১০ তারিখে পাবেন।'}</P>
      <P small bold>{`• আজ রিকোয়েস্ট দিলে পেমেন্ট হবে ${nextPayoutLabel()}।`}</P>
      <P small>{payout ? '• কমপক্ষে ৳১০০ এবং একবারে সর্বোচ্চ ৳৫০,০০০ তোলা যাবে।' : '• কমপক্ষে ৳১০০ তোলা যাবে।'}</P>
      {payout ? <P small>{'• একসাথে সর্বোচ্চ ৩টি রিকোয়েস্ট অপেক্ষমাণ রাখা যাবে। একটি শেষ হলে নতুন রিকোয়েস্ট দিতে পারবেন।'}</P> : null}
      <P small>{'• রিকোয়েস্ট দিলেই টাকা ব্যালেন্স থেকে কেটে আলাদা রাখা হয়। অ্যাডমিন বাতিল করলে পুরো টাকা ফেরত আসে।'}</P>
      <P small>{'• পেমেন্টের দিনে অ্যাডমিন আপনার দেওয়া নম্বরে টাকা পাঠিয়ে চ্যাটে জানাবেন।'}</P>
    </Card>
  );
}
