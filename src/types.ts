export type Lane = -1 | 0 | 1;

export type TrackerEngineId = 'turbo-cv' | 'pose-lite-gpu';

export type GameMode = 'menu' | 'calibrating' | 'playing' | 'paused' | 'gameover';

export type ActionKind =
  | 'jump'
  | 'duck-start'
  | 'duck-end'
  | 'lane'
  | 'punch'
  | 'swing';

export type HandSide = 'left' | 'right' | 'both';

export interface PlayerActionEvent {
  kind: ActionKind;
  lane?: Lane;
  hand?: HandSide;
  source: 'webcam' | 'keyboard';
  timestampMs: number;
  strength?: number;
}

export interface LandmarkPoint {
  x: number; // mirrored 0..1 (0 = player's left, 1 = player's right)
  y: number; // 0..1 (0 = top, 1 = bottom)
  name?: string;
}

export interface BoundingBox {
  x: number; // mirrored 0..1
  y: number;
  w: number;
  h: number;
}

/**
 * Orthogonal upper-body arm kinematics extracted from Pose GPU (elbows + wrists
 * + 3D worldLandmarks depth) with zero interference to torso locomotion.
 */
export interface ArmKinematics {
  // Normalized vertical height relative to player's own nose & shoulders (positive = above)
  leftWristAboveNose: number;
  rightWristAboveNose: number;
  leftWristAboveShoulder: number;
  rightWristAboveShoulder: number;
  // 3D world-space forward thrust toward camera in meters (shoulder.z - wrist.z, positive = forward)
  leftForwardM: number;
  rightForwardM: number;
  // 3D world-space wrist-to-shoulder vector & total reach in meters (captures jabs, crosses, AND hooks!)
  leftRelX?: number;
  leftRelY?: number;
  rightRelX?: number;
  rightRelY?: number;
  leftReachM?: number;
  rightReachM?: number;
  // 3D elbow interior angle in degrees (180 = straight punch, 70 = bent guard)
  leftElbowDeg: number;
  rightElbowDeg: number;
  leftVisible: boolean;
  rightVisible: boolean;
}

export interface BodySample {
  timestampMs: number;
  detected: boolean;
  confidence: number; // 0..1
  centerX: number; // mirrored 0..1
  topY: number; // head/top-of-torso 0..1 (smaller = higher)
  centerY: number; // shoulders/upper-torso vertical anchor 0..1
  bodySpan: number; // normalized vertical/width body scale for distance adaptation
  verticalFlux: number; // negative = upward impulse, positive = downward impulse
  horizontalFlux: number; // negative = moving left, positive = moving right
  armData?: ArmKinematics;
  landmarks?: LandmarkPoint[];
  bbox?: BoundingBox;
  processMs: number;
}

export interface CalibrationProfile {
  neutralX: number;
  neutralTopY: number;
  neutralCenterY: number;
  bodySpan: number;
  calibratedAtMs: number;
}

export interface TrackerTelemetry {
  engine: TrackerEngineId;
  active: boolean;
  loading: boolean;
  error?: string;
  processMs: number;
  avgProcessMs: number;
  fps: number;
  detected: boolean;
  confidence: number;
  lane: Lane;
  isDucking: boolean;
  handsOverhead: boolean;
  supportsArmActions: boolean;
  lastTriggerLabel: string;
  lastTriggerAtMs: number;
}

export interface CardioStats {
  jumps: number;
  ducks: number;
  dodges: number;
  punches: number;
  swings: number;
  kcal: number;
}

export interface LiveMotionIntent {
  timestampMs: number;
  active: boolean;
  vx: number; // mirrored frame-widths/sec (+ right, - left)
  vy: number; // normalized Y/sec (- up, + down)
  upDisp: number; // + above neutral, - below neutral
  dxNorm: number; // signed offset relative to lane threshold (-1..+1 inside center)
  isRisingForJump: boolean;
  isDroppingForDuck: boolean;
  shiftingLaneDir: -1 | 0 | 1;
  handsOverhead: boolean;
  isPunchingForward: boolean;
  punchHand: 'left' | 'right' | null;
}

export interface GameSnapshot {
  mode: GameMode;
  score: number;
  bestScore: number;
  distanceM: number;
  speedMultiplier: number;
  comboMultiplier: number;
  coins: number;
  lane: Lane;
  hearts: number;
  maxHearts: number;
  cardio: CardioStats;
}
