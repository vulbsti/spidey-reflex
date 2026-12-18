# Reflex — Blackout

The default game is **[Spider-Man • Blackout](docs/blackout/README.md)**, a full-body rooftop chase to Oscorp Tower with Miles Morales and Gwen Stacy. Choose a six-minute mission, an endless run or a timed workout. Step around or jump over amber rails, dodge the rider and punch the ringed drones with either hand (F on keyboard). Story and Workout’s Cardio mode share the opening and obstacle pacing, with jumps, ducks and shuffled sets of two to eight punches. The [play guide](docs/blackout/README.md#playing) covers the controls, workout intensity, timing reports and the adaptive Neightwatcher soundtrack. The classic game remains at [classic.html](classic.html).

## Classic runner

Real-time, webcam-tracked 3D cardio endless runner built with **Three.js**, **MediaPipe BlazePose Lite (WebGL GPU)**, and **TypeScript + Vite**.

Step or hop left/right, jump over low barriers, and duck under overhead laser gates — tracked live in your browser (~5–6 ms GPU inference) with zero backend latency.

## Quick Start

```bash
npm install
npm run dev
```

Open the local Vite URL in Chrome or Edge and choose Classic runner for the original game, click **Start with Webcam**, step ~1.5–2.5 m back until your shoulders & torso are visible, hold still for ~0.75 s to lock calibration, and run!

Keyboard controls (`A/D` or `←/→`, `W/↑/Space` Jump, `S/↓` Duck, `P/Esc` Pause, `M` Mute, `C` Calibrate) are always active alongside webcam tracking.

## Scripts

- `npm run dev` — Start local Vite dev server (includes `/api/save-diagnostic-*` dev middleware for 10 s motion sample recordings)
- `npm test` — Run unit & biomechanics regression tests (Vitest)
- `npm run build` — Type-check (`tsc --noEmit`) and build production bundle

## Engineering Notes

See [docs/motion-capture-and-game-feel.md](docs/motion-capture-and-game-feel.md) for everything learned about low-latency webcam pose tracking, human cardio biomechanics, calibration, and eliminating "experiential lag" through game feel.

## Dialogue and voices

Before writing or recording any character line, read the [voice and tone guide](docs/blackout/voice-guide.md). It covers the cast (Miles is voiced by **Andray**), how each character talks, and the recording steps.

## Workflow

`main` is the synced branch. All changes land through pull requests:

```bash
git fetch origin
git worktree add .worktrees/<name> -b <branch> origin/main
# commit in the worktree, push the branch, open a PR against main
```
