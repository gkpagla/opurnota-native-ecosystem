// Web-only helpers shared by the visitor page and the Agora shim (shims/agora.tsx). Nothing here talks to the server.

/**
 * The microphone (and camera) the visitor allowed at the call tap. Some browsers (the Facebook one) ask again every time the page opens the
 * microphone, so the stream from the tap is kept and handed to the call instead of being stopped and opened a second time.
 * It is released when the call takes it, when the call ends, or after two minutes, so the microphone never stays open by accident.
 */
let held: { stream: MediaStream; timer: ReturnType<typeof setTimeout> } | null = null;

export function releaseHeld(): void {
  if (!held) return;
  clearTimeout(held.timer);
  held.stream.getTracks().forEach((t) => t.stop());
  held = null;
}

export function holdMedia(stream: MediaStream): void {
  releaseHeld();
  resetDiag(); // a new call starts here (the tap): clear the last call's sound report
  held = { stream, timer: setTimeout(releaseHeld, 120_000) };
}

/** The kept stream, if it is still alive and has what the call needs (sound; for video also the camera). The caller owns it from now on. */
export function takeHeld(video: boolean): MediaStream | null {
  if (!held) return null;
  const { stream, timer } = held;
  const mic = stream.getAudioTracks()[0];
  if (!mic || mic.readyState !== 'live' || (video && !stream.getVideoTracks().length)) return null;
  clearTimeout(timer);
  held = null;
  return stream;
}

/** What happened to the sound during a call, added to the end report (visitor page) so a silent call can be explained. */
export const callDiag = { usedHeld: false, remote: 'none', remoteMax: 0, localMax: 0, autoplayFailed: false };
export function resetDiag(): void { callDiag.usedHeld = false; callDiag.remote = 'none'; callDiag.remoteMax = 0; callDiag.localMax = 0; callDiag.autoplayFailed = false; }
export function diagText(): string {
  return `remote=${callDiag.remote} remote_level=${callDiag.remoteMax.toFixed(2)} local_level=${callDiag.localMax.toFixed(2)} autoplay_blocked=${callDiag.autoplayFailed ? 1 : 0} reused_mic=${callDiag.usedHeld ? 1 : 0}`;
}

/** Called inside the call tap: marks the page as allowed to play sound (some browsers block sound that starts long after the tap). */
let ctx: AudioContext | null = null;
export function unlockAudio(): void {
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AC) { ctx ??= new AC(); void ctx.resume(); }
  } catch { /* not supported */ }
  try {
    const a = new Audio('data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=');
    a.volume = 0;
    void a.play().catch(() => undefined);
  } catch { /* not supported */ }
}
