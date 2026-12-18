"""Make the small game files from the owner's Neightwatcher WAV stems.

From the project root, with NumPy, FFmpeg and Rubber Band 3 installed, run
python3 art/score.py "/path/to/Neightwatcher Stems"
"""
from pathlib import Path
import subprocess
import sys
import tempfile
import wave

import numpy as np

source = Path(sys.argv[1])
output = Path('src/rush/music')
tempo = 104  # Keep in sync with chaseBpm in src/rush/music.ts.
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


def mid_side(pairs):
    # Work on the center and sides separately so the kick stays centered.
    out = np.empty_like(pairs)
    out[:, ::2] = (pairs[:, ::2] + pairs[:, 1::2]) * .5
    out[:, 1::2] = (pairs[:, ::2] - pairs[:, 1::2]) * .5
    return out


def chase(rhythm, theme):
    # Keep all four channels on ONE time map. Two independent stretches can
    # place drum attacks and guitar pickups on slightly different frames.
    pad = 5 * rate  # two extra bars from each end, removed after stretching
    pairs = np.column_stack((loop(rhythm), loop(theme)))
    padded = np.pad(pairs, ((pad, pad), (0, 0)), mode='wrap')
    signal = mid_side(padded * .6)
    with tempfile.TemporaryDirectory() as tmp:
        src, dst = (Path(tmp) / f'{name}.wav' for name in ('input', 'output'))
        subprocess.run(['ffmpeg', '-loglevel', 'error', '-f', 'f32le', '-ar', str(rate),
                        '-ac', '4', '-i', '-', '-c:a', 'pcm_f32le', src],
                       input=signal.astype('<f4').tobytes(), check=True)
        subprocess.run(['rubberband', '-q', '-3', '-T', f'96:{tempo}', src, dst], check=True)
        data = subprocess.check_output(['ffmpeg', '-loglevel', 'error', '-i', dst,
                                        '-f', 'f32le', '-'])
    stretched = np.frombuffer(data, '<f4').reshape(-1, 4)
    if abs(len(stretched) - round(len(signal) * 96 / tempo)) > 1:
        raise ValueError('Unexpected stretch length. Check the Rubber Band version.')
    # Invert M/S and restore the headroom reserved before stretching.
    stereo = mid_side(stretched) / .3
    start, length = round(pad * 96 / tempo), round(frames * 96 / tempo)
    section = stereo[start:start + length].copy()
    # Match the final samples to the actual pickup before the first kick.
    count = round(.04 * rate)
    fade = np.linspace(0, 1, count, dtype=np.float32)[:, None]
    section[-count:] += (stereo[start - count:start] - section[-count:]) * fade
    if not np.all(np.isfinite(section)) or np.max(np.abs(section)) >= 1:
        raise ValueError('Invalid or clipping music layer')
    return section[:, :2], section[:, 2:]


def encode(name, signal, bitrate='96k'):
    print(name, len(signal) / rate, 'seconds, peak', np.max(np.abs(signal)))
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'f32le', '-ar', str(rate),
                    '-ac', '2', '-i', '-', '-c:a', 'libopus', '-b:a', bitrate, '-vbr', 'on',
                    '-application', 'audio', output / f'{name}.ogg'],
                   input=signal.astype('<f4').tobytes(), check=True)


def cue(mix, start, duration):
    section = mix[round(start * rate):round((start + duration) * rate)].copy()
    section[:2400] *= np.linspace(0, 1, 2400)[:, None]
    section[-12000:] *= np.linspace(1, 0, 12000)[:, None]
    return section * (.78 / np.max(np.abs(section)))


# Keep the intro and ending at their original pitch, speed and dialogue levels.
rhythm = group([1, 2, 5])
theme = group([3, 4, 6, 7, 8])
encode('intro', cue(theme + rhythm, 4.115, 16))
encode('victory', cue(theme + rhythm, 124.61, 6.75))

# Give the bass its own lift without EQ on the voices or effects.
rhythm, theme = chase(group([1, 5]) * 1.06 + group([2]) * 1.33, theme)
encode('rhythm', rhythm, '128k')
encode('theme', theme, '128k')
