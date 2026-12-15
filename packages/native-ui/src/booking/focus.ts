/** One-shot hand-over from the home slot ticker to the booking screen: open this listener's slots (and this slot). */
let pending: { listenerId: string; slotId?: string } | null = null;
export const setBookingFocus = (f: { listenerId: string; slotId?: string }) => { pending = f; };
export const takeBookingFocus = () => { const f = pending; pending = null; return f; };
