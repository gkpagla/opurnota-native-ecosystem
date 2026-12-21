// react-native-agora -> Agora Web SDK (the same SDK and App ID/token/uid scheme the live website uses).
// Implements only the engine calls the shared call code makes (packages/native-ui/src/call/agora.ts).
import AgoraRTC, {
  type IAgoraRTCClient,
  type ICameraVideoTrack,
  type IMicrophoneAudioTrack,
  type IRemoteAudioTrack,
  type IRemoteVideoTrack,
} from 'agora-rtc-sdk-ng';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native-web';

export const ChannelProfileType = { ChannelProfileCommunication: 0 } as const;
export const ClientRoleType = { ClientRoleBroadcaster: 1 } as const;
export const ConnectionStateType = { ConnectionStateDisconnected: 1, ConnectionStateConnected: 3, ConnectionStateFailed: 5 } as const;
export const RemoteAudioState = { RemoteAudioStateStopped: 0, RemoteAudioStateStarting: 1, RemoteAudioStateDecoding: 2, RemoteAudioStateFailed: 4 } as const;
export const RemoteVideoState = { RemoteVideoStateStopped: 0, RemoteVideoStateStarting: 1, RemoteVideoStateDecoding: 2, RemoteVideoStateFailed: 4 } as const;
export const UserOfflineReasonType = { UserOfflineQuit: 0, UserOfflineDropped: 1 } as const;
export const AudioRoute = { RouteEarpiece: 1, RouteSpeakerphone: 3 } as const;

type Handler = Record<string, ((...args: any[]) => void) | undefined>;

// Tracks that RtcSurfaceView draws. uid 0 is the local camera.
const videoTracks = new Map<number, ICameraVideoTrack | IRemoteVideoTrack>();
const surfaceListeners = new Set<() => void>();
const publishVideo = (uid: number, track: ICameraVideoTrack | IRemoteVideoTrack | null) => {
  if (track) videoTracks.set(uid, track); else videoTracks.delete(uid);
  surfaceListeners.forEach((fn) => fn());
};

class WebEngine {
  private handler: Handler = {};
  private appId = '';
  private client: IAgoraRTCClient | null = null;
  private mic: IMicrophoneAudioTrack | null = null;
  private cam: ICameraVideoTrack | null = null;
  private video = false;
  private muteRemote = false;
  private closed = false;
  private remoteAudio = new Map<number, IRemoteAudioTrack>();

  initialize(options: { appId: string }) { this.appId = options.appId; }
  registerEventHandler(handler: Handler) { this.handler = handler; }
  enableAudio() { /* always on */ }
  enableVideo() { this.video = true; }
  startPreview() { /* the camera starts when joining */ }
  setDefaultAudioRouteToSpeakerphone(_on: boolean) { /* the browser/OS decides the output */ }
  setEnableSpeakerphone(_on: boolean) { /* same */ }

  joinChannel(token: string, channel: string, uid: number, _options: unknown) {
    void this.run(token, channel, uid);
    return 0;
  }

  private async run(token: string, channel: string, uid: number) {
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
          user.audioTrack.setVolume(this.muteRemote ? 0 : 100);
          user.audioTrack.play();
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
      if (kind === 'audio') { this.remoteAudio.delete(id); emit('onRemoteAudioStateChanged', id, RemoteAudioState.RemoteAudioStateStopped); }
      else { publishVideo(id, null); emit('onRemoteVideoStateChanged', id, RemoteVideoState.RemoteVideoStateStopped); }
    });
    client.on('user-left', (user, reason) => {
      emit('onUserOffline', Number(user.uid), reason === 'Quit' ? UserOfflineReasonType.UserOfflineQuit : UserOfflineReasonType.UserOfflineDropped);
    });
    try {
      await client.join(this.appId, channel, token, uid);
      if (this.closed) return;
      this.mic = await AgoraRTC.createMicrophoneAudioTrack({ AEC: true, ANS: true });
      const tracks: (IMicrophoneAudioTrack | ICameraVideoTrack)[] = [this.mic];
      if (this.video) {
        this.cam = await AgoraRTC.createCameraVideoTrack();
        publishVideo(0, this.cam);
        tracks.push(this.cam);
      }
      if (this.closed) { this.teardown(); return; }
      await client.publish(tracks);
    } catch {
      emit('onConnectionStateChanged', ConnectionStateType.ConnectionStateFailed, 1);
    }
  }

  renewToken(token: string) { void this.client?.renewToken(token).catch(() => undefined); }
  muteLocalAudioStream(muted: boolean) { void this.mic?.setEnabled(!muted); }
  muteAllRemoteAudioStreams(off: boolean) {
    this.muteRemote = off;
    this.remoteAudio.forEach((track) => track.setVolume(off ? 0 : 100));
  }
  muteLocalVideoStream(off: boolean) { void this.cam?.setEnabled(!off); }
  enableLocalVideo(_on: boolean) { /* handled by muteLocalVideoStream */ }
  switchCamera() {
    void AgoraRTC.getCameras().then(async (cams) => {
      if (!this.cam || cams.length < 2) return;
      const current = this.cam.getTrackLabel();
      const next = cams.find((c) => c.label !== current) ?? cams[0];
      if (next) await this.cam.setDevice(next.deviceId);
    }).catch(() => undefined);
  }

  private teardown() {
    this.mic?.close(); this.mic = null;
    this.cam?.close(); this.cam = null;
    this.remoteAudio.clear();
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
