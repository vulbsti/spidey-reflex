# Neightwatcher

The game ships four compressed Opus files. You can play without the original WAVs or any audio tools.

| File | Use |
|---|---|
| `intro.ogg` | 16-second lead-in under the opening call |
| `rhythm.ogg` | Drums, bass and percussion |
| `theme.ogg` | Guitar, keyboard, strings, synth and other instruments |
| `victory.ogg` | The closing notes under the final exchange |

The middle two files cover the same 40 bars. The build aligns the stems to the original drum markers, raises the bass stem and stretches both layers together to **104 BPM** while preserving pitch. This is done offline. The intro, dialogue and victory cues keep their original timing.

Web Audio starts the layers together, loops every 92.308 seconds and returns to the run's position after a pause. The final 26 bars cover the last minute of Story and Cardio. The rhythm recedes on swings and both layers drop under speech. Synthesized music covers loading or decode failure. The game keeps a separate 96 BPM movement clock, so the same 1.25 seconds separates punches even if the music is muted.

To rebuild from the original numbered stereo 48 kHz PCM16 stems, run this from the repository root with NumPy, FFmpeg with libopus, and the Rubber Band 3 command-line tool installed.

```sh
python3 art/score.py "/path/to/Neightwatcher Stems"
```

Keep the WAVs outside the checkout. To compare the two original pacing trials offline, `python3 art/rehearsal/build.py "/path/to/Neightwatcher Stems" trial.html` creates a standalone rehearsal. It uses the original experimental cue windows.

A single [optional replacement cue](../../../docs/blackout/README.md#optional-replacement-cues) named `pursuit` or `oscorp` overrides the adaptive mix for that section. Use one file per cue in MP3, WAV or Ogg format. Restart Vite or rebuild after changing files.
