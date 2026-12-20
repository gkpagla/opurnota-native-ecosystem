'use client';

import { useState } from 'react';
import { BellRing } from 'lucide-react';
import { getSupabase } from '../lib/supabase';
import { Button, Notice } from '../ui/primitives';

export function AdminSupportPush() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const available = typeof window !== 'undefined' && 'Notification' in window &&
    'serviceWorker' in navigator && 'PushManager' in window;

  async function enable() {
    setBusy(true); setMessage('');
    try {
      if (await Notification.requestPermission() !== 'granted') throw new Error('ফোনে নোটিফিকেশনের অনুমতি দিন।');
      const response = await fetch('/api/support-push', { cache: 'no-store' });
      if (!response.ok) throw new Error('পুশ সার্ভিস প্রস্তুত নেই।');
      const { publicKey } = await response.json() as { publicKey: string };
      const registration = await navigator.serviceWorker.register('/sw.js');
      const worker = registration.active ? registration : await navigator.serviceWorker.ready;
      let subscription = await worker.pushManager.getSubscription();
      if (subscription) {
        const key = subscription.options.applicationServerKey;
        const current = key ? btoa(Array.from(new Uint8Array(key), value => String.fromCharCode(value)).join(''))
          .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : '';
        if (current !== publicKey) {
          if (!await subscription.unsubscribe()) throw new Error('আগের পুশ নিবন্ধন সরানো যায়নি।');
          subscription = null;
        }
      }
      subscription ??= await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey });
      const { endpoint, keys } = subscription.toJSON();
      if (!endpoint || !keys?.p256dh || !keys.auth) throw new Error('পুশ নিবন্ধন অসম্পূর্ণ।');
      const { error } = await getSupabase().rpc('admin_save_support_push', {
        p_endpoint: endpoint, p_p256dh: keys.p256dh, p_auth: keys.auth,
      });
      if (error) throw new Error('অ্যাডমিন পুশ নিবন্ধন হয়নি।');
      setMessage('এই ফোনে সাপোর্ট চ্যাটের পুশ চালু হয়েছে।');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'পুশ চালু হয়নি।');
    } finally {
      setBusy(false);
    }
  }

  return <div className="grid gap-2 rounded-2xl border border-line bg-surface p-3 sm:flex sm:items-center sm:justify-between">
    <p className="flex items-center gap-2 text-sm text-ink-soft"><BellRing size={17} aria-hidden /> নতুন বার্তার নোটিফিকেশন</p>
    <Button type="button" variant="secondary" className="!min-h-11 !text-ink" disabled={!available || busy} onClick={() => void enable()}>
      {busy ? 'চালু হচ্ছে…' : 'এই ফোনে চালু করুন'}
    </Button>
    {!available && <Notice>এই ব্রাউজারে পুশ সমর্থিত নয়।</Notice>}
    {message && <Notice>{message}</Notice>}
  </div>;
}
