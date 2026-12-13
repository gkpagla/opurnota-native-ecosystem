import { PermissionsAndroid, Platform, type Permission } from 'react-native';
import createAgoraRtcEngine, {
  ChannelProfileType,
  ClientRoleType,
  ConnectionStateType,
  RemoteAudioState,
  RemoteVideoState,
  type IRtcEngine,
} from 'react-native-agora';

export type MediaKind = 'audio' | 'video';

/** Ask for microphone (and camera for video) before a call, as the web asks via getUserMedia. */
export async function ensureCallPermissions(media: MediaKind): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  const wanted: Permission[] = [PermissionsAndroid.PERMISSIONS.RECORD_AUDIO];
  if (media === 'video') wanted.push(PermissionsAndroid.PERMISSIONS.CAMERA);
  const result = await PermissionsAndroid.requestMultiple(wanted);
  return wanted.every((p) => result[p] === PermissionsAndroid.RESULTS.GRANTED);
}

export interface AgoraSessionEvents {
  onConnected: (connected: boolean) => void;
  onRemoteAudio: (live: boolean) => void;
  onRemoteVideo: (live: boolean) => void;
  onRemoteLeft: () => void;
  onTokenWillExpire: () => void;
}

/**
 * One Agora call. Channel = call id, uid from the server token (1 or 2); the peer has the other uid,
 * exactly as the live web client does.
 */
export class AgoraSession {
  private engine: IRtcEngine | null = null;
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
      onUserOffline: (_c, uid) => { if (uid === this.remoteUid) this.events.onRemoteLeft(); },
      onTokenPrivilegeWillExpire: () => this.events.onTokenWillExpire(),
    });
    engine.enableAudio();
    const video = this.params.media === 'video';
    if (video) {
      engine.enableVideo();
      engine.startPreview();
    }
    // Voice calls start on the earpiece like a phone call; video calls on the speaker.
    engine.setDefaultAudioRouteToSpeakerphone(video);
    engine.joinChannel(this.params.token, this.params.channel, this.params.uid, {
      clientRoleType: ClientRoleType.ClientRoleBroadcaster,
      channelProfile: ChannelProfileType.ChannelProfileCommunication,
      publishMicrophoneTrack: true,
      publishCameraTrack: video,
      autoSubscribeAudio: true,
      autoSubscribeVideo: video,
    });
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
    const engine = this.engine;
    this.engine = null;
    if (!engine) return;
    try {
      engine.leaveChannel();
      engine.release();
    } catch {
      // Engine already released.
    }
  }
}
