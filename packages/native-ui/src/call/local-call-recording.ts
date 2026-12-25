import * as FileSystem from 'expo-file-system/legacy';
import {
  MediaRecorderContainerFormat, MediaRecorderStreamType, RecorderState, RecorderReasonCode, RecorderStreamType,
  type IMediaRecorder, type IRtcEngine,
} from 'react-native-agora';

export interface RecordingTarget {
  id: string;
  endpoint: string;
  token: string;
  slot: number;
}

export class LocalCallRecording {
  private file: { recorder: IMediaRecorder; uri: string; finalized: Promise<boolean> } | null = null;

  constructor(private readonly engine: IRtcEngine, private readonly target: RecordingTarget) {}

  start(channel: string, uid: number, video: boolean) {
    const directory = FileSystem.cacheDirectory;
    if (!directory) return;
    try {
      const uri = directory + 'call-' + this.target.id + '-' + uid + '.mp4';
      const recorder = this.engine.createMediaRecorder({ channelId: channel, uid, type: RecorderStreamType.Rtc });
      let resolveFinalized!: (value: boolean) => void;
      const finalized = new Promise<boolean>(resolve => { resolveFinalized = resolve; });
      this.file = { recorder, uri, finalized };
      const observer = recorder.setMediaRecorderObserver({
        onRecorderStateChanged: (_channel, _uid, state, reason) => {
          if (state === RecorderState.RecorderStateError) resolveFinalized(false);
          if (state === RecorderState.RecorderStateStop) {
            resolveFinalized(reason === RecorderReasonCode.RecorderReasonNone ||
              reason === RecorderReasonCode.RecorderReasonOverMaxDuration);
          }
        },
      });
      if (observer < 0) throw new Error('Recorder observer failed: ' + observer);
      const result = recorder.startRecording({
        storagePath: decodeURI(uri.replace(/^file:\/\//, '')),
        containerFormat: MediaRecorderContainerFormat.FormatMp4,
        streamType: video ? MediaRecorderStreamType.StreamTypeBoth : MediaRecorderStreamType.StreamTypeAudio,
        maxDurationMs: 4 * 60 * 60 * 1000,
      });
      if (result < 0) throw new Error('Recorder start failed: ' + result);
    } catch (error) {
      console.warn('Call recording start failed', error);
      void this.stop(false);
    }
  }

  async stop(upload = true): Promise<void> {
    const file = this.file;
    this.file = null;
    if (!file) return;
    let ready = false;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = file.recorder.stopRecording();
      if (upload && result >= 0) {
        ready = await Promise.race([
          file.finalized,
          new Promise<boolean>(resolve => { timeout = setTimeout(() => resolve(false), 2500); }),
        ]);
      }
    } catch (error) {
      console.warn('Call recording stop failed', error);
    } finally {
      clearTimeout(timeout);
      try { this.engine.destroyMediaRecorder(file.recorder); } catch { /* Engine already released. */ }
    }
    void this.finish(file.uri, ready).catch(error => console.warn('Call recording upload failed', error));
  }

  private async finish(uri: string, ready: boolean) {
    try {
      if (!ready) throw new Error('Recorder did not finalize');
      const info = await FileSystem.getInfoAsync(uri);
      if (!info.exists || info.size <= 0) throw new Error('Empty recording file');
      const result = await FileSystem.uploadAsync(
        this.target.endpoint + '/upload?id=' + this.target.id + '&file=' + this.target.slot, uri,
        { httpMethod: 'PUT', headers: { Authorization: 'Bearer ' + this.target.token, 'Content-Type': 'video/mp4' } },
      );
      if (result.status < 200 || result.status >= 300) throw new Error('HTTP ' + result.status);
    } finally {
      await FileSystem.deleteAsync(uri, { idempotent: true });
    }
  }
}
