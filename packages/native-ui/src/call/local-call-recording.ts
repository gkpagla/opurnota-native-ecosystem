import * as FileSystem from 'expo-file-system/legacy';
import {
  MediaRecorderContainerFormat, MediaRecorderStreamType, RecorderState, RecorderStreamType,
  type IMediaRecorder, type IRtcEngine,
} from 'react-native-agora';

export interface RecordingTarget {
  id: string;
  endpoint: string;
  token: string;
  slot: number;
}

/** How long to wait for Agora to finish writing the mp4 after stopRecording before giving up. */
const FINALIZE_MS = 6000;

export class LocalCallRecording {
  private files: Array<{ recorder: IMediaRecorder; uri: string; stopped: Promise<void>; markStopped: () => void }> = [];

  constructor(private readonly engine: IRtcEngine, private readonly target: RecordingTarget) {}

  /** Tells the server why this phone's file did not arrive (shown in admin Session Recordings). Never throws. */
  private async report(reason: string) {
    try {
      await fetch(this.target.endpoint + '/fail', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + this.target.token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: this.target.id, error: 'slot' + this.target.slot + ':' + reason }),
      });
    } catch { /* Best effort. */ }
  }

  start(channel: string, uid: number, video: boolean) {
    const directory = FileSystem.cacheDirectory;
    if (!directory) { void this.report('no_cache_dir'); return; }
    try {
      const uri = directory + 'call-' + this.target.id + '-' + uid + '.mp4';
      const recorder = this.engine.createMediaRecorder({ channelId: channel, uid, type: RecorderStreamType.Rtc });
      let markStopped = () => undefined as void;
      const stopped = new Promise<void>(resolve => { markStopped = resolve; });
      recorder.setMediaRecorderObserver({
        onRecorderStateChanged: (_channel, _uid, state, reason) => {
          if (state === RecorderState.RecorderStateError) void this.report('recorder_error_' + reason);
          if (state === RecorderState.RecorderStateStop || state === RecorderState.RecorderStateError) markStopped();
        },
      });
      this.files.push({ recorder, uri, stopped, markStopped });
      const result = recorder.startRecording({
        storagePath: decodeURI(uri.replace(/^file:\/\//, '')),
        containerFormat: MediaRecorderContainerFormat.FormatMp4,
        streamType: video ? MediaRecorderStreamType.StreamTypeBoth : MediaRecorderStreamType.StreamTypeAudio,
        maxDurationMs: 4 * 60 * 60 * 1000,
      });
      if (result < 0) throw new Error('start_' + result);
    } catch (error) {
      void this.report(error instanceof Error ? error.message : 'start_failed');
      void this.stop(false);
    }
  }

  /**
   * Stops, WAITS until Agora has finished writing the mp4, then uploads. The caller must not release the engine
   * before the returned promise settles, or the file stays empty.
   */
  async stop(upload = true): Promise<void> {
    const files = this.files;
    this.files = [];
    try {
      for (const { recorder } of files) {
        try { recorder.stopRecording(); } catch { /* Call can still end normally. */ }
      }
      await Promise.all(files.map(file => Promise.race([file.stopped, new Promise<void>(resolve => setTimeout(resolve, FINALIZE_MS))])));
      for (const { recorder } of files) {
        try { this.engine.destroyMediaRecorder(recorder); } catch { /* Already released. */ }
      }
    } catch { /* Fall through to upload/cleanup. */ }
    void this.finish(files.map(file => file.uri), upload).catch(() => undefined);
  }

  private async finish(uris: string[], upload: boolean) {
    try {
      if (!upload) return;
      if (uris.length !== 1) { await this.report('files_' + uris.length); return; }
      const uri = uris[0]!;
      const info = await FileSystem.getInfoAsync(uri);
      if (!info.exists || !('size' in info) || !info.size) { await this.report('empty_file'); return; }
      const result = await FileSystem.uploadAsync(
        this.target.endpoint + '/upload?id=' + this.target.id + '&file=' + this.target.slot, uri,
        { httpMethod: 'PUT', headers: { Authorization: 'Bearer ' + this.target.token, 'Content-Type': 'video/mp4' } },
      );
      if (result.status < 200 || result.status >= 300) await this.report('upload_' + result.status);
    } catch (error) {
      await this.report('upload_' + (error instanceof Error ? error.message.slice(0, 40) : 'failed'));
    } finally {
      await Promise.allSettled(uris.map(uri => FileSystem.deleteAsync(uri, { idempotent: true })));
    }
  }
}
