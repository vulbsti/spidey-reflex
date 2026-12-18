import type { Lane } from '../types';

export type Mode = 'Story' | 'Endless' | 'Workout';
export type Pace = 'Cardio' | 'Steady';
export type Challenge =
  'left' | 'right' | 'center' | 'slide' | 'jump' | 'swing' | 'vault' | 'punch';
const setSizes = [2, 3, 4, 5, 6, 7, 8] as const;
type SetSize = (typeof setSizes)[number];
export type Beat = {
  at: number;
  kind: Challenge;
  width: number;
  side: number;
  combo?: { hit: number; size: SetSize };
  low?: boolean;
};

export const targets: Partial<Record<Challenge, Lane>> = { left: -1, center: 0, right: 1 };
export const isJump = (kind: Challenge) => kind === 'jump' || kind === 'vault';
export const canJump = (b: Beat) => isJump(b.kind) || !!b.low;
export const preview = 1.85;
export const finaleSeconds = 60;
const pulseSec = 60 / 96;
export const finishMargin = 3 * pulseSec;
const verticalLead = 0.9;
export const yellow: Record<Challenge, number> = {
  left: 1.15,
  center: 1.15,
  right: 1.15,
  jump: verticalLead,
  vault: verticalLead,
  slide: verticalLead,
  punch: 0.75,
  swing: 1.25,
};

// L/R/C are rider sweeps. Lowercase l/r are low rails with the same opening
// and an optional jump. These are the default lanes for a dodging player.
// After a jump, Run adjusts the following opening to be one step away.
const kinds: Record<string, Challenge> = {
  L: 'left',
  l: 'left',
  C: 'center',
  R: 'right',
  r: 'right',
  D: 'slide',
  V: 'vault',
  J: 'jump',
  S: 'swing',
  P: 'punch',
};

// Endless and Steady use four beats per slot. A dash leaves a slot open.
const endless = [
  'LCJPVDS-JPV-',
  'rCJVPDS-JPV-', // Midtown
  'VDrCPJVS-DJP',
  'LPVCJDPS-JV-', // Crane row
  'S-lCJPDS-VP-',
  'RCS-JPVS-DJ-', // Glass canyon
  'JPVLCXS-JPDV',
  'rCJVPDXJS-V-', // Express
  'lJCPVDS-JXVP',
  'DVRCPJXVS-J-', // Broadway
  'JXVlCDJPS-VP',
  'RCVJXDS-JPV-', // Oscorp
];
const steady = ['l-C-JP-S-DP-', 'P-J-R-C-S-V-', 'V-D-S-LPC-J-'];

// This is a movement clock, independent of the soundtrack. Each 30-second
// row uses 48 pulses. A dot adds recovery time and a swing takes eight pulses.
// B reserves 24 pulses for a boxing set and its neighboring obstacles.
const work = ['JVDBDSJ.', 'VDSJBD.V', 'JD.VDBSJ', 'VDBD.SJV'];
const push = ['D.JVDBD.JD.', 'JD.JD.VBD.J', 'VJD.BD.JVD.', 'D.VBD.JVD.J'];
const recovery = ['l.J.D.C.V.D.SJ.D.V.D.', 'J.D.R.V.C.D.SV.J.D.V.', 'V.D.r.J.C.D.SV.J.V.D.'];

// X uses two pulses between punches and three to reset. Longer sets replace
// moves inside the same half-row, so nothing after the set gets squeezed.
// Cardio opens a low rail after the set. Push puts a rider before the set.
const boxing: Record<SetSize, [string, string]> = {
  2: ['X.lVDCJV', 'RVDX.CJV'],
  3: ['X.lVDCJ.', 'RD.XCVJ.'],
  4: ['XlVDCJ', 'RDXCVJ'],
  5: ['X.lVDC', 'RV.DXC'],
  6: ['X.lDC.', 'R.DXC.'],
  7: ['XlDC', 'RDXC'],
  8: ['X.lC', 'RX.C'],
};

const cardioPulses: Record<string, number> = { '.': 1, S: 8 };
const intervals = [
  { name: 'Cardio', rows: work },
  { name: 'Push', rows: push },
  { name: 'Recovery', rows: recovery },
];
export const cardioPhase = (n: number) => intervals[n % intervals.length];
export const usesCardio = (mode: Mode, pace: Pace) =>
  mode === 'Story' || (mode === 'Workout' && pace === 'Cardio');

// Shuffle each group of seven independently. Use the run seed so that
// generating one row ahead or replaying the same route gives the same set.
function shuffle(seed: number, group: number) {
  const deck = [...setSizes];
  let state = (Math.floor(seed * 1e7) + group * 0x9e3779b9) >>> 0;
  for (let i = deck.length - 1; i > 0; i--) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const j = Math.floor((state / 0x100000000) * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function setSize(seed: number, index: number) {
  const group = Math.floor(index / setSizes.length);
  const deck = shuffle(seed, group);
  // Don't repeat a length across the boundary between shuffles.
  if (group && deck[0] === shuffle(seed, group - 1).at(-1)) [deck[0], deck[1]] = [deck[1], deck[0]];
  return deck[index % deck.length];
}

function row(n: number, mode: Mode, seed: number, cardio: boolean) {
  const pick = Math.sin(n * 97 + seed) * 0.5 + 0.5;
  const choose = (rows: string[]) =>
    rows[Math.min(rows.length - 1, Math.floor(pick * rows.length))];
  if (!cardio) {
    const section =
      mode === 'Workout' ? steady[n % steady.length] : n < 2 ? endless[n] : choose(endless);
    return { section, size: 2 as const };
  }

  const phase = n % intervals.length;
  // The first run starts four pulses in. Jump, duck, then read the count.
  const pattern = n === 0 ? 'JDBDSJ' : choose(cardioPhase(n).rows);
  if (phase === 2) return { section: pattern, size: 2 as const };
  const size = setSize(seed, Math.floor(n / 3) * 2 + phase);
  let block = boxing[size][phase];
  if (n > 0 && Math.sin(n * 43 + seed) < 0) block = block.replace('l', 'r').replace('R', 'L');
  return { section: pattern.replace('B', block), size };
}

export function phrase(n: number, mode: Mode, seed: number, pace: Pace = 'Cardio'): Beat[] {
  const cardio = usesCardio(mode, pace);
  const { section, size } = row(n, mode, seed, cardio);

  const beats: Beat[] = [];
  const start = n * 30 + (!cardio && n === 0 ? 1.5 : 0);
  let pulse = cardio && n > 0 ? 0 : 4;
  for (let i = 0; i < section.length; i++) {
    const c = section[i];
    const at = start + pulse * pulseSec;
    const side = (i + n) % 2 ? 1 : -1;
    if (c === 'X') {
      // Endless pairs straddle their original slot. Cardio starts on the beat.
      const first = cardio ? at : at - pulseSec;
      for (let j = 0; j < size; j++) {
        beats.push({
          at: first + j * 2 * pulseSec,
          kind: 'punch',
          width: 0,
          side: j % 2 ? -side : side,
          combo: { hit: j + 1, size },
        });
      }
      pulse += cardio ? (size - 1) * 2 + 3 : 4;
      continue;
    }
    pulse += cardio ? (cardioPulses[c] ?? 3) : 4;
    if (c === '-' || c === '.') continue;
    const kind = kinds[c];
    const width = kind === 'jump' ? 5.8 : kind === 'swing' ? 42 : 0;
    const beat: Beat = { at, kind, width, side };
    if (c === 'l' || c === 'r') beat.low = true;
    beats.push(beat);
  }
  return beats;
}
