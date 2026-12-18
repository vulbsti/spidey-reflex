import type { LiveMotionIntent, PlayerActionEvent } from '../types';
import { isJump, targets, type Beat } from './route';

// Times are relative to scheduled contact on the game clock. Only input
// processing time uses the real clock. Pausing must not look like lag.
type Result = 'clear' | 'miss' | 'motion-assist' | 'auto';
type Entry = {
  kind: Beat['kind'];
  targetSec: number;
  cueMs?: number;
  yellowMs?: number;
  intentMs?: number;
  inputMs?: number;
  inputSource?: PlayerActionEvent['source'];
  sampleToHandlerMs?: number;
  acceptedMs?: number;
  judgedMs?: number;
  result?: Result;
};
const offset = (b: Beat, t: number) => Math.round((t - b.at) * 1000);

export function matchesAction(b: Beat, event: PlayerActionEvent) {
  const lane = targets[b.kind];
  if (lane !== undefined) return event.kind === 'lane' && event.lane === lane;
  if (isJump(b.kind)) return event.kind === 'jump';
  if (b.kind === 'slide') return event.kind === 'duck-start';
  return event.kind === b.kind;
}

export function matchesMotion(b: Beat, intent: LiveMotionIntent, lane: number) {
  if (!intent.active) return false;
  const target = targets[b.kind];
  if (target !== undefined)
    return !!intent.shiftingLaneDir && target - lane === intent.shiftingLaneDir;
  if (isJump(b.kind)) return intent.isRisingForJump;
  if (b.kind === 'slide') return intent.isDroppingForDuck;
  if (b.kind === 'punch') return intent.isPunchingForward && !intent.handsOverhead;
  return intent.handsOverhead;
}

export class Timing {
  readonly entries: Entry[] = [];
  private current?: Entry;

  private entry(b: Beat) {
    return (this.current ??= { kind: b.kind, targetSec: b.at });
  }
  cue(b: Beat, t: number, yellow: boolean) {
    const row = this.entry(b);
    row.cueMs ??= offset(b, t);
    if (yellow) row.yellowMs ??= offset(b, t);
  }
  motion(b: Beat, t: number) {
    this.entry(b).intentMs ??= offset(b, t);
  }
  input(b: Beat, t: number, e: PlayerActionEvent) {
    if (!matchesAction(b, e)) return;
    const row = this.entry(b);
    if (row.inputMs !== undefined) return;
    row.inputMs = offset(b, t);
    row.inputSource = e.source;
    if (e.source === 'webcam')
      row.sampleToHandlerMs = Math.max(0, Math.round(performance.now() - e.timestampMs));
  }
  accept(b: Beat, t: number) {
    this.entry(b).acceptedMs ??= offset(b, t);
  }
  finish(b: Beat, t: number, result: Result) {
    const row = this.entry(b);
    row.judgedMs = offset(b, t);
    row.result = result;
    this.entries.push(row);
    if (this.entries.length > 1024) this.entries.shift();
    this.current = undefined;
  }
}
