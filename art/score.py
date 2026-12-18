"""Make the small game files from the owner's Neightwatcher WAV stems.

From the project root, with NumPy and FFmpeg installed, run
python3 art/score.py "/path/to/Neightwatcher Stems"
"""
from pathlib import Path
import subprocess
import sys
import wave

import numpy as np

source = Path(sys.argv[1])
output = Path('src/rush/music')
rate = 48000
frames = 100 * rate
# The kick gradually accelerates. Follow the same downbeats for both
# submixes and keep all forty bars on a 96 BPM clock.
bars = [0, 8, 16, 20, 28, 32, 40]
downbeats = [20.115, 40.115, 60.085, 70.055, 89.965, 99.845, 119.665]
grid = np.interp(np.arange(frames), np.array(bars) * 2.5 * rate, np.array(downbeats) * rate)
left = grid.astype(np.int32)
fraction = (grid - left).astype(np.float32)[:, None]


def group(numbers):
    mix = None
    for i in numbers:
        path, = source.glob(f'{i} *.wav')
        with wave.open(str(path)) as w:
            if (w.getframerate(), w.getnchannels(), w.getsampwidth()) != (rate, 2, 2):
                raise ValueError(f'Expected stereo 48 kHz PCM16 in {path}')
            track = np.frombuffer(w.readframes(w.getnframes()), '<i2').reshape(-1, 2)
            if mix is None:
                mix = np.zeros(track.shape, np.float32)
            mix += track
    return mix / 32768


def loop(mix):
    aligned = mix[left] * (1 - fraction) + mix[left + 1] * fraction
    # Crossfade into the pickup just before the first kick so replaying
    # the loop never inserts a fade to silence or a second drum transient.
    count = int(.10 * rate)
    start = left[0]
    fade = np.linspace(0, 1, count, dtype=np.float32)[:, None]
    aligned[-count:] += (mix[start - count:start] - aligned[-count:]) * fade
    return aligned


def encode(name, signal):
    print(name, len(signal) / rate, 'seconds, peak', np.max(np.abs(signal)))
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'f32le', '-ar', str(rate),
                    '-ac', '2', '-i', '-', '-c:a', 'libopus', '-b:a', '96k', '-vbr', 'on',
                    '-application', 'audio', output / f'{name}.ogg'],
                   input=signal.astype('<f4').tobytes(), check=True)


def cue(mix, start, duration):
    section = mix[round(start * rate):round((start + duration) * rate)].copy()
    section[:2400] *= np.linspace(0, 1, 2400)[:, None]
    section[-12000:] *= np.linspace(1, 0, 12000)[:, None]
    return section * (.78 / np.max(np.abs(section)))


rhythm = group([1, 2, 5])  # drums, bass and percussion
theme = group([3, 4, 6, 7, 8])  # leave the vocal range open for dialogue
encode('intro', cue(theme + rhythm, 4.115, 16))
encode('victory', cue(theme + rhythm, 124.61, 6.75))
encode('rhythm', loop(rhythm))
encode('theme', loop(theme))
