import * as FileSystem from 'expo-file-system/legacy';
import {
  MediaRecorderContainerFormat, MediaRecorderStreamType, RecorderStreamType,
  type IMediaRecorder, type IRtcEngine,
} from 'react-native-agora';

export interface RecordingTarget {
  id: string;
  endpoint: string;
  token: string;
}

export class LocalCallRecording {
  private files: Array<{ recorder: IMediaRecorder; uri: string }> = [];

  constructor(private readonly engine: IRtcEngine, private readonly target: RecordingTarget) {}

  start(channel: string, uids: number[], video: boolean) {
    const directory = FileSystem.cacheDirectory;
    if (!directory) return;
    try {
      for (const uid of uids) {
        const uri = directory + 'call-' + this.target.id + '-' + uid + '.mp4';
        const recorder = this.engine.createMediaRecorder({ channelId: channel, uid, type: RecorderStreamType.Rtc });
        this.files.push({ recorder, uri });
        const result = recorder.startRecording({
          storagePath: decodeURI(uri.replace(/^file:\/\//, '')),
          containerFormat: MediaRecorderContainerFormat.FormatMp4,
          streamType: video ? MediaRecorderStreamType.StreamTypeBoth : MediaRecorderStreamType.StreamTypeAudio,
          maxDurationMs: 4 * 60 * 60 * 1000,
        });
        if (result < 0) throw new Error('Recorder start failed');
      }
    } catch {
      this.stop(false);
    }
  }

  stop(upload = true) {
    const files = this.files;
    this.files = [];
    for (const { recorder } of files) {
      try { recorder.stopRecording(); } catch { /* Call can still end normally. */ }
      try { this.engine.destroyMediaRecorder(recorder); } catch { /* Already released. */ }
    }
    void this.finish(files.map(file => file.uri), upload).catch(() => undefined);
  }

  private async finish(uris: string[], upload: boolean) {
    try {
      if (upload && uris.length === 2) {
        for (const [index, uri] of uris.entries()) {
          const result = await FileSystem.uploadAsync(
            this.target.endpoint + '/upload?id=' + this.target.id + '&file=' + index, uri,
            { httpMethod: 'PUT', headers: { Authorization: 'Bearer ' + this.target.token, 'Content-Type': 'video/mp4' } },
          );
          if (result.status < 200 || result.status >= 300) break;
        }
      }
    } finally {
      await Promise.allSettled(uris.map(uri => FileSystem.deleteAsync(uri, { idempotent: true })));
    }
  }
}
