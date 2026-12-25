import { Linking, PermissionsAndroid, Platform, type Permission } from 'react-native';
import createAgoraRtcEngine, {
  ChannelProfileType,
  ClientRoleType,
  ConnectionStateType,
  RemoteAudioState,
  UserOfflineReasonType,
  RemoteVideoState,
  type IRtcEngine,
  AudioRoute,
} from 'react-native-agora';
import { callNative } from '@opurnota/call-native';

import { LocalCallRecording, type RecordingTarget } from './local-call-recording';

export type MediaKind = 'audio' | 'video';

const wantedFor = (media: MediaKind): Permission[] => media === 'video'
  ? [PermissionsAndroid.PERMISSIONS.RECORD_AUDIO, PermissionsAndroid.PERMISSIONS.CAMERA]
  : [PermissionsAndroid.PERMISSIONS.RECORD_AUDIO];

/** True when mic (and camera for video) are already allowed. Never shows a dialog. */
export async function hasCallPermissions(media: MediaKind): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  const checks = await Promise.all(wantedFor(media).map((p) => PermissionsAndroid.check(p)));
  return checks.every(Boolean);
}

/**
 * Ask for microphone (and camera for video), as the web asks via getUserMedia.
 * Skips the dialog when already allowed. If the person earlier chose "don't ask again", Android shows
 * no dialog at all, so the app settings page opens instead.
 */
export async function ensureCallPermissions(media: MediaKind): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  // Optional: denial leaves built-in audio usable. Agora routes connected headsets itself.
  if (Number(Platform.Version) >= 31 && !(await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT))) {
    await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT);
  }
  if (await hasCallPermissions(media)) return true;
  const wanted = wantedFor(media);
  const result = await PermissionsAndroid.requestMultiple(wanted);
  if (wanted.every((p) => result[p] === PermissionsAndroid.RESULTS.GRANTED)) return true;
  if (wanted.some((p) => result[p] === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN)) void Linking.openSettings();
  return false;
}

export interface AgoraSessionEvents {
  onAudioRoute?: (route: number) => void;
  onConnected: (connected: boolean) => void;
  onRemoteAudio: (live: boolean) => void;
  onRemoteVideo: (live: boolean) => void;
  onRemoteLeft: (quit: boolean) => void;
  onTokenWillExpire: () => void;
}

/**
 * One Agora call. Channel = call id, uid from the server token (1 or 2); the peer has the other uid,
 * exactly as the live web client does.
 */
export class AgoraSession {
  private engine: IRtcEngine | null = null;
  private recording: LocalCallRecording | null = null;
  readonly remoteUid: number;

  constructor(
    private readonly params: { appId: string; token: string; channel: string; uid: number; media: MediaKind },
    private readonly events: AgoraSessionEvents,
  ) {
    this.remoteUid = params.uid === 1 ? 2 : 1;
  }

  join() {
    const engine = createAgoraRtcEngine();
    this.engine = engine;
    engine.initialize({ appId: this.params.appId, channelProfile: ChannelProfileType.ChannelProfileCommunication });
    engine.registerEventHandler({
      onConnectionStateChanged: (_c, state) => this.events.onConnected(state === ConnectionStateType.ConnectionStateConnected),
      onAudioRoutingChanged: route => {
        callNative?.setProximity(this.params.media === 'audio' && route === AudioRoute.RouteEarpiece);
        this.events.onAudioRoute?.(route);
      },
      onRemoteAudioStateChanged: (_c, uid, state) => {
        if (uid !== this.remoteUid) return;
        if (state === RemoteAudioState.RemoteAudioStateDecoding || state === RemoteAudioState.RemoteAudioStateStarting) this.events.onRemoteAudio(true);
        else if (state === RemoteAudioState.RemoteAudioStateStopped || state === RemoteAudioState.RemoteAudioStateFailed) this.events.onRemoteAudio(false);
      },
      onRemoteVideoStateChanged: (_c, uid, state) => {
        if (uid !== this.remoteUid) return;
        if (state === RemoteVideoState.RemoteVideoStateDecoding || state === RemoteVideoState.RemoteVideoStateStarting) this.events.onRemoteVideo(true);
        else if (state === RemoteVideoState.RemoteVideoStateStopped || state === RemoteVideoState.RemoteVideoStateFailed) this.events.onRemoteVideo(false);
      },
      onUserOffline: (_c, uid, reason) => {
        if (uid === this.remoteUid) this.events.onRemoteLeft(reason === UserOfflineReasonType.UserOfflineQuit);
      },
      onTokenPrivilegeWillExpire: () => this.events.onTokenWillExpire(),
    });
    engine.enableAudio();
    const video = this.params.media === 'video';
    if (video) {
      engine.enableVideo();
      engine.startPreview();
    }
    callNative?.setCallMediaActive(true, video);
    // Voice calls start on the earpiece like a phone call; video calls on the speaker.
    engine.setDefaultAudioRouteToSpeakerphone(video);
    const result = engine.joinChannel(this.params.token, this.params.channel, this.params.uid, {
      clientRoleType: ClientRoleType.ClientRoleBroadcaster,
      channelProfile: ChannelProfileType.ChannelProfileCommunication,
      publishMicrophoneTrack: true,
      publishCameraTrack: video,
      autoSubscribeAudio: true,
      autoSubscribeVideo: video,
    });
    if (result < 0) throw new Error('সেশনে যোগ দেওয়া যায়নি। আবার চেষ্টা করুন।');
  }

  startRecording(target: RecordingTarget) {
    if (!this.engine || this.recording) return;
    this.recording = new LocalCallRecording(this.engine, target);
    this.recording.start(this.params.channel, this.remoteUid, this.params.media === 'video');
  }

  /** Admin switched recording off / removed this person: stop and discard this phone's file. */
  stopRecording() {
    const recording = this.recording;
    this.recording = null;
    void recording?.stop(false);
  }

  renewToken(token: string) { this.engine?.renewToken(token); }
  setMuted(muted: boolean) { this.engine?.muteLocalAudioStream(muted); }
  setRemoteSoundOff(off: boolean) { this.engine?.muteAllRemoteAudioStreams(off); }
  setSpeaker(on: boolean) { this.engine?.setEnableSpeakerphone(on); }
  setCameraOff(off: boolean) {
    this.engine?.muteLocalVideoStream(off);
    this.engine?.enableLocalVideo(!off);
  }
  switchCamera() { this.engine?.switchCamera(); }

  leave() {
    const recording = this.recording;
    this.recording = null;
    callNative?.setProximity(false);
    callNative?.setCallMediaActive(false, false);
    const engine = this.engine;
    this.engine = null;
    if (!engine) return;
    const release = () => {
      try {
        engine.leaveChannel();
        engine.release();
      } catch {
        // Engine already released.
      }
    };
    if (!recording) { release(); return; }
    // Silence our side right away, but keep the engine alive until the recorder has finished writing its file.
    try { engine.muteLocalAudioStream(true); engine.muteLocalVideoStream(true); } catch { /* Engine already released. */ }
    void recording.stop().then(release, release);
  }
}
