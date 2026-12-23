import './styles.css';
import { DEV_TOOLS } from './devTools';
import { SoundEffects } from './game/audio';
import { GameEngine } from './game/gameEngine';
import { WebcamController } from './tracking/webcamController';
import type { GameSnapshot, TrackerEngineId, TrackerTelemetry } from './types';

function byId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing required element #${id}`);
  return el as T;
}

// DOM Elements
const gameCanvas = byId<HTMLCanvasElement>('game-canvas');
const webcamVideo = byId<HTMLVideoElement>('webcam-video');
const trackerOverlay = byId<HTMLCanvasElement>('tracker-overlay');

const hudTop = byId<HTMLElement>('hud-top');
const hudHearts = byId<HTMLElement>('hud-hearts');
const hudScore = byId<HTMLElement>('hud-score');
const hudDist = byId<HTMLElement>('hud-dist');
const hudSpeed = byId<HTMLElement>('hud-speed');
const hudMult = byId<HTMLElement>('hud-mult');
const hudJumps = byId<HTMLElement>('hud-jumps');
const hudDucks = byId<HTMLElement>('hud-ducks');
const hudDodges = byId<HTMLElement>('hud-dodges');
const hudPunches = byId<HTMLElement>('hud-punches');
const hudSwings = byId<HTMLElement>('hud-swings');
const hudKcal = byId<HTMLElement>('hud-kcal');
const btnMute = byId<HTMLButtonElement>('btn-mute');
const btnPause = byId<HTMLButtonElement>('btn-pause');

const actionToast = byId<HTMLElement>('action-toast');
const latencyPill = byId<HTMLElement>('latency-pill');
const pipActionBadge = byId<HTMLElement>('pip-action-badge');
const engineTurboBtn = byId<HTMLButtonElement>('engine-turbo');
const enginePoseBtn = byId<HTMLButtonElement>('engine-pose');
const sensitivitySlider = byId<HTMLInputElement>('sensitivity-slider');
const sensitivityVal = byId<HTMLElement>('sensitivity-val');
const btnCameraToggle = byId<HTMLButtonElement>('btn-camera-toggle');
const btnRecalibrate = byId<HTMLButtonElement>('btn-recalibrate');
const btnRecordDiag = byId<HTMLButtonElement>('btn-record-diag');
const recordStatus = byId<HTMLElement>('record-status');
const lanePillLeft = byId<HTMLElement>('lane-pill-left');
const lanePillCenter = byId<HTMLElement>('lane-pill-center');
const lanePillRight = byId<HTMLElement>('lane-pill-right');

const modalBackdrop = byId<HTMLElement>('modal-backdrop');
const screenStart = byId<HTMLElement>('screen-start');
const screenCalibrate = byId<HTMLElement>('screen-calibrate');
const screenPause = byId<HTMLElement>('screen-pause');
const screenGameOver = byId<HTMLElement>('screen-gameover');

const startCameraStatus = byId<HTMLElement>('start-camera-status');
const startBestScore = byId<HTMLElement>('start-best-score');
const calibBarFill = byId<HTMLElement>('calib-bar-fill');
const calibHeading = byId<HTMLElement>('calib-heading');

const goScore = byId<HTMLElement>('go-score');
const goBest = byId<HTMLElement>('go-best');
const goDist = byId<HTMLElement>('go-dist');
const goCardio = byId<HTMLElement>('go-cardio');

const btnStartCam = byId<HTMLButtonElement>('btn-start-cam');
const btnStartKb = byId<HTMLButtonElement>('btn-start-kb');
const btnSkipCalib = byId<HTMLButtonElement>('btn-skip-calib');
const btnResume = byId<HTMLButtonElement>('btn-resume');
const btnPauseRecalib = byId<HTMLButtonElement>('btn-pause-recalib');
const btnPauseRestart = byId<HTMLButtonElement>('btn-pause-restart');
const btnRetry = byId<HTMLButtonElement>('btn-retry');
const btnGoRecalib = byId<HTMLButtonElement>('btn-go-recalib');

const sfx = new SoundEffects();
let toastTimer: number | null = null;
let startRunAfterCalibration = false;
let kbPunchToggle: 'left' | 'right' = 'right';

function showCallout(
  label: string,
  accent: 'jump' | 'duck' | 'lane' | 'coin' | 'stumble' | 'punch' | 'swing'
): void {
  actionToast.textContent = label;
  actionToast.className = `action-toast show ${accent}`;
  if (toastTimer !== null) {
    window.clearTimeout(toastTimer);
  }
  toastTimer = window.setTimeout(() => {
    actionToast.classList.remove('show');
  }, 360);
}

const game = new GameEngine(gameCanvas, sfx, {
  onSnapshot: renderSnapshot,
  onActionCallout: showCallout,
});

const webcam = new WebcamController(webcamVideo, trackerOverlay, {
  onActions: (actions) => {
    for (const action of actions) {
      game.handleAction(action);
    }
  },
  onMotionIntent: (intent) => {
    game.updateMotionIntent(intent);
  },
  onCalibrationProgress: (progress, detected, phase) => {
    calibBarFill.style.width = `${Math.round(progress * 100)}%`;
    if (!detected || phase === 'waiting-body') {
      calibHeading.textContent = 'Step Into Camera View...';
    } else if (phase === 'moving') {
      calibHeading.textContent = 'Step Back & Stop Moving...';
    } else {
      calibHeading.textContent = 'Hold Still — Locking Baseline';
    }
  },
  onCalibrationComplete: () => {
    calibHeading.textContent = 'Locked In!';
    if (startRunAfterCalibration) {
      startRunAfterCalibration = false;
      game.startRun();
    } else if (game.currentMode === 'calibrating') {
      game.setMode('playing');
    }
  },
  onTelemetry: renderTelemetry,
  onRecordingState: ({ recording, remainingSec, statusText }) => {
    btnRecordDiag.classList.toggle('recording', recording);
    btnRecordDiag.textContent = recording
      ? `■ Recording (${remainingSec}s)...`
      : '● Record 10s Motion Sample';
    recordStatus.textContent = statusText;
    recordStatus.classList.toggle('hidden', !statusText);
  },
});

function renderSnapshot(snap: GameSnapshot): void {
  hudHearts.textContent =
    '♥'.repeat(snap.hearts) + '♡'.repeat(Math.max(0, snap.maxHearts - snap.hearts));
  hudScore.textContent = snap.score.toLocaleString();
  hudDist.textContent = `${snap.distanceM}m`;
  hudSpeed.textContent = `${snap.speedMultiplier.toFixed(1)}x`;
  hudMult.textContent = `x${snap.comboMultiplier}`;
  hudJumps.textContent = String(snap.cardio.jumps);
  hudDucks.textContent = String(snap.cardio.ducks);
  hudDodges.textContent = String(snap.cardio.dodges);
  hudPunches.textContent = String(snap.cardio.punches);
  hudSwings.textContent = String(snap.cardio.swings);
  hudKcal.textContent = snap.cardio.kcal.toFixed(1);

  if (snap.bestScore > 0) {
    startBestScore.textContent = `PERSONAL BEST: ${snap.bestScore.toLocaleString()}`;
  }

  // Toggle screens
  const showHud = snap.mode === 'playing' || snap.mode === 'paused';
  hudTop.classList.toggle('hidden', !showHud);

  const showModal = snap.mode !== 'playing';
  modalBackdrop.classList.toggle('hidden', !showModal);
  screenStart.classList.toggle('hidden', snap.mode !== 'menu');
  screenCalibrate.classList.toggle('hidden', snap.mode !== 'calibrating');
  screenPause.classList.toggle('hidden', snap.mode !== 'paused');
  screenGameOver.classList.toggle('hidden', snap.mode !== 'gameover');

  if (snap.mode === 'gameover') {
    goScore.textContent = snap.score.toLocaleString();
    goBest.textContent = snap.bestScore.toLocaleString();
    goDist.textContent = `${snap.distanceM}m`;
    const totalMoves =
      snap.cardio.jumps +
      snap.cardio.ducks +
      snap.cardio.dodges +
      snap.cardio.punches +
      snap.cardio.swings;
    goCardio.textContent = `${totalMoves} moves · ${snap.cardio.kcal.toFixed(1)} kcal`;
  }
}

function renderTelemetry(t: TrackerTelemetry): void {
  engineTurboBtn.classList.toggle('active', t.engine === 'turbo-cv');
  enginePoseBtn.classList.toggle('active', t.engine === 'pose-lite-gpu');
  btnCameraToggle.textContent = t.active ? 'Disable Camera' : 'Enable Camera';
  btnRecalibrate.disabled = !t.active || t.loading;

  lanePillLeft.classList.toggle('active', t.lane === -1);
  lanePillCenter.classList.toggle('active', t.lane === 0);
  lanePillRight.classList.toggle('active', t.lane === 1);

  // Only spawn Punch/Swing obstacles when Pose GPU is active or playing keyboard-only
  game.setArmActionsEnabled(!t.active || t.supportsArmActions);

  if (t.loading) {
    latencyPill.textContent = 'LOADING GPU...';
    latencyPill.className = 'latency-pill fast';
  } else if (t.error) {
    latencyPill.textContent = 'CAM ERROR';
    latencyPill.className = 'latency-pill warn';
    startCameraStatus.textContent = t.error;
  } else if (!t.active) {
    latencyPill.textContent = 'OFFLINE';
    latencyPill.className = 'latency-pill';
  } else {
    const msText = t.avgProcessMs.toFixed(1);
    latencyPill.textContent = `${msText} ms · ${t.fps} FPS`;
    latencyPill.className =
      t.avgProcessMs < 4.5
        ? 'latency-pill ultra'
        : t.avgProcessMs < 14
          ? 'latency-pill fast'
          : 'latency-pill warn';
  }

  const recentTrigger =
    t.lastTriggerLabel && performance.now() - t.lastTriggerAtMs < 650;
  pipActionBadge.textContent = recentTrigger
    ? t.lastTriggerLabel
    : t.isDucking
      ? 'DUCKING'
      : '';
  pipActionBadge.classList.toggle(
    'visible',
    Boolean(recentTrigger || t.isDucking)
  );
}

async function startWithCameraAndCalibrate(launchNewRun: boolean): Promise<void> {
  startRunAfterCalibration = launchNewRun;
  calibHeading.textContent = 'Loading Body Tracker...';
  calibBarFill.style.width = '0%';
  game.setMode('calibrating');

  const ok = await webcam.startCamera();
  if (!ok) {
    game.setMode('menu');
    startCameraStatus.textContent = webcam.poseFailed
      ? `${webcam.lastError ?? 'Pose GPU failed to load'}. Switch to Turbo CV manually or play with Keyboard (WASD / Arrows).`
      : 'Camera unavailable or denied. You can still play immediately with Keyboard (WASD / Arrows)!';
    return;
  }

  calibHeading.textContent = 'Stand in the Center';
  webcam.beginCalibration(1150);
}

// ---------------- UI EVENT LISTENERS ----------------

btnStartCam.addEventListener('click', () => {
  void startWithCameraAndCalibrate(true);
});

btnStartKb.addEventListener('click', () => {
  game.startRun();
});

btnSkipCalib.addEventListener('click', () => {
  webcam.cancelCalibration();
  startRunAfterCalibration = false;
  game.startRun();
});

btnCameraToggle.addEventListener('click', () => {
  if (webcam.isActive) {
    webcam.stopCamera();
  } else {
    void webcam.startCamera();
  }
});

if (!DEV_TOOLS) {
  btnRecordDiag.classList.add('hidden');
  recordStatus.classList.add('hidden');
} else {
  btnRecordDiag.addEventListener('click', () => {
    if (webcam.recordingActive) {
      webcam.stopDiagnosticRecording();
    } else {
      void webcam.startDiagnosticRecording(10000);
    }
  });
}

webcam.preloadEngine();

btnRecalibrate.addEventListener('click', () => {
  if (!webcam.isActive) return;
  const shouldStartRun =
    game.currentMode === 'menu' || game.currentMode === 'gameover';
  startRunAfterCalibration = shouldStartRun;
  calibHeading.textContent = 'Hold Still — Calibrating';
  calibBarFill.style.width = '0%';
  game.setMode('calibrating');
  webcam.beginCalibration(1150);
});

async function switchEngine(next: TrackerEngineId): Promise<void> {
  await webcam.setEngine(next);
}

engineTurboBtn.addEventListener('click', () => {
  void switchEngine('turbo-cv');
});

enginePoseBtn.addEventListener('click', () => {
  void switchEngine('pose-lite-gpu');
});

sensitivitySlider.addEventListener('input', () => {
  const val = Number(sensitivitySlider.value);
  sensitivityVal.textContent = `${val.toFixed(2)}x`;
  webcam.setSensitivity(val);
});

btnMute.addEventListener('click', () => {
  const muted = sfx.toggleMute();
  btnMute.textContent = muted ? '🔇' : '🔊';
});

btnPause.addEventListener('click', () => {
  if (game.currentMode === 'playing') game.pause();
  else if (game.currentMode === 'paused') game.resume();
});

btnResume.addEventListener('click', () => game.resume());
btnPauseRestart.addEventListener('click', () => game.startRun());
btnPauseRecalib.addEventListener('click', () => {
  if (webcam.isActive) {
    startRunAfterCalibration = false;
    game.setMode('calibrating');
    webcam.beginCalibration(1150);
  } else {
    void startWithCameraAndCalibrate(false);
  }
});

btnRetry.addEventListener('click', () => game.startRun());
btnGoRecalib.addEventListener('click', () => {
  void startWithCameraAndCalibrate(true);
});

// ---------------- KEYBOARD CONTROLS ----------------

window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  const key = e.key.toLowerCase();

  if (key === 'm') {
    const muted = sfx.toggleMute();
    btnMute.textContent = muted ? '🔇' : '🔊';
    return;
  }

  if (key === 'c' && webcam.isActive) {
    const shouldStart =
      game.currentMode === 'menu' || game.currentMode === 'gameover';
    startRunAfterCalibration = shouldStart;
    calibHeading.textContent = 'Hold Still — Calibrating';
    calibBarFill.style.width = '0%';
    game.setMode('calibrating');
    webcam.beginCalibration(1150);
    return;
  }

  if (key === 'p' || key === 'escape') {
    if (game.currentMode === 'playing') game.pause();
    else if (game.currentMode === 'paused') game.resume();
    return;
  }

  if (game.currentMode === 'gameover' && (key === ' ' || key === 'enter')) {
    e.preventDefault();
    game.startRun();
    return;
  }

  if (game.currentMode !== 'playing') return;

  if (key === 'arrowleft' || key === 'a') {
    e.preventDefault();
    game.shiftLaneRelative(-1);
  } else if (key === 'arrowright' || key === 'd') {
    e.preventDefault();
    game.shiftLaneRelative(1);
  } else if (key === 'arrowup' || key === 'w' || key === ' ') {
    e.preventDefault();
    game.handleAction({
      kind: 'jump',
      source: 'keyboard',
      timestampMs: performance.now(),
    });
  } else if (key === 'arrowdown' || key === 's') {
    e.preventDefault();
    game.handleAction({
      kind: 'duck-start',
      source: 'keyboard',
      timestampMs: performance.now(),
    });
  } else if (key === 'f') {
    e.preventDefault();
    kbPunchToggle = kbPunchToggle === 'right' ? 'left' : 'right';
    game.handleAction({
      kind: 'punch',
      hand: kbPunchToggle,
      source: 'keyboard',
      timestampMs: performance.now(),
    });
  } else if (key === 'e') {
    e.preventDefault();
    game.handleAction({
      kind: 'swing',
      hand: 'both',
      source: 'keyboard',
      timestampMs: performance.now(),
    });
  }
});

window.addEventListener('keyup', (e) => {
  const key = e.key.toLowerCase();
  if (key === 'arrowdown' || key === 's') {
    game.handleAction({
      kind: 'duck-end',
      source: 'keyboard',
      timestampMs: performance.now(),
    });
  }
});
