import './style.css';
import { DEV_TOOLS } from '../devTools';
import { WebcamController } from '../tracking/webcamController';
import type { Lane, PlayerActionEvent } from '../types';
import { Run, speed, stageNames, type Physics, type Mode, type Line } from './run';
import { cardioPhase, preview, targets, usesCardio, yellow, type Pace } from './route';
import { Scene } from './scene';
import { Score } from './sound';
import lines from './lines.json';
import duration from './durations.json';
import { DialogueHistory } from './dialogue';

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const show = (id: string, on: boolean) => {
  el(id).hidden = !on;
};
const text = (id: string, s: string) => {
  if (el(id).textContent !== s) el(id).textContent = s;
};
const click = (id: string, fn: () => void) => {
  el(id).onclick = fn;
};
const sound = new Score();
let world: Scene, run: Run, physics: Physics;
type State = 'home' | 'calibrate' | 'intro' | 'live' | 'pause' | 'finish';
let state: State = 'home',
  mode: Mode = 'Story',
  hero = 0,
  intro = true;
const dialogueHistory = new DialogueHistory();
let attempt = 0;
let voiceWait = 0;
let time = 0,
  elapsed = 0,
  previous = 0,
  token = 0,
  lastSeen = 0,
  calibResume = false,
  ready = false,
  qualityStep = 0,
  highLatencySince = 0,
  camStartedAt = 0,
  fallbackOffered = false;
const bestKey = () => {
  const version = run.cardio ? 'v3' : 'v2';
  const workout = mode === 'Workout' ? '-' + run.pace + '-' + run.duration : '';
  return 'reflex-blackout-' + version + '-' + mode + workout;
};
function cues(ids: Line[], start: number, gap: number): [number, Line][] {
  return ids.map((id) => {
    const at = start;
    start += duration[id] + gap;
    return [at, id];
  });
}
const queue = cues(['screen', 'wave', 'grid', 'drain', 'mission', 'go'], 0.06, 0.18);
const ending = cues(['reply', 'call'], duration.win + 0.22, 0.36);
function caption(id?: Line) {
  show('speech', !!id);
  if (id) text('speech', lines[id].join('   /   '));
}
function setState(s: State) {
  state = s;
  voiceWait = 0;
  if (s === 'home' && ready) world.title(new Run(physics, mode), hero);
  elapsed = 0;
  previous = performance.now();
  show('home', s === 'home');
  show('story', s === 'intro');
  show('panel', ['pause', 'calibrate', 'finish'].includes(s));
  show('controls', s === 'live');
  show('hud', s === 'live');
  show('camView', webcam.isActive && (s === 'calibrate' || s === 'live'));
  el('camView').classList.toggle('large', s === 'calibrate');
  el('panel').className =
    s === 'calibrate' ? 'calibrating' : s === 'finish' && run?.victory ? 'won' : '';
  if (DEV_TOOLS) {
    show('timing', (s === 'pause' || s === 'finish') && run.timing.entries.length > 0);
  }
  show('settings', s === 'pause' && webcam.isActive);
  show('poseBtn', s === 'pause' && webcam.isActive && webcam.currentEngine === 'turbo-cv');
  show('fallbackBtn', fallbackOffered && webcam.currentEngine === 'pose-lite-gpu' && s === 'live');
  if (s !== 'home') show('homeFallback', false);
  show('restart', s !== 'calibrate');
  show('resume', s !== 'finish');
  caption();
  sound.stop();
  if (s === 'live') {
    lastSeen = performance.now();
    highLatencySince = 0;
    run.held = false;
    run.intent = undefined;
  }
}
function panel(tag: string, title: string, body: string) {
  text('tag', tag);
  text('heading', title);
  text('message', body);
}
function summary() {
  const a = run.stats;
  text(
    'stats',
    Math.floor(run.t) +
      's  /  ' +
      a.steps +
      ' dodges  ·  ' +
      a.jumps +
      ' jumps  ·  ' +
      a.slides +
      ' slides  ·  ' +
      a.punches +
      ' punches  ·  ' +
      a.swings +
      ' swings',
  );
}
function pause(lost = false) {
  if (state !== 'live') return;
  setState('pause');
  summary();
  panel(
    'Chase paused',
    lost ? 'Tracking lost' : 'Take a breath',
    lost
      ? 'Step back into view, or recalibrate.'
      : 'Move with A/D, jump with Space, duck with S, punch with F, swing with E. Q switches heroes.',
  );
  text('resume', 'Resume');
}
function finish() {
  setState('finish');
  summary();
  const best = Math.max(run.score, Number(localStorage.getItem(bestKey()) || 0));
  localStorage.setItem(bestKey(), String(best));
  panel(
    mode + ' / ' + Math.round(run.distance) + ' m',
    run.victory ? 'Grid restored' : 'Wave caught you',
    run.score + ' points  ·  ' + run.best + ' clean in a row  ·  Best ' + best + ' pts',
  );
  if (run.victory) {
    sound.victory();
    caption('win');
    sound.say('win');
  } else if (run.line) {
    caption(run.line);
    sound.say(run.line);
  }
}
const selectedPace = () =>
  mode === 'Workout' ? (el<HTMLSelectElement>('pace').value as Pace) : 'Cardio';
function begin() {
  run = new Run(
    physics,
    mode,
    mode === 'Workout' ? Number(el<HTMLSelectElement>('minutes').value) * 60 : 360,
    attempt++,
    selectedPace(),
    dialogueHistory,
  );
  run.hero = hero;
  run.assisted = webcam.isActive && webcam.currentEngine === 'turbo-cv';
  run.onSound = (s) => sound.effect(s);
  run.voiceBusy = () => sound.isSpeaking;
  run.onLine = (id) => sound.say(id);
  time = 0;
  setState(run.cardio && intro ? 'intro' : 'live');
}
function skip() {
  if (state !== 'intro') return;
  setState('live');
}
const webcam = new WebcamController(document.querySelector('video')!, el('overlay'), {
  onActions(actions) {
    for (const a of actions) {
      if (state === 'live') run.action(a);
      else if (state === 'finish' && elapsed > 2 && a.kind === 'jump') begin();
    }
  },
  onMotionIntent(i) {
    if (state === 'live') run.observe(i);
  },
  onTelemetry(t) {
    const now = performance.now();
    if (t.detected) lastSeen = now;
    const modeLabel = t.supportsArmActions ? 'POSE' : 'FAST (LOW ACC)';
    const devStats =
      DEV_TOOLS && t.active && t.avgProcessMs > 0
        ? ' · ' + t.avgProcessMs.toFixed(1) + 'ms · ' + t.fps + 'fps'
        : '';
    text(
      'tracker',
      modeLabel +
        devStats +
        ' / ' +
        (t.detected ? t.lastTriggerLabel || 'READY' : 'FINDING YOU'),
    );
    // Gradually reduce Three.js rendering cost first if Pose GPU is overloaded;
    // only offer a manual switch to faster/lower-accuracy tracking as a last resort.
    if (
      state === 'live' &&
      t.active &&
      t.engine === 'pose-lite-gpu' &&
      t.avgProcessMs > 0 &&
      now - camStartedAt > 3000
    ) {
      const limit = qualityStep === 0 ? 22 : qualityStep === 1 ? 24 : 25;
      if (t.avgProcessMs > limit) {
        if (highLatencySince === 0) highLatencySince = now;
        const elapsedSlow = now - highLatencySince;
        if (qualityStep === 0 && elapsedSlow >= 2500) {
          qualityStep = 1;
          world.setQualityScale(0.75);
          highLatencySince = 0;
        } else if (qualityStep === 1 && elapsedSlow >= 3500) {
          qualityStep = 2;
          world.setQualityScale(0.55);
          highLatencySince = 0;
        } else if (qualityStep >= 2 && elapsedSlow >= 3500 && !fallbackOffered) {
          fallbackOffered = true;
          show('fallbackBtn', true);
        }
      } else if (t.avgProcessMs < 16) {
        highLatencySince = 0;
      }
    }
    if (state === 'live' && t.detected && run.lane !== t.lane)
      run.action({
        kind: 'lane',
        lane: t.lane,
        source: 'webcam',
        timestampMs: now,
      });
  },
  onCalibrationProgress(p, found) {
    text('heading', found ? 'Hold still · ' + Math.floor(p * 100) + '%' : 'Step into view');
  },
  onCalibrationComplete() {
    if (state !== 'calibrate') return;
    if (calibResume) setState('live');
    else begin();
  },
});
async function calibrate(resume: boolean) {
  calibResume = resume;
  const id = ++token;
  setState('calibrate');
  text('stats', '');
  text('resume', 'Use keyboard');
  panel(
    'Motion setup',
    'Camera setup',
    'Stand back until your head, torso and overhead reach fit in frame. Center yourself and hold still.',
  );
  const ok = await webcam.startCamera();
  if (id !== token) {
    webcam.stopCamera();
    return;
  }
  if (!ok) {
    if (resume) {
      setState('live');
      pause(true);
      if (webcam.poseFailed) {
        panel(
          'Motion setup',
          'Pose GPU unavailable',
          'Pose GPU could not start on this device. Resume with keyboard or return to Menu to try faster (low accuracy) mode.',
        );
      }
    } else {
      setState('home');
      if (webcam.poseFailed) {
        text(
          'status',
          'Pose GPU could not start on this device. Use keyboard or switch to faster (low accuracy) mode.',
        );
        show('homeFallback', true);
      } else {
        text('status', 'Camera unavailable. Allow camera access in your browser or use keyboard.');
        show('homeFallback', false);
      }
    }
    return;
  }
  camStartedAt = performance.now();
  highLatencySince = 0;
  fallbackOffered = false;
  show('fallbackBtn', false);
  show('homeFallback', false);
  show('camView', true);
  webcam.beginCalibration(1100);
}
function resume() {
  if (state === 'calibrate') {
    token++;
    webcam.cancelCalibration();
    webcam.stopCamera();
    if (!calibResume) {
      begin();
      return;
    }
    run.assisted = false;
  }
  setState('live');
}
function choose(group: string, fn: (index: number, b: HTMLButtonElement) => void) {
  const buttons = el(group).querySelectorAll('button');
  buttons.forEach(
    (b, i) =>
      (b.onclick = () => {
        buttons.forEach((q) => q.setAttribute('aria-pressed', String(q === b)));
        fn(i, b);
      }),
  );
}
choose('heroes', (i) => {
  hero = i;
  if (ready) world.title(new Run(physics, mode), hero);
});
choose('modes', (_, b) => {
  mode = b.textContent as Mode;
  text(
    'detail',
    mode === 'Story'
      ? '6 MIN • CARDIO • 3 LIVES'
      : mode === 'Endless'
        ? 'NO FINISH LINE • 3 LIVES'
        : 'TIMED SESSION • UNLIMITED LIVES',
  );
  show('workout', mode === 'Workout');
  updateIntroToggle();
});
function updateIntroToggle() {
  show('introToggle', usesCardio(mode, selectedPace()));
}
el('pace').onchange = updateIntroToggle;
click('introToggle', () => {
  intro = !intro;
  text('introToggle', 'Intro ' + (intro ? 'on' : 'off'));
});
click('help', () => el<HTMLDialogElement>('manual').showModal());
click('close', () => el<HTMLDialogElement>('manual').close());
click('cam', () => {
  sound.start();
  void calibrate(false);
});
click('kb', () => {
  sound.start();
  begin();
});
click('skip', skip);
click('pause', () => pause());
click('resume', resume);
click('recal', () => void calibrate(true));
el<HTMLInputElement>('sensitivity').oninput = (e) =>
  webcam.setSensitivity(Number((e.target as HTMLInputElement).value));
click('restart', begin);
async function switchToLowAccuracy() {
  fallbackOffered = false;
  show('fallbackBtn', false);
  show('homeFallback', false);
  await webcam.setEngine('turbo-cv');
  if (state === 'home') {
    sound.start();
    void calibrate(false);
    return;
  }
  run.assisted = true;
  if (webcam.isActive) {
    void calibrate(true);
  }
}
click('fallbackBtn', () => void switchToLowAccuracy());
click('homeFallback', () => void switchToLowAccuracy());
click('poseBtn', () => {
  void (async () => {
    qualityStep = 0;
    highLatencySince = 0;
    fallbackOffered = false;
    world.setQualityScale(1);
    const ok = await webcam.setEngine('pose-lite-gpu');
    if (ok) {
      run.assisted = false;
      camStartedAt = performance.now();
      show('poseBtn', false);
      void calibrate(true);
    }
  })();
});
if (DEV_TOOLS) {
  show('classicLink', true);
  click('timing', () => {
    const data = JSON.stringify(
      {
        mode,
        pace: run.pace,
        seed: run.seed,
        seconds: run.t,
        input: webcam.isActive ? webcam.currentEngine : 'keyboard',
        entries: run.timing.entries,
      },
      null,
      2,
    );
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
    a.download = 'blackout-timing-' + Date.now() + '.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
} else {
  el('timing')?.remove();
  el('classicLink')?.remove();
}
click('exit', () => {
  token++;
  webcam.cancelCalibration();
  webcam.stopCamera();
  setState('home');
});
function mute() {
  sound.stop();
  text('audio', sound.fx.toggleMute() ? 'Muted' : 'Sound on');
}
click('audio', mute);
click('switch', () => run.switchHero());
const keyAction = (kind: PlayerActionEvent['kind'], lane?: Lane) =>
  run.action({ kind, lane, source: 'keyboard', timestampMs: performance.now() });
window.addEventListener('keydown', (e) => {
  if (e.repeat || state === 'home') return;
  const k = e.key.toLowerCase();
  if (k === 'm') {
    mute();
    return;
  }
  if (state === 'intro' && [' ', 'enter', 'escape'].includes(k)) {
    e.preventDefault();
    skip();
    return;
  }
  if (state === 'finish' && (k === ' ' || k === 'enter')) {
    e.preventDefault();
    begin();
    return;
  }
  if (state === 'pause' && (k === 'p' || k === 'escape')) {
    resume();
    return;
  }
  if (state !== 'live') return;
  e.preventDefault();
  if (k === 'escape' || k === 'p') pause();
  if (k === 'q') run.switchHero();
  if (k === 'c' && webcam.isActive) void calibrate(true);
  if (k === 'a' || k === 'arrowleft') keyAction('lane', Math.max(-1, run.lane - 1) as Lane);
  if (k === 'd' || k === 'arrowright') keyAction('lane', Math.min(1, run.lane + 1) as Lane);
  if (['w', 'arrowup', ' '].includes(k)) keyAction('jump');
  if (k === 's' || k === 'arrowdown') keyAction('duck-start');
  if (k === 'e') keyAction('swing');
  if (k === 'f')
    run.action({
      kind: 'punch',
      hand: run.strike?.side === 1 ? 'left' : 'right',
      source: 'keyboard',
      timestampMs: performance.now(),
    });
});
window.addEventListener('keyup', (e) => {
  if (state === 'live' && ['s', 'arrowdown'].includes(e.key.toLowerCase())) keyAction('duck-end');
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause();
});
window.addEventListener('resize', () => {
  world?.resize();
  if (ready && state === 'home') world.title(new Run(physics, mode), hero);
});
const labels = {
  left: '← Left',
  right: 'Right →',
  center: '↔ Center',
  jump: '↑ Jump',
  vault: '↑ Jump',
  slide: '↓ Duck',
  swing: '↗ Swing',
  punch: 'Punch',
};
function hud() {
  const b = run.next,
    dt = b?.at - run.t;
  text('stage', stageNames[run.stage]);
  show('objective', run.mode !== 'Endless');
  const phase = run.cardio ? cardioPhase(Math.floor(run.t / 30)).name : run.pace;
  if (run.mode === 'Story')
    text('objective', phase + '  /  ' + Math.ceil((run.duration - run.t) * speed) + ' M TO OSCORP');
  text(
    'points',
    (run.hero ? 'GWEN' : 'MILES') + '  /  ' + run.score + ' PTS  ·  ' + run.streak + ' CLEAN',
  );
  if (run.mode === 'Workout') {
    const remaining = Math.ceil(run.duration - run.t);
    text('health', Math.floor(remaining / 60) + ':' + String(remaining % 60).padStart(2, '0'));
    text('objective', phase);
  } else text('health', '♥'.repeat(run.hearts) + '♡'.repeat(3 - run.hearts));
  el('progress').firstElementChild!.setAttribute(
    'style',
    'width:' + (run.mode === 'Endless' ? (run.t % 60) / 60 : run.t / run.duration) * 100 + '%',
  );
  const struck = b && run.strike?.beat === b;
  const visible = b && dt <= preview && run.flight?.beat !== b && !struck;
  const burst = run.strike && run.t - run.strike.time < 0.35;
  show('cue', !!visible || !!burst);
  if (visible || burst) {
    const cue = el('cue');
    const auto = run.assisted && (b?.kind === 'swing' || b?.kind === 'punch');
    const punch = b?.kind === 'punch';
    const inLane = !!b && targets[b.kind] === run.lane;
    const hint = b?.low
      ? 'or ↑ Jump'
      : b && targets[b.kind] !== undefined
        ? 'Dodge only'
        : punch && !auto
          ? webcam.isActive
            ? 'Either hand'
            : 'F'
          : '';
    const now = !!visible && dt <= yellow[b.kind];
    if (visible && !burst) run.timing.cue(b, run.t, now);
    const label = burst
      ? 'Smash!'
      : inLane
        ? 'Hold ' + b.kind
        : auto
          ? 'Auto ' + b.kind
          : b.combo
            ? 'Punch ' + b.combo.hit + '/' + b.combo.size
            : labels[b.kind];
    if (cue.firstElementChild!.textContent !== label) cue.firstElementChild!.textContent = label;
    const sub = cue.querySelector('small')!;
    const help = burst || inLane ? '' : hint;
    if (sub.textContent !== help) sub.textContent = help;
    cue.querySelector('i')!.style.width = (burst ? 0 : (1 - dt / preview) * 100) + '%';
    cue.classList.toggle('now', now && !burst);
    cue.classList.toggle('in-lane', inLane && !burst);
    cue.classList.toggle('rail', !!b?.low);
    cue.classList.toggle('punch', punch && !auto);
    cue.classList.toggle('smash', !!burst);
  }
  el('ouch').style.opacity = String(Math.max(0, 1 - (run.t - run.miss) * 2));
  caption(run.line);
  text(
    'controlsHint',
    run.line
      ? ''
      : run.t - run.miss < 1
        ? 'Hit!  Keep moving'
        : run.t < 3
          ? run.assisted
            ? 'STEP  •  JUMP  •  DUCK  •  AUTOMATIC PUNCHES AND SWINGS'
            : webcam.isActive
              ? 'STEP  •  JUMP  •  DUCK  •  PUNCH  •  REACH UP'
              : 'A / D   MOVE      SPACE   JUMP      S   DUCK      F   PUNCH      E   SWING'
          : '',
  );
}
function frame(now: number) {
  requestAnimationFrame(frame);
  if (!ready || state === 'home' || state === 'pause' || state === 'calibrate') return;
  const dt = Math.min(0.12, Math.max(0, (now - previous) / 1000));
  previous = now;
  // Give a late-starting recording time to finish before the next cut.
  // A stalled media request must never lock the player in the opening.
  if (
    (state === 'intro' || (state === 'finish' && run.victory)) &&
    sound.isSpeaking &&
    voiceWait < 1 &&
    (state === 'intro' ? queue : ending).some(([at]) => elapsed < at && elapsed + dt >= at)
  ) {
    voiceWait += dt;
    return;
  }
  voiceWait = 0;
  time += dt;
  elapsed += dt;
  if (state === 'finish') {
    if (!run.victory) {
      if (run.line && elapsed > duration[run.line] + 0.35) caption();
      return;
    }
    const end = ending[1][0] + duration.call + 0.4;
    if (elapsed > end) {
      caption();
      return;
    }
    for (const [at, id] of ending)
      if (elapsed >= at && elapsed - dt < at) {
        caption(id);
        sound.say(id);
      }
  } else {
    if (state === 'intro') {
      sound.update(run, elapsed);
      text(
        'shot',
        elapsed < 3.4
          ? 'Manhattan  /  20:47'
          : elapsed < 6.1
            ? 'Green Goblin'
            : elapsed < 9
              ? 'Doctor Octopus'
              : elapsed < 13.6
                ? 'Emergency channel  /  Midtown'
                : 'Objective  /  Reach Oscorp Tower',
      );
      for (const [at, id] of queue)
        if (elapsed >= at && elapsed - dt < at) {
          caption(id);
          sound.say(id);
        }
      if (elapsed >= 16) skip();
    } else {
      if (webcam.isActive && now - lastSeen > 1700) {
        pause(true);
        return;
      }
      for (let left = dt; left > 0; left -= 1 / 90) run.tick(Math.min(1 / 90, left), now);
      if (!run.over) sound.update(run, null);
      hud();
      if (run.over) finish();
    }
  }
  world.render(run, time, state === 'intro' ? elapsed : null, elapsed);
}
async function loadPhysics(): Promise<Physics> {
  const res = fetch('/flight.wasm');
  const wasm =
    typeof WebAssembly.instantiateStreaming === 'function'
      ? await WebAssembly.instantiateStreaming(res).catch(async () =>
          WebAssembly.instantiate(await (await fetch('/flight.wasm')).arrayBuffer()),
        )
      : await WebAssembly.instantiate(await (await res).arrayBuffer());
  return wasm.instance.exports as unknown as Physics;
}
async function init() {
  for (const id of ['cam', 'kb']) el<HTMLButtonElement>(id).disabled = true;
  try {
    world = new Scene(el('view'));
    [physics] = await Promise.all([loadPhysics(), world.ready]);
    run = new Run(physics, 'Story');
    world.title(run, hero);
    ready = true;
    for (const id of ['cam', 'kb']) el<HTMLButtonElement>(id).disabled = false;
    text('status', 'Pose GPU  /  Camera stays on this device');
    // Warm up Pose GPU WASM & model in the background so camera startup is near-instant.
    webcam.preloadEngine();
    requestAnimationFrame(frame);
  } catch (err) {
    text('status', 'Could not load the 3D scene. Check WebGL 2 and reload.');
    console.error(err);
  }
}
void init();
