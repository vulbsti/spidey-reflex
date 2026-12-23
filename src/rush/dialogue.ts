import type { Beat, Line, Run } from './run';
import duration from './durations.json';

type Scene = readonly Line[];
const chapters = [null, 'crane', 'canyon', 'train', 'broadway', 'tower'] as const;
const hits = {
  rail: [
    ['mRail', 'mRail2'],
    ['gRail', 'gRail2'],
  ],
  punch: [
    ['mDrone', 'mDrone2'],
    ['gDrone', 'gDrone2'],
  ],
  glider: [
    ['mGlider', 'mGlider2', 'mPaint', 'mLicense'],
    ['gGlider', 'gGlider2', 'gPaint', 'gSignal'],
  ],
  arm: [
    ['mArm', 'mArm2', 'mHand', 'mClaw'],
    ['gArm', 'gArm2', 'gHand', 'gClaw'],
  ],
  jump: [
    ['mGap', 'mGap2', 'mRoof', 'mSidewalk'],
    ['gGap', 'gGap2', 'gRoof', 'gSidewalk'],
  ],
  swing: [
    ['mWeb', 'mWeb2', 'mSupport', 'mLate'],
    ['gWeb', 'gWeb2', 'gSupport', 'gLate'],
  ],
} as const;

const taunts = {
  arm: [
    'ock1',
    'ock2',
    'ock3',
    'ock4',
    'ock5',
    'ock6',
    'ock7',
    'ock8',
    'ock9',
    'ock10',
    'ock11',
    'ock12',
  ],
  glider: ['gob2', 'gob1', 'gob3', 'gob4', 'gob5', 'gob6', 'gob7', 'gob8'],
} as const;
const retorts: Partial<Record<Line, Scene>> = {
  ock1: ['mMath', 'gMath'],
  ock2: ['mSnitch', 'gSnitch'],
  ock3: ['mBill', 'gBill'],
  ock4: ['mJumpBack', 'gJumpBack'],
  ock5: ['mGrade', 'gGrade'],
  ock6: ['mStill', 'gStill'],
  gob2: ['mEngine', 'gEngine'],
  gob1: ['mLesson', 'gLesson'],
  gob3: ['mEasy', 'gEasy'],
  gob4: ['mCamera', 'gCamera'],
};
function source({ kind, low }: Beat) {
  if (low) return 'rail';
  if (kind === 'jump' || kind === 'swing' || kind === 'punch') return kind;
  return kind === 'slide' || kind === 'vault' ? 'arm' : 'glider';
}

// One per play session. Count only dispatched clips, never cancelled replies.
export class DialogueHistory {
  private serial = 0;
  private played = new Map<Line, number>();
  age(id: Line) {
    return this.serial - (this.played.get(id) ?? -Infinity);
  }
  remember(id: Line) {
    this.played.set(id, ++this.serial);
  }
}

export class Dialogue {
  constructor(
    private attempt: number,
    private history = new DialogueHistory(),
  ) {}
  private until = -10;
  private queue: Line[] = [];
  private due = 0;
  private chapter = 0;
  private nextTaunt = 9;
  private nextHero = 16;
  private lastHit = -Infinity;
  private told = new Set<Line>();
  private challenge?: { beat: Beat; line: Line };
  private missedWeb = false;
  private callbacks = new Map<Line, number>();

  // Choose the least recently heard scene that fits, rotating ties on retries.
  private pick(pool: readonly Scene[], remaining: number) {
    let best: Scene | undefined;
    let oldest = 7; // Eight other clips must have played before any repeat.
    for (let i = 0; i < pool.length; i++) {
      const scene = pool[(i + this.attempt) % pool.length];
      if (this.told.has(scene[0])) continue;
      const age = Math.min(...scene.map((id) => this.history.age(id)));
      if (age <= oldest || scene.reduce((t, id) => t + duration[id] + 0.25, 0) > remaining)
        continue;
      best = scene;
      oldest = age;
    }
    return best;
  }

  private play(r: Run, scene: Scene) {
    const [id, ...rest] = scene;
    if (r.mode === 'Story') this.told.add(id);
    this.history.remember(id);
    r.line = id;
    this.until = r.t + duration[id];
    this.queue = rest;
    this.due = this.until + (rest[0] === 'bugle3' ? 0.32 : 0.15);
    if (id === 'band3' || id === 'bugle3') this.callbacks.set(id, this.until + 45);
    if (!r.over) r.onLine(id); // The finish screen plays a final hit itself.
  }

  private busy(r: Run) {
    // A late media start may outlast its measured duration. Bound the wait on playback errors.
    return r.t < this.until || (r.voiceBusy() && r.t < this.until + 1);
  }

  hit(r: Run, b: Beat) {
    this.queue = [];
    this.challenge = undefined;
    if (b.kind === 'swing') this.missedWeb = true;
    // Workout refills hearts indefinitely. A missed set shouldn't produce a
    // string of increasingly distressed warnings or drown out the music.
    const workout = r.mode === 'Workout';
    if (!r.over && r.t - this.lastHit < (workout ? 12 : 4)) return;
    if (workout && r.t < this.until + 1.5) return;
    const cause = source(b);
    const g = r.hero;
    const pool: Scene[] = [];
    if (!workout && !r.over && r.hearts === 1) {
      pool.push([g ? 'gLow' : 'mLow'], [g ? 'gLow2' : 'mLow2']);
    }
    if (!workout && !r.over && r.hearts > 1 && !g && cause === 'jump')
      pool.push(['mami1', 'mami2', 'mami3']);
    if (!r.over && r.hearts > 1 && !g && cause === 'glider' && r.t > 15)
      pool.push(['shoulder1', 'shoulder2']);
    if (b.combo?.size === 2 && b.combo.hit === 2) pool.push([g ? 'gDoubleMiss' : 'mDoubleMiss']);
    if (b.combo?.size === 3 && b.combo.hit === 3) pool.push([g ? 'gTripleMiss' : 'mTripleMiss']);
    for (const id of hits[cause][g]) pool.push([id]);
    pool.push([g ? 'gSave' : 'mSave'], [g ? 'gSave2' : 'mSave2']);
    const scene = this.pick(pool, r.over ? Infinity : r.duration - Math.max(r.t, this.until));
    if (r.over) r.line = undefined;
    if (!scene) return;
    this.lastHit = r.t;
    if (!r.over && this.busy(r)) {
      this.queue = [...scene];
      this.due = this.until + 0.12;
    } else this.play(r, scene);
  }

  clear(r: Run, b: Beat, restored = false) {
    if (this.challenge?.beat === b) {
      const reply = retorts[this.challenge.line]?.[r.hero];
      this.challenge = undefined;
      if ((r.mode !== 'Story' || r.t < 300) && reply && this.pick([[reply]], r.duration - r.t)) {
        this.queue = [reply];
        this.due = Math.max(r.t, this.until + 0.14);
      }
      return;
    }
    const lastLife = r.hearts === 1 && r.mode !== 'Workout';
    const retry = b.kind === 'swing' && this.missedWeb;
    if (b.kind === 'swing') this.missedWeb = false;
    if (
      this.queue.length ||
      r.t < this.until + 4 ||
      (r.t < this.nextHero && !restored && !retry && !lastLife) ||
      r.duration - r.t < 6
    )
      return;
    if (r.assisted && (b.kind === 'swing' || b.kind === 'punch')) return;
    // Leave space for the punchline on a double instead of starting a scene just before it.
    if (
      !r.assisted &&
      !this.told.has('band1') &&
      !b.combo &&
      r.beats
        .slice(r.index, r.index + 2)
        .some((next) => next.combo?.hit === 1 && next.combo.size === 2)
    )
      return;
    if (b.combo && (b.combo.hit !== b.combo.size || r.streak < b.combo.size)) return;

    const g = r.hero;
    const pool: Scene[] = [];
    const solos = (...ids: Line[]) => ids.forEach((id) => pool.push([id]));
    if (restored) {
      if (g) solos('gHeart', 'gHeart2');
      else solos('mHeart', 'mHeart2');
    }
    const streak = r.streak % 8 === 0;
    if (lastLife) {
      if (r.streak >= 3) pool.push(['breath1', 'breath2', 'breath3']);
    } else if (r.mode !== 'Story' || r.t < 300) {
      for (const [setup, at] of this.callbacks) {
        if (r.t >= at) pool.push(setup === 'band3' ? ['drums1', 'drums2'] : ['fridge1', 'fridge2']);
      }
      if (b.kind === 'swing') {
        if (retry) solos(g ? 'gRetry' : 'mRetry');
        if (r.stage === 3 && r.mode === 'Story') solos(g ? 'gTrain' : 'mTrain');
        pool.push(g ? ['photo1', 'photo2'] : ['physics1', 'physics2']);
        if (g) solos('gSwing', 'gSky', 'gRecord', 'gAir');
        else solos('mSwing', 'mSky', 'mRecord', 'mAir', 'mAir2');
      } else if (b.combo) {
        if (b.combo.size === 2) {
          pool.push(['band1', 'band2', 'band3']);
          if (g) solos('gDouble', 'gDouble2');
          else solos('mDouble', 'mDouble2');
        } else if (b.combo.size === 3) {
          if (g) solos('gTriple', 'gTriple2');
          else solos('mTriple', 'mTriple2');
        }
      } else if (source(b) === 'glider') {
        pool.push(['plates1', 'plates2', 'plates3']);
        if (g) solos('gDodge', 'gDodge2');
        else solos('mDodge', 'mDodge2');
      }
      if (streak) {
        pool.push(
          ['bugle1', 'bugle2', 'bugle3'],
          ['pass1', 'pass2'],
          g ? ['gClean', 'mReply'] : ['mClean', 'gReply'],
        );
      }
      if (b.kind === 'punch' && (!b.combo || b.combo.size > 3)) {
        if (g) solos('gPunch', 'gPunch2');
        else solos('mPunch', 'mPunch2');
      }
      if (source(b) === 'arm') {
        pool.push(['disarm1', 'disarm2']);
        if (b.kind === 'slide') solos(g ? 'gDuck' : 'mDuck', g ? 'gDuck2' : 'mDuck2');
        else solos(g ? 'gVault' : 'mVault', g ? 'gVault2' : 'mVault2');
      }
    }
    const scene = this.pick(pool, r.duration - r.t);
    if (!scene) return;
    if (scene[0] === 'drums1') this.callbacks.delete('band3');
    if (scene[0] === 'fridge1') this.callbacks.delete('bugle3');
    this.play(r, scene);
    this.nextHero = r.t + 25;
  }

  update(r: Run) {
    if (r.over || this.busy(r)) return;
    if (r.t > this.until + 0.35) r.line = undefined;
    if (this.queue.length) {
      if (r.t >= this.due) this.play(r, this.queue);
      return;
    }
    if (r.cardio && r.stage > this.chapter && r.t > this.until + 0.5 && r.t - r.miss >= 0.25) {
      const id = chapters[++this.chapter];
      if (id && this.history.age(id) >= 8) this.play(r, [id]);
      return;
    }
    if (
      r.duration - r.t < 12 ||
      r.t < this.nextTaunt ||
      r.t - r.miss < 0.25 ||
      r.t < this.until + 5 ||
      !r.next ||
      (r.hearts === 1 && r.mode !== 'Workout')
    )
      return;
    const eta = r.next.at - r.t;
    if (eta > 2.4 || eta < 1.85) return;
    const enemy = source(r.next);
    if (enemy !== 'arm' && enemy !== 'glider') return;
    // Give both villains a first turn on the shuffled route.
    const other = enemy === 'arm' ? 'glider' : 'arm';
    if (
      taunts[enemy].some((id) => this.told.has(id)) &&
      !taunts[other].some((id) => this.told.has(id))
    )
      return;
    const scene = this.pick(
      taunts[enemy].map((id) => [id]),
      r.duration - r.t,
    );
    if (!scene) return;
    this.challenge = { beat: r.next, line: scene[0] };
    this.play(r, scene);
    this.nextTaunt = r.t + 30;
  }
}
