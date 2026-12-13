import { describe, expect, it } from 'vitest';
import type { LiveMotionIntent } from '../types';
import {
  chooseFairOpenLane,
  type CollisionObstacle,
  evaluateObstacleContact,
  getRunwayMultiplier,
  type PlayerCollisionState,
} from './collisionLogic';

function makePlayer(
  overrides: Partial<PlayerCollisionState> = {}
): PlayerCollisionState {
  return {
    x: 0,
    y: 0,
    targetLane: 0,
    isDucking: false,
    isSwinging: false,
    laneWidth: 2.65,
    ...overrides,
  };
}

function makeIntent(
  overrides: Partial<LiveMotionIntent> = {}
): LiveMotionIntent {
  return {
    timestampMs: 1000,
    active: true,
    vx: 0,
    vy: 0,
    upDisp: 0,
    dxNorm: 0,
    isRisingForJump: false,
    isDroppingForDuck: false,
    shiftingLaneDir: 0,
    handsOverhead: false,
    isPunchingForward: false,
    punchHand: null,
    ...overrides,
  };
}

describe('collisionLogic (Motion-Intent Auto-Complete & Fair Choreography)', () => {
  it('returns instant honest hit when player does nothing at a low hurdle, high gate, or monolith', () => {
    const idleIntent = makeIntent();

    const low: CollisionObstacle = {
      id: 1,
      kind: 'low',
      lanes: [-1, 0, 1],
      z: 0.35,
      depth: 0.5,
    };
    const high: CollisionObstacle = {
      id: 2,
      kind: 'high',
      lanes: [-1, 0, 1],
      z: 0.35,
      depth: 0.65,
    };
    const tall: CollisionObstacle = {
      id: 3,
      kind: 'tall',
      lanes: [0],
      z: 0.35,
      depth: 2.4,
    };

    expect(
      evaluateObstacleContact(low, [low], makePlayer(), idleIntent, 1020)
    ).toEqual({ outcome: 'hit' });
    expect(
      evaluateObstacleContact(high, [high], makePlayer(), idleIntent, 1020)
    ).toEqual({ outcome: 'hit' });
    expect(
      evaluateObstacleContact(tall, [tall], makePlayer(), idleIntent, 1020)
    ).toEqual({ outcome: 'hit' });
  });

  it('auto-completes vault/slide/dodge ONLY when fresh intent matches the right evasive move', () => {
    const low: CollisionObstacle = {
      id: 1,
      kind: 'low',
      lanes: [-1, 0, 1],
      z: 0.35,
      depth: 0.5,
    };
    const high: CollisionObstacle = {
      id: 2,
      kind: 'high',
      lanes: [-1, 0, 1],
      z: 0.35,
      depth: 0.65,
    };
    const tall: CollisionObstacle = {
      id: 3,
      kind: 'tall',
      lanes: [0],
      z: 0.35,
      depth: 2.4,
    };

    // Right move in progress -> clean auto-complete
    expect(
      evaluateObstacleContact(
        low,
        [low],
        makePlayer(),
        makeIntent({ isRisingForJump: true }),
        1040
      )
    ).toEqual({ outcome: 'auto-vault' });

    expect(
      evaluateObstacleContact(
        high,
        [high],
        makePlayer(),
        makeIntent({ isDroppingForDuck: true }),
        1040
      )
    ).toEqual({ outcome: 'auto-slide' });

    expect(
      evaluateObstacleContact(
        tall,
        [tall],
        makePlayer({ targetLane: 0 }),
        makeIntent({ shiftingLaneDir: 1 }),
        1040
      )
    ).toEqual({ outcome: 'auto-dodge', targetLane: 1 });

    // Wrong move (ducking at a hurdle or jumping at an overhead gate) -> honest hit!
    expect(
      evaluateObstacleContact(
        low,
        [low],
        makePlayer(),
        makeIntent({ isDroppingForDuck: true }),
        1040
      )
    ).toEqual({ outcome: 'hit' });

    expect(
      evaluateObstacleContact(
        high,
        [high],
        makePlayer(),
        makeIntent({ isRisingForJump: true }),
        1040
      )
    ).toEqual({ outcome: 'hit' });
  });

  it('rejects stale motion intent (> 180ms old) and returns honest hit', () => {
    const low: CollisionObstacle = {
      id: 1,
      kind: 'low',
      lanes: [0],
      z: 0.35,
      depth: 0.5,
    };
    const staleIntent = makeIntent({ timestampMs: 500, isRisingForJump: true });
    expect(
      evaluateObstacleContact(low, [low], makePlayer(), staleIntent, 1000)
    ).toEqual({ outcome: 'hit' });
  });

  it('does NOT auto-dodge into another blocked monolith or off the edge of the track', () => {
    const leftBlock: CollisionObstacle = {
      id: 1,
      kind: 'tall',
      lanes: [-1],
      z: 0.35,
      depth: 2.4,
    };
    const centerBlock: CollisionObstacle = {
      id: 2,
      kind: 'tall',
      lanes: [0],
      z: 0.35,
      depth: 2.4,
    };

    // Player in Center trying to dodge LEFT into Left monolith -> MUST HIT!
    expect(
      evaluateObstacleContact(
        centerBlock,
        [leftBlock, centerBlock],
        makePlayer({ x: 0, targetLane: 0 }),
        makeIntent({ shiftingLaneDir: -1 }),
        1020
      )
    ).toEqual({ outcome: 'hit' });

    // Player in Center dodging RIGHT into open lane +1 -> clean auto-dodge!
    expect(
      evaluateObstacleContact(
        centerBlock,
        [leftBlock, centerBlock],
        makePlayer({ x: 0, targetLane: 0 }),
        makeIntent({ shiftingLaneDir: 1 }),
        1020
      )
    ).toEqual({ outcome: 'auto-dodge', targetLane: 1 });

    // Player in Far Left trying to dodge off-track (-2) -> MUST HIT!
    expect(
      evaluateObstacleContact(
        leftBlock,
        [leftBlock],
        makePlayer({ x: -2.65, targetLane: -1 }),
        makeIntent({ shiftingLaneDir: -1 }),
        1020
      )
    ).toEqual({ outcome: 'hit' });
  });

  it('grants 1.55x extra runway on Far-Left <-> Far-Right transitions and prefers adjacent lanes', () => {
    expect(getRunwayMultiplier(-1, 1)).toBe(1.55);
    expect(getRunwayMultiplier(1, -1)).toBe(1.55);
    expect(getRunwayMultiplier(0, 1)).toBe(1.0);
    expect(getRunwayMultiplier(-1, 0)).toBe(1.0);

    // Adjacent lane picked when rng >= 0.2
    expect(chooseFairOpenLane(-1, () => 0.5)).not.toBe(1);
    // Far lane allowed occasionally when rng < 0.2
    expect(chooseFairOpenLane(-1, () => 0.05)).toBe(1);
  });

  it('handles Breakable Crystal Walls (Punch auto-smash) and Grapple Chasms (Web-Swing)', () => {
    const wall: CollisionObstacle = {
      id: 10,
      kind: 'breakable',
      lanes: [-1, 0, 1],
      z: 0.35,
      depth: 0.6,
    };
    const chasm: CollisionObstacle = {
      id: 11,
      kind: 'chasm',
      lanes: [-1, 0, 1],
      z: 0.35,
      depth: 8.2,
    };

    // Doing nothing -> honest hit on both
    expect(
      evaluateObstacleContact(wall, [wall], makePlayer(), makeIntent(), 1020)
    ).toEqual({ outcome: 'hit' });
    expect(
      evaluateObstacleContact(chasm, [chasm], makePlayer(), makeIntent(), 1020)
    ).toEqual({ outcome: 'hit' });

    // Actively punching forward at breakable wall -> clean auto-smash!
    expect(
      evaluateObstacleContact(
        wall,
        [wall],
        makePlayer(),
        makeIntent({ isPunchingForward: true, punchHand: 'left' }),
        1020
      )
    ).toEqual({ outcome: 'auto-smash', hand: 'left' });

    // Already swinging across chasm -> clears cleanly!
    expect(
      evaluateObstacleContact(
        chasm,
        [chasm],
        makePlayer({ isSwinging: true, y: 2.4 }),
        makeIntent(),
        1020
      )
    ).toEqual({ outcome: 'none' });

    // Hands already raised overhead right at the chasm lip -> auto-swing!
    expect(
      evaluateObstacleContact(
        chasm,
        [chasm],
        makePlayer(),
        makeIntent({ handsOverhead: true }),
        1020
      )
    ).toEqual({ outcome: 'auto-swing' });
  });
});
