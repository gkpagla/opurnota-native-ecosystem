// Browser ringtone for an incoming session: a two-tone phone ring while the page is open, and a system
// notification when the tab is in the background. (The APK rings through its own Android service.)
let ctx: AudioContext | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
let note: Notification | null = null;
// When the service-worker push is active it already shows the notification, so the page does not add a second one.
let pushActive = false;
export function setPushActive(on: boolean) { pushActive = on; }

function beep(at: number, freq: number, length: number) {
  if (!ctx) return;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(0.25, at + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  osc.connect(gain).connect(ctx.destination);
  osc.start(at);
  osc.stop(at + length + 0.05);
}

function pattern() {
  if (!ctx) return;
  void ctx.resume().catch(() => undefined);
  const t = ctx.currentTime;
  beep(t, 440, 0.35);
  beep(t + 0.4, 480, 0.35);
}

export function ringStart() {
  if (timer) return;
  try {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (Ctor) ctx = ctx ?? new Ctor();
  } catch { /* no audio */ }
  pattern();
  timer = setInterval(pattern, 2200);
  try {
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted' && document.hidden && !pushActive) {
      note = new Notification('অপূর্ণতা', { body: 'নতুন সেশন অনুরোধ এসেছে — খুলতে ট্যাপ করুন', tag: 'opurnota-incoming', requireInteraction: true });
      note.onclick = () => { window.focus(); note?.close(); };
    }
  } catch { /* notifications unsupported */ }
}

export function ringStop() {
  if (timer) clearInterval(timer);
  timer = null;
  try { note?.close(); } catch { /* already closed */ }
  note = null;
  // Clear the push notification of a session that was answered, declined or missed.
  if ('serviceWorker' in navigator) {
    void navigator.serviceWorker.getRegistration().then(async (worker) => {
      (await worker?.getNotifications())?.filter((n) => n.data?.url === '/home/b').forEach((n) => n.close());
    }).catch(() => undefined);
  }
}
