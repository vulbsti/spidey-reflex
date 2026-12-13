import type { Lane, LiveMotionIntent } from '../types';
import type { ObstacleKind } from './runnerScene';

export interface CollisionObstacle {
  id: number;
  kind: ObstacleKind;
  lanes: number[];
  z: number;
  depth: number;
  cleared?: boolean;
}

export interface PlayerCollisionState {
  x: number;
  y: number;
  targetLane: Lane;
  isDucking: boolean;
  isSwinging: boolean;
  laneWidth: number;
}

export type ContactOutcome =
  | { outcome: 'none' }
  | { outcome: 'auto-vault' }
  | { outcome: 'auto-slide' }
  | { outcome: 'auto-dodge'; targetLane: Lane }
  | { outcome: 'auto-smash'; hand: 'left' | 'right' }
  | { outcome: 'auto-swing' }
  | { outcome: 'hit' };

// Generous inner hitboxes: lethal plane sits 0.35m behind visual front face
// so late-but-real dodges look visually clean and earned.
export const LETHAL_Z_OFFSET = 0.35;
export const PLAYER_HALF_WIDTH = 0.38;
export const LOW_HURDLE_LETHAL_Y = 0.78;
export const HIGH_GATE_LETHAL_Y = 1.34;
export const PLAYER_STANDING_HEIGHT = 1.9;
export const PLAYER_DUCKING_HEIGHT = 0.86;
export const INTENT_MAX_AGE_MS = 180;

/**
 * Evaluates a single obstacle against the player's current physical pose and
 * live webcam motion intent.
 *
 * Key design guarantee:
 * - Doing nothing -> instant honest 'hit' (0ms mushy delay, no fake slow-mo).
 * - Wrong move (e.g. ducking a hurdle, jumping at a breakable crystal wall, or dodging into a wall) -> 'hit'.
 * - Already actively initiating the RIGHT athletic move -> smooth 'auto-vault' / 'auto-slide' / 'auto-dodge' / 'auto-smash' / 'auto-swing'.
 */
export function evaluateObstacleContact(
  obs: CollisionObstacle,
  allObstacles: CollisionObstacle[],
  player: PlayerCollisionState,
  intent: LiveMotionIntent | null,
  nowMs: number
): ContactOutcome {
  if (obs.cleared) return { outcome: 'none' };

  const halfDepth = obs.depth * 0.5 + 0.24;
  if (Math.abs(obs.z - LETHAL_Z_OFFSET) >= halfDepth) {
    return { outcome: 'none' };
  }

  const minLaneX =
    Math.min(...obs.lanes) * player.laneWidth - player.laneWidth * 0.44;
  const maxLaneX =
    Math.max(...obs.lanes) * player.laneWidth + player.laneWidth * 0.44;

  const overlapX =
    player.x + PLAYER_HALF_WIDTH > minLaneX &&
    player.x - PLAYER_HALF_WIDTH < maxLaneX;

  if (!overlapX) return { outcome: 'none' };

  const playerBottom = player.y;
  const playerTop =
    player.y +
    (player.isDucking ? PLAYER_DUCKING_HEIGHT : PLAYER_STANDING_HEIGHT);

  let physicallyHit = false;
  if (obs.kind === 'low') {
    physicallyHit = playerBottom < LOW_HURDLE_LETHAL_Y;
  } else if (obs.kind === 'high') {
    physicallyHit = playerTop > HIGH_GATE_LETHAL_Y;
  } else if (obs.kind === 'chasm') {
    // Only swinging high across the grapple chasm clears the wide void!
    physicallyHit = !player.isSwinging;
  } else {
    // 'tall' monolith or 'breakable' crystal wall (must smash before contact!)
    physicallyHit = true;
  }

  if (!physicallyHit) return { outcome: 'none' };

  // Motion-Intent Auto-Complete: ONLY fires if fresh webcam tracking already sees
  // the player actively launching the exact correct evasive motion!
  const freshIntent =
    intent !== null &&
    intent.active &&
    nowMs - intent.timestampMs <= INTENT_MAX_AGE_MS;

  if (freshIntent) {
    if (obs.kind === 'low' && intent.isRisingForJump) {
      return { outcome: 'auto-vault' };
    }

    if (obs.kind === 'high' && intent.isDroppingForDuck) {
      return { outcome: 'auto-slide' };
    }

    if (obs.kind === 'breakable' && intent.isPunchingForward) {
      return { outcome: 'auto-smash', hand: intent.punchHand ?? 'right' };
    }

    if (obs.kind === 'chasm' && intent.handsOverhead) {
      return { outcome: 'auto-swing' };
    }

    if (
      (obs.kind === 'tall' || obs.kind === 'breakable') &&
      intent.shiftingLaneDir !== 0
    ) {
      const candidate = (player.targetLane + intent.shiftingLaneDir) as number;
      if (candidate >= -1 && candidate <= 1) {
        const candidateLane = candidate as Lane;
        const blockedAtSameZ = allObstacles.some(
          (other) =>
            !other.cleared &&
            (other.kind === 'tall' || other.kind === 'breakable') &&
            Math.abs(other.z - obs.z) < 2.2 &&
            other.lanes.includes(candidateLane)
        );
        if (!blockedAtSameZ) {
          return { outcome: 'auto-dodge', targetLane: candidateLane };
        }
      }
    }
  }

  return { outcome: 'hit' };
}

/**
 * Picks the next open lane using human-paced choreography:
 * Prefers adjacent lanes (<= 1 step from lastSafeLane) ~80% of the time,
 * and allows an occasional dramatic 2-lane cross (which gets extra runway!).
 */
export function chooseFairOpenLane(
  lastSafeLane: Lane,
  rng: () => number = Math.random
): Lane {
  const allLanes: Lane[] = [-1, 0, 1];
  const adjacent = allLanes.filter((l) => Math.abs(l - lastSafeLane) <= 1);
  const far = allLanes.filter((l) => Math.abs(l - lastSafeLane) === 2);

  if (far.length > 0 && rng() < 0.2) {
    return far[0];
  }
  return adjacent[Math.floor(rng() * adjacent.length)];
}

/**
 * Extra runway multiplier whenever a pattern asks a full-body player
 * to cross 2 full lanes (Far Left <-> Far Right).
 */
export function getRunwayMultiplier(prevLane: Lane, nextLane: Lane): number {
  const span = Math.abs(nextLane - prevLane);
  return span >= 2 ? 1.55 : 1.0;
}
