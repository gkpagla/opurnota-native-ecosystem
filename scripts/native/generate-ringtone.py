"""Generate Opurnota's original short two-pulse chime. Requires ffmpeg to encode Vorbis."""
import math
import pathlib
import struct
import subprocess
import tempfile
import wave

target = pathlib.Path(__file__).resolve().parents[2] / 'packages/call-native/android/src/main/res/raw/opurnota_ring.ogg'
target.parent.mkdir(parents=True, exist_ok=True)
rate = 22050
with tempfile.TemporaryDirectory() as directory:
    wav_path = pathlib.Path(directory) / 'ring.wav'
    with wave.open(str(wav_path), 'wb') as output:
        output.setparams((1, 2, rate, 0, 'NONE', 'not compressed'))
        samples = []
        for i in range(rate * 4):
            t = i / rate
            pulse = t if t < 0.8 else t - 1.05
            active = 0 <= pulse < 0.8 and (t < 0.8 or t >= 1.05)
            envelope = min(1, max(0, pulse) / 0.025) * max(0, min(1, (0.8 - pulse) / 0.18)) if active else 0
            tone = sum(math.sin(2 * math.pi * f * t) for f in (523.25, 659.25, 783.99)) / 3
            samples.append(struct.pack('<h', int(16000 * envelope * tone)))
        output.writeframes(b''.join(samples))
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', str(wav_path), '-c:a', 'libvorbis', '-q:a', '2', str(target)], check=True)
print(target)
