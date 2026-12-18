# Neightwatcher

The game ships four compressed Opus files. You can play without the original WAVs or any audio tools.

| File | Use |
|---|---|
| `intro.ogg` | 16-second lead-in under the opening call |
| `rhythm.ogg` | Drums, bass and percussion |
| `theme.ogg` | Guitar, keyboard, strings, synth and other instruments |
| `victory.ogg` | The closing notes under the final exchange |

The middle two files cover the same 40 bars of the owner's track. The build aligns both to 96 BPM using the same drum markers. The Web Audio sources start together, loop every 100 seconds and restart at the run's position after a pause. At 5:00 in Story they cue the final 60 seconds. The mix softens the rhythm on swings and ducks both layers under speech. A synthesized backing covers loading or decode failure.

To rebuild from the original numbered stereo 48 kHz PCM16 stems, run this from the repository root with NumPy and FFmpeg with libopus installed.

```sh
python3 art/score.py "/path/to/Neightwatcher Stems"
```

Keep the WAVs outside the checkout. To compare the two original pacing trials offline, `python3 art/rehearsal/build.py "/path/to/Neightwatcher Stems" trial.html` creates a standalone rehearsal. It uses the original experimental cue windows.

A single [optional replacement cue](../../../docs/blackout/README.md#optional-replacement-cues) named `pursuit` or `oscorp` overrides the adaptive mix for that section. Use one file per cue in MP3, WAV or Ogg format. Restart Vite or rebuild after changing files.
