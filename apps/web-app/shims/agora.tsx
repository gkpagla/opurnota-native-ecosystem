// react-native-agora -> Agora Web SDK (the same SDK and App ID/token/uid scheme the live website uses).
// Implements only the engine calls the shared call code makes (packages/native-ui/src/call/agora.ts).
import AgoraRTC, {
  type IAgoraRTCClient,
  type ILocalAudioTrack,
  type ILocalVideoTrack,
  type IRemoteAudioTrack,
  type IRemoteVideoTrack,
} from 'agora-rtc-sdk-ng';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native-web';
import { callDiag, takeHeld, unlockAudio, unlockedAudio } from '../src/call-media';

export const ChannelProfileType = { ChannelProfileCommunication: 0 } as const;
export const ClientRoleType = { ClientRoleBroadcaster: 1 } as const;
export const ConnectionStateType = { ConnectionStateDisconnected: 1, ConnectionStateConnected: 3, ConnectionStateFailed: 5 } as const;
export const RemoteAudioState = { RemoteAudioStateStopped: 0, RemoteAudioStateStarting: 1, RemoteAudioStateDecoding: 2, RemoteAudioStateFailed: 4 } as const;
export const RemoteVideoState = { RemoteVideoStateStopped: 0, RemoteVideoStateStarting: 1, RemoteVideoStateDecoding: 2, RemoteVideoStateFailed: 4 } as const;
export const UserOfflineReasonType = { UserOfflineQuit: 0, UserOfflineDropped: 1 } as const;
export const AudioRoute = { RouteEarpiece: 1, RouteSpeakerphone: 3 } as const;

type Handler = Record<string, ((...args: any[]) => void) | undefined>;

// Tracks that RtcSurfaceView draws. uid 0 is the local camera.
const videoTracks = new Map<number, ILocalVideoTrack | IRemoteVideoTrack>();
const surfaceListeners = new Set<() => void>();
const publishVideo = (uid: number, track: ILocalVideoTrack | IRemoteVideoTrack | null) => {
  if (track) videoTracks.set(uid, track); else videoTracks.delete(uid);
  surfaceListeners.forEach((fn) => fn());
};


// Sound that the browser refuses to start by itself (autoplay policy). First try to play the listener's voice through the audio element that was
// started from the call tap (a browser that wants a tap remembers that element, so no second tap is needed). Only if that fails too, a large Bengali
// button, pressed once, starts it.
const replayers = new Set<() => void>();
const remoteTracks = new Set<IRemoteAudioTrack>();
let viaElement = false;
let remoteOff = false;
function stopElement() {
  const el = unlockedAudio();
  if (el && viaElement) { el.pause(); el.srcObject = null; }
  viaElement = false;
}
function showSoundButton() {
  callDiag.autoplayFailed = true;
  if (document.getElementById('opurnota-sound')) return;
  const b = document.createElement('button');
  b.id = 'opurnota-sound';
  b.textContent = '🔊 শ্রোতার কথা শুনতে এখানে চাপুন';
  b.setAttribute('style', 'position:fixed;left:14px;right:14px;top:38%;z-index:2147483000;padding:22px 16px;font-size:21px;font-weight:800;color:#fff;background:#F97316;border:0;border-radius:20px;box-shadow:0 10px 30px rgba(0,0,0,.45);font-family:inherit');
  b.onclick = () => { unlockAudio(); stopElement(); replayers.forEach((fn) => fn()); b.remove(); };
  document.body.appendChild(b);
}
function onAutoplayBlocked() {
  const el = unlockedAudio();
  const tracks = [...remoteTracks].map((t) => t.getMediaStreamTrack()).filter(Boolean);
  if (viaElement) return; // already playing through the tap element
  if (!el || !tracks.length) { showSoundButton(); return; }
  callDiag.autoplayFailed = true;
  remoteTracks.forEach((t) => { try { t.stop(); } catch { /* ignore */ } });
  el.srcObject = new MediaStream(tracks);
  el.volume = remoteOff ? 0 : 1;
  viaElement = true;
  el.play().then(() => { callDiag.viaElement = true; }).catch(() => { stopElement(); showSoundButton(); });
}
(AgoraRTC as unknown as { onAutoplayFailed?: () => void }).onAutoplayFailed = onAutoplayBlocked;

/** Waits until the camera really delivers frames (some phones keep the track muted for a moment). */
async function waitForCameraFrame(stream: MediaStream) {
  const preview = document.createElement('video');
  preview.muted = true;
  preview.playsInline = true;
  const camera = stream.getVideoTracks()[0];
  try {
    await new Promise<void>((resolve, reject) => {
      const done = () => {
        if (!camera?.muted && camera?.readyState === 'live' && preview.videoWidth > 0 && preview.readyState >= 2) { clearTimeout(timeout); resolve(); }
      };
      const timeout = setTimeout(() => reject(new Error('camera gives no frames')), 4500);
      preview.onloadeddata = done;
      if (camera) camera.onunmute = done;
      preview.srcObject = stream;
      void preview.play().then(done).catch(() => undefined);
    });
  } finally {
    if (camera) camera.onunmute = null;
    preview.onloadeddata = null;
    preview.pause();
    preview.srcObject = null;
  }
}

/**
 * Microphone (+ camera) exactly as the live website captured them: one getUserMedia call, camera frames checked.
 * If the camera fails, the microphone is still captured so the other person can at least hear.
 */
async function captureMedia(video: boolean, facingMode: 'user' | 'environment' = 'user'): Promise<MediaStream> {
  const audio = { echoCancellation: true, noiseSuppression: true };
  if (!video) return navigator.mediaDevices.getUserMedia({ audio, video: false });
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio, video: { facingMode } });
    try { await waitForCameraFrame(stream); } catch (e) { stream.getTracks().forEach((t) => t.stop()); throw e; }
    return stream;
  } catch {
    return navigator.mediaDevices.getUserMedia({ audio, video: false });
  }
}

class WebEngine {
  private handler: Handler = {};
  private appId = '';
  private client: IAgoraRTCClient | null = null;
  private mic: ILocalAudioTrack | null = null;
  private cam: ILocalVideoTrack | null = null;
  private stream: Promise<MediaStream> | null = null;
  private facing: 'user' | 'environment' = 'user';
  private video = false;
  private muteRemote = false;
  private closed = false;
  private remoteAudio = new Map<number, IRemoteAudioTrack>();
  private meterTimer: ReturnType<typeof setInterval> | null = null;
  private replay = () => {
    if (viaElement) { void unlockedAudio()?.play().catch(() => undefined); return; }
    this.remoteAudio.forEach((t) => { try { t.play(); } catch { /* ignore */ } });
  };
  private onVisible = () => { if (document.visibilityState === 'visible') this.replay(); };

  initialize(options: { appId: string }) { this.appId = options.appId; }
  registerEventHandler(handler: Handler) { this.handler = handler; }
  // The native engine asks for devices when these are called, right before joining: start the capture now so
  // the browser permission prompt and the camera warm-up overlap with joining the channel.
  enableAudio() { this.warmUp(); }
  enableVideo() { this.video = true; }
  private warmUp() {
    if (!this.stream && typeof navigator.mediaDevices?.getUserMedia === "function") {
      this.stream = this.obtain();
      this.stream.catch(() => undefined);
    }
  }
  /** The microphone the visitor already allowed at the call tap (no second browser prompt), else a fresh capture. */
  private async obtain(): Promise<MediaStream> {
    const kept = takeHeld(this.video);
    if (!kept) return captureMedia(this.video, this.facing);
    callDiag.usedHeld = true;
    if (kept.getVideoTracks().length) {
      try { await waitForCameraFrame(kept); } catch { kept.getVideoTracks().forEach((t) => { t.stop(); kept.removeTrack(t); }); }
    }
    return kept;
  }
  startPreview() { /* the camera was started by warmUp */ }
  setDefaultAudioRouteToSpeakerphone(_on: boolean) { /* the browser/OS decides the output */ }
  setEnableSpeakerphone(_on: boolean) { /* same */ }

  joinChannel(token: string, channel: string, uid: number, _options: unknown) {
    this.warmUp();
    void this.run(token, channel, uid);
    return 0;
  }

  private async run(token: string, channel: string, uid: number) {
    document.addEventListener('visibilitychange', this.onVisible);
    const client = AgoraRTC.createClient({ mode: 'rtc', codec: 'vp8' });
    this.client = client;
    const emit = (name: string, ...args: unknown[]) => { if (!this.closed) this.handler[name]?.({}, ...args); };
    client.on('connection-state-change', (cur) => {
      emit('onConnectionStateChanged', cur === 'CONNECTED' ? ConnectionStateType.ConnectionStateConnected : ConnectionStateType.ConnectionStateDisconnected, 0);
    });
    client.on('token-privilege-will-expire', () => { if (!this.closed) this.handler.onTokenPrivilegeWillExpire?.(); });
    client.on('user-published', async (user, kind) => {
      try {
        await client.subscribe(user, kind);
        if (this.closed) return;
        const id = Number(user.uid);
        if (kind === 'audio' && user.audioTrack) {
          this.remoteAudio.set(id, user.audioTrack);
          remoteTracks.add(user.audioTrack);
          user.audioTrack.setVolume(this.muteRemote ? 0 : 100);
          user.audioTrack.play();
          callDiag.remote = 'playing';
          emit('onRemoteAudioStateChanged', id, RemoteAudioState.RemoteAudioStateDecoding);
        }
        if (kind === 'video' && user.videoTrack) {
          publishVideo(id, user.videoTrack);
          emit('onRemoteVideoStateChanged', id, RemoteVideoState.RemoteVideoStateDecoding);
        }
      } catch { /* the peer may publish while we are still joining; Agora re-fires the event */ }
    });
    client.on('user-unpublished', (user, kind) => {
      const id = Number(user.uid);
      if (kind === 'audio') { const gone = this.remoteAudio.get(id); if (gone) remoteTracks.delete(gone); this.remoteAudio.delete(id); emit('onRemoteAudioStateChanged', id, RemoteAudioState.RemoteAudioStateStopped); }
      else { publishVideo(id, null); emit('onRemoteVideoStateChanged', id, RemoteVideoState.RemoteVideoStateStopped); }
    });
    client.on('user-left', (user, reason) => {
      emit('onUserOffline', Number(user.uid), reason === 'Quit' ? UserOfflineReasonType.UserOfflineQuit : UserOfflineReasonType.UserOfflineDropped);
    });
    try {
      // Join and capture at the same time; the capture never blocks the join.
      const [, stream] = await Promise.all([client.join(this.appId, channel, token, uid), this.stream ?? this.obtain()]);
      if (this.closed) { stream.getTracks().forEach((t) => t.stop()); return; }
      const tracks: (ILocalAudioTrack | ILocalVideoTrack)[] = [];
      const audioTrack = stream.getAudioTracks()[0];
      if (audioTrack) { this.mic = AgoraRTC.createCustomAudioTrack({ mediaStreamTrack: audioTrack }); tracks.push(this.mic); }
      const videoTrack = stream.getVideoTracks()[0];
      if (videoTrack) { this.cam = AgoraRTC.createCustomVideoTrack({ mediaStreamTrack: videoTrack }); publishVideo(0, this.cam); tracks.push(this.cam); }
      if (!tracks.length) throw new Error('no media');
      await client.publish(tracks);
      // Sound check for the end report: strongest level heard from the other side and from our own microphone.
      replayers.add(this.replay);
      this.meterTimer = setInterval(() => {
        callDiag.localMax = Math.max(callDiag.localMax, this.mic?.getVolumeLevel() ?? 0);
        this.remoteAudio.forEach((t) => { callDiag.remoteMax = Math.max(callDiag.remoteMax, t.getVolumeLevel()); });
      }, 500);
    } catch {
      // Joining or the microphone failed: nothing can be sent, so report a failed connection.
      emit('onConnectionStateChanged', ConnectionStateType.ConnectionStateFailed, 1);
    }
  }

  renewToken(token: string) { void this.client?.renewToken(token).catch(() => undefined); }
  muteLocalAudioStream(muted: boolean) { void this.mic?.setMuted(muted); }
  muteAllRemoteAudioStreams(off: boolean) {
    this.muteRemote = off;
    this.remoteAudio.forEach((track) => track.setVolume(off ? 0 : 100));
    remoteOff = off;
    const el = unlockedAudio();
    if (el && viaElement) el.volume = off ? 0 : 1;
  }
  muteLocalVideoStream(off: boolean) { void this.cam?.setMuted(off); }
  enableLocalVideo(_on: boolean) { /* handled by muteLocalVideoStream */ }
  switchCamera() {
    const client = this.client;
    const old = this.cam;
    if (!client || !old) return;
    this.facing = this.facing === 'user' ? 'environment' : 'user';
    void captureMedia(true, this.facing).then(async (stream) => {
      stream.getAudioTracks().forEach((t) => t.stop()); // the microphone track keeps running
      const next = stream.getVideoTracks()[0];
      if (!next || this.closed) { stream.getTracks().forEach((t) => t.stop()); return; }
      const track = AgoraRTC.createCustomVideoTrack({ mediaStreamTrack: next });
      await client.unpublish(old).catch(() => undefined);
      old.close();
      this.cam = track;
      publishVideo(0, track);
      await client.publish(track);
    }).catch(() => undefined);
  }

  private teardown() {
    if (this.meterTimer) { clearInterval(this.meterTimer); this.meterTimer = null; }
    replayers.delete(this.replay);
    document.removeEventListener('visibilitychange', this.onVisible);
    document.getElementById('opurnota-sound')?.remove();
    this.stream?.then((st) => st.getTracks().forEach((t) => t.stop())).catch(() => undefined);
    this.stream = null;
    this.mic?.close(); this.mic = null;
    this.cam?.close(); this.cam = null;
    this.remoteAudio.clear();
    remoteTracks.clear();
    stopElement();
    remoteOff = false;
    videoTracks.clear();
    surfaceListeners.forEach((fn) => fn());
  }

  leaveChannel() {
    this.closed = true;
    this.teardown();
    const client = this.client;
    this.client = null;
    if (client) { client.removeAllListeners(); void client.leave().catch(() => undefined); }
  }
  release() { this.closed = true; }
}

export default function createAgoraRtcEngine() { return new WebEngine(); }
export type IRtcEngine = WebEngine;

/** Draws the local (uid 0) or a remote Agora video track. */
export function RtcSurfaceView({ canvas, style }: { canvas: { uid: number }; style?: StyleProp<ViewStyle>; zOrderMediaOverlay?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const fn = () => setVersion((n) => n + 1);
    surfaceListeners.add(fn);
    return () => { surfaceListeners.delete(fn); };
  }, []);
  useEffect(() => {
    const track = videoTracks.get(canvas.uid);
    const el = box.current;
    if (!track || !el) return;
    track.play(el);
    return () => { try { track.stop(); } catch { /* already stopped */ } };
  }, [canvas.uid, version]);
  return <div ref={box} style={{ position: 'relative', overflow: 'hidden', width: '100%', height: '100%', minHeight: 0, ...(StyleSheet.flatten(style) as object) }} />;
}
