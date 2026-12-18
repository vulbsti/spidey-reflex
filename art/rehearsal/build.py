"""Recreate the offline A/B trial with NumPy and ffmpeg.

python3 art/rehearsal/build.py "/path/to/Neightwatcher Stems" trial.html
"""
import base64
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import wave

import numpy as np

stems, target = map(Path, sys.argv[1:])
rate = 48000
t = np.arange(rate * 60) / rate


def ramp(a, b):
    return 0.5 - 0.5 * np.cos(np.pi * np.clip((t - a) / (b - a), 0, 1))


air = sum(ramp(a - .16, a + .18) - ramp(a + 2.37, a + 2.81) for a in [19, 47.5])
mix = np.zeros((len(t), 2))
for i in range(1, 9):
    path, = stems.glob(f'{i} *.wav')
    with wave.open(str(path)) as w:
        assert (w.getframerate(), w.getnchannels(), w.getsampwidth()) == (rate, 2, 2)
        w.setpos(int(11.695 * rate))
        signal = np.frombuffer(w.readframes(len(t)), dtype='<i2').reshape(-1, 2) / 32768.
    gain = 1 - air * {1: .8, 2: .58, 3: .22, 5: .8, 6: -.22, 7: -.15}.get(i, 0)
    mix += signal * gain[:, None]
mix *= ((ramp(0, 1.1) - ramp(58.1, 60)) * .83 / np.max(abs(mix)))[:, None]

with TemporaryDirectory() as scratch:
    audio = Path(scratch) / 'mix.mp3'
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-f', 'f32le', '-ar', str(rate),
                    '-ac', '2', '-i', '-', '-b:a', '192k', audio],
                   input=mix.astype('f').tobytes(), check=True)
    html = Path(__file__).with_name('trial.html').read_text()
    target.write_text(html.replace('MP3DATA', base64.b64encode(audio.read_bytes()).decode()))
