import type { Beat, Line, Run } from './run';

const mistakes = {
  rail: [['mSave'], ['gSave']],
  punch: [['mGlider2', 'mSave'], ['gSave']],
  glider: [
    ['mGlider', 'mGlider2', 'mSave'],
    ['gGlider', 'gGlider2', 'gSave'],
  ],
  arm: [
    ['mArm', 'mArm2', 'mSave'],
    ['gArm', 'gArm2', 'gSave'],
  ],
  jump: [
    ['mGap', 'mGap2', 'mSave'],
    ['gGap', 'gGap2', 'gSave'],
  ],
  swing: [
    ['mWeb', 'mWeb2', 'mSave'],
    ['gWeb', 'gWeb2', 'gSave'],
  ],
} as const;
const taunts = { glider: ['gob2', 'gob3', 'gob1'], arm: ['ock1', 'ock2', 'ock3'] } as const;
const chapters = [null, 'crane', 'canyon', 'train', 'broadway', 'tower'] as const;

function source({ kind, low }: Beat) {
  if (low) return 'rail';
  if (kind === 'jump' || kind === 'swing' || kind === 'punch') return kind;
  return kind === 'slide' || kind === 'vault' ? 'arm' : 'glider';
}

// Use game time so that a paused game can't accumulate late replies.
export class Dialogue {
  constructor(private attempt: number) {}
  private last = -30;
  private pending?: { id: Line; at: number };
  private turns = new Map<string, number>();
  private chapter = 0;
  private nextTaunt = 9;
  private nextCelebration = 16;
  private lastHit = -10;

  private pick(key: string, pool: readonly Line[]): Line {
    const turn = this.turns.get(key) ?? this.attempt;
    this.turns.set(key, turn + 1);
    return pool[turn % pool.length];
  }
  private speak(r: Run, id: Line, reply?: Line) {
    r.line = id;
    this.last = r.t;
    this.pending = reply ? { id: reply, at: r.t + 2.85 } : undefined;
    r.onLine(id);
  }
  hit(r: Run, b: Beat) {
    // A failed dodge cancels the comeback to the villain who caught us.
    this.pending = undefined;
    if (r.t - this.lastHit < 4 && !r.over) return;
    this.lastHit = r.t;
    const cause = source(b);
    const id = this.pick(cause + r.hero, mistakes[cause][r.hero]);
    if (r.over) {
      // The finish screen owns playback after the chase mix stops.
      r.line = id;
    } else if (r.t - this.last < 2.75) {
      this.pending = { id, at: this.last + 2.75 };
    } else this.speak(r, id);
  }
  clear(r: Run, b: Beat) {
    if (b.combo && b.combo.hit < b.combo.size) return;
    if (r.duration - r.t < 6 || this.pending || r.t < this.nextCelebration || r.t - this.last < 6)
      return;
    if (r.streak >= 8 && r.streak % 8 === 0) {
      this.speak(r, r.hero ? 'gClean' : 'mClean', r.hero ? 'mReply' : 'gReply');
    } else if (b.kind === 'swing' && !r.assisted) {
      this.speak(r, r.hero ? 'gSwing' : 'mSwing');
    } else return;
    this.nextCelebration = r.t + 36;
  }
  update(r: Run) {
    if (r.over) return;
    if (r.t - this.last > 3.2) r.line = undefined;
    if (this.pending && r.t >= this.pending.at) this.speak(r, this.pending.id);
    if (r.cardio && r.stage > this.chapter && r.t - this.last > 3.3) {
      const id = chapters[r.stage];
      this.chapter = r.stage;
      if (id) this.speak(r, id);
    }
    if (
      r.duration - r.t < 6 ||
      this.pending ||
      r.t < this.nextTaunt ||
      r.t - this.last < 8 ||
      !r.next
    )
      return;
    const eta = r.next.at - r.t;
    if (eta > 2.4 || eta < 1.85) return;
    const enemy = source(r.next);
    if (enemy !== 'arm' && enemy !== 'glider') return;
    // A shuffled route can offer many more arms than riders. Give each
    // villain a first turn before letting either repeat.
    const other = enemy === 'arm' ? 'glider' : 'arm';
    if (this.turns.has(enemy) && !this.turns.has(other)) return;
    const line = this.pick(enemy, taunts[enemy]);
    const reply =
      line === 'ock1'
        ? r.hero
          ? 'gMath'
          : 'mMath'
        : line === 'gob2'
          ? r.hero
            ? 'gEngine'
            : 'mEngine'
          : undefined;
    this.speak(r, line, reply);
    this.nextTaunt = r.t + 17;
  }
}
