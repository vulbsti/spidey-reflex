import type {
  CardioStats,
  GameMode,
  GameSnapshot,
  Lane,
  LiveMotionIntent,
  PlayerActionEvent,
} from '../types';
import { SoundEffects } from './audio';
import {
  chooseFairOpenLane,
  evaluateObstacleContact,
  getRunwayMultiplier,
} from './collisionLogic';
import {
  type CoinVisual,
  LANE_WIDTH,
  type ObstacleKind,
  type ObstacleVisual,
  RunnerScene,
} from './runnerScene';

const BEST_SCORE_KEY = 'reflex_best_score_v1';

const BASE_SPEED = 19.5;
const MAX_SPEED = 39.0;
const SPEED_ACCEL = 0.24; // m/s per second
// Crisp ~0.54s jump arc (peak ~1.95m) synced to real human cardio jump hang-time
// so rapid consecutive jumps never get delayed waiting for a floaty 3D landing!
const JUMP_VELOCITY = 14.5;
const GRAVITY = 54.0;
const FAST_FALL_VELOCITY = -26.0;
const MIN_DUCK_SEC = 0.52;
const JUMP_BUFFER_SEC = 0.3;
const EARLY_REJUMP_HEIGHT = 0.72;
const MAX_HEARTS = 3;
const STUMBLE_INVULN_SEC = 1.35;
const HEART_RECHARGE_DIST_M = 200;
const SWING_DURATION_SEC = 0.72;
const SWING_PEAK_HEIGHT = 3.25;
const PUNCH_ANIM_SEC = 0.24;
const PUNCH_SMASH_WINDOW_SEC = 0.28;

export interface GameCallbacks {
  onSnapshot: (snap: GameSnapshot) => void;
  onActionCallout?: (
    label: string,
    accent: 'jump' | 'duck' | 'lane' | 'coin' | 'stumble' | 'punch' | 'swing'
  ) => void;
}

export class GameEngine {
  private readonly scene: RunnerScene;
  private readonly sfx: SoundEffects;
  private readonly callbacks: GameCallbacks;

  private mode: GameMode = 'menu';
  private rafId: number | null = null;
  private lastFrameMs = 0;

  // Player state
  private targetLane: Lane = 0;
  private playerX = 0;
  private playerVx = 0;
  private playerY = 0;
  private playerVy = 0;
  private visualLeanOffset = 0;
  private isGrounded = true;
  private isDucking = false;
  private duckHeldByWebcam = false;
  private duckHeldByKeyboard = false;
  private duckMinTimer = 0;
  private jumpBufferTimer = 0;
  private liveIntent: LiveMotionIntent | null = null;

  // Spidey prototype upper-body action states (Boxing Punch & Spider-Man Web-Swing)
  private armActionsEnabled = true;
  private punchTimer = 0;
  private punchActiveTimer = 0;
  private punchHand: 'left' | 'right' = 'right';
  private isSwinging = false;
  private swingElapsed = 0;
  private swingDuration = SWING_DURATION_SEC;
  private swingTargetObsId: number | null = null;
  private swingAnchorZ: number | null = null;
  private swingAnchorY = 6.3;

  // 3-Heart stumble recovery state
  private hearts = MAX_HEARTS;
  private invulnTimer = 0;
  private cleanDistanceSinceHit = 0;

  // Run telemetry
  private speed = BASE_SPEED;
  private runTime = 0;
  private distanceM = 0;
  private score = 0;
  private bestScore = 0;
  private coinsCollected = 0;
  private comboCount = 0;
  private comboMultiplier = 1;
  private cardio: CardioStats = {
    jumps: 0,
    ducks: 0,
    dodges: 0,
    punches: 0,
    swings: 0,
    kcal: 0,
  };

  // World entities
  private nextEntityId = 1;
  private obstacles: ObstacleVisual[] = [];
  private coins: CoinVisual[] = [];
  private nextSpawnDistance = 26;
  private lastPatternIndex = -1;
  private patternSequenceCount = 0;
  private lastSafeLane: Lane = 0;
  private lastSnapshotEmitMs = 0;

  constructor(
    canvas: HTMLCanvasElement,
    sfx: SoundEffects,
    callbacks: GameCallbacks
  ) {
    this.scene = new RunnerScene(canvas);
    this.sfx = sfx;
    this.callbacks = callbacks;
    this.bestScore = this.loadBestScore();
    this.startLoop();
  }

  get currentMode(): GameMode {
    return this.mode;
  }

  setMode(mode: GameMode): void {
    this.mode = mode;
    this.emitSnapshot();
  }

  startRun(): void {
    this.clearWorld();
    this.mode = 'playing';
    this.targetLane = 0;
    this.playerX = 0;
    this.playerVx = 0;
    this.playerY = 0;
    this.playerVy = 0;
    this.visualLeanOffset = 0;
    this.isGrounded = true;
    this.isDucking = false;
    this.duckHeldByWebcam = false;
    this.duckHeldByKeyboard = false;
    this.duckMinTimer = 0;
    this.jumpBufferTimer = 0;
    this.punchTimer = 0;
    this.punchActiveTimer = 0;
    this.punchHand = 'right';
    this.isSwinging = false;
    this.swingElapsed = 0;
    this.swingTargetObsId = null;
    this.swingAnchorZ = null;

    this.hearts = MAX_HEARTS;
    this.invulnTimer = 0;
    this.cleanDistanceSinceHit = 0;

    this.speed = BASE_SPEED;
    this.runTime = 0;
    this.distanceM = 0;
    this.score = 0;
    this.coinsCollected = 0;
    this.comboCount = 0;
    this.comboMultiplier = 1;
    this.cardio = {
      jumps: 0,
      ducks: 0,
      dodges: 0,
      punches: 0,
      swings: 0,
      kcal: 0,
    };
    this.nextSpawnDistance = 26;
    this.lastPatternIndex = -1;
    this.patternSequenceCount = 0;
    this.lastSafeLane = 0;

    this.sfx.playStart();
    this.emitSnapshot();
  }

  pause(): void {
    if (this.mode === 'playing') {
      this.mode = 'paused';
      this.emitSnapshot();
    }
  }

  resume(): void {
    if (this.mode === 'paused') {
      this.mode = 'playing';
      this.lastFrameMs = performance.now();
      this.emitSnapshot();
    }
  }

  setArmActionsEnabled(enabled: boolean): void {
    this.armActionsEnabled = enabled;
  }

  updateMotionIntent(intent: LiveMotionIntent): void {
    this.liveIntent = intent;
  }

  handleAction(event: PlayerActionEvent): void {
    // Allow jumping on game over screen to restart hands-free!
    if (this.mode === 'gameover' && event.kind === 'jump') {
      this.startRun();
      return;
    }

    if (this.mode !== 'playing') return;

    if (event.kind === 'jump') {
      this.jumpBufferTimer = JUMP_BUFFER_SEC;
      this.tryExecuteJump();
    } else if (event.kind === 'duck-start') {
      if (event.source === 'webcam') {
        this.duckHeldByWebcam = true;
      } else {
        this.duckHeldByKeyboard = true;
      }
      this.triggerDuck();
    } else if (event.kind === 'duck-end') {
      if (event.source === 'webcam') {
        this.duckHeldByWebcam = false;
      } else {
        this.duckHeldByKeyboard = false;
      }
    } else if (event.kind === 'punch') {
      const hand = event.hand === 'left' ? 'left' : 'right';
      this.triggerPunch(hand);
    } else if (event.kind === 'swing') {
      this.triggerWebSwing();
    } else if (event.kind === 'lane' && event.lane !== undefined) {
      if (event.lane !== this.targetLane) {
        this.targetLane = event.lane;
        this.cardio.dodges++;
        this.cardio.kcal += 0.14;
        this.sfx.playLaneShift();
        this.callbacks.onActionCallout?.(
          event.lane === -1 ? 'LEFT' : event.lane === 1 ? 'RIGHT' : 'CENTER',
          'lane'
        );
      }
    }
  }

  shiftLaneRelative(delta: -1 | 1): void {
    if (this.mode !== 'playing') return;
    const next = Math.max(-1, Math.min(1, this.targetLane + delta)) as Lane;
    if (next !== this.targetLane) {
      this.handleAction({
        kind: 'lane',
        lane: next,
        source: 'keyboard',
        timestampMs: performance.now(),
      });
    }
  }

  private tryExecuteJump(forceVault = false): void {
    // Allow immediate continuous re-jump if descending close to the track so rapid
    // real-world pogo/consecutive jumps feel zero-lag instead of waiting for touchdown!
    const nearLanding =
      !this.isGrounded &&
      this.playerVy < 0 &&
      this.playerY <= EARLY_REJUMP_HEIGHT;
    if (!forceVault && !this.isGrounded && !nearLanding) return;

    this.playerY = forceVault ? Math.max(this.playerY, 0.92) : 0;
    this.isGrounded = false;
    this.isDucking = false;
    this.duckMinTimer = 0;
    this.jumpBufferTimer = 0;
    this.playerVy = JUMP_VELOCITY;
    this.cardio.jumps++;
    this.cardio.kcal += 0.32;
    this.sfx.playJump();
    this.scene.spawnBurst(this.playerX, 0.25, 0, 0x34d399, 10);
    this.callbacks.onActionCallout?.(forceVault ? 'VAULT!' : 'JUMP!', 'jump');
  }

  private triggerDuck(): void {
    if (this.isSwinging) return;
    // Fast-fall slam if mid-air!
    if (!this.isGrounded && this.playerVy > FAST_FALL_VELOCITY) {
      this.playerVy = FAST_FALL_VELOCITY;
    }
    const newlyDucking = !this.isDucking;
    this.isDucking = true;
    this.duckMinTimer = Math.max(this.duckMinTimer, MIN_DUCK_SEC);
    if (newlyDucking) {
      this.cardio.ducks++;
      this.cardio.kcal += 0.28;
      this.sfx.playDuck();
      this.scene.spawnBurst(this.playerX, 0.45, 0, 0xfb923c, 8);
      this.callbacks.onActionCallout?.('DUCK!', 'duck');
    }
  }

  private triggerPunch(hand: 'left' | 'right'): void {
    this.punchHand = hand;
    this.punchTimer = PUNCH_ANIM_SEC;
    this.punchActiveTimer = PUNCH_SMASH_WINDOW_SEC;
    this.cardio.punches++;
    this.cardio.kcal += 0.18;

    // Shatter any breakable crystal wall in the player's lane within generous punch reach!
    let smashedAny = false;
    for (const obs of this.obstacles) {
      if (obs.cleared || obs.kind !== 'breakable') continue;
      if (obs.z > -14.5 && obs.z < 2.2 && obs.lanes.includes(this.targetLane)) {
        this.shatterObstacle(obs);
        smashedAny = true;
      }
    }

    if (!smashedAny) {
      // Harmless responsive jab flourish when shadowboxing on open track!
      this.sfx.playPunch();
      const fistX = this.playerX + (hand === 'left' ? -0.45 : 0.45);
      this.scene.spawnBurst(fistX, this.playerY + 1.25, -0.7, 0xfacc15, 6);
      this.callbacks.onActionCallout?.(
        hand === 'left' ? 'LEFT JAB!' : 'RIGHT CROSS!',
        'punch'
      );
    }
  }

  private shatterObstacle(obs: ObstacleVisual): void {
    obs.cleared = true;
    this.scene.removeObject(obs.mesh);
    const centerX =
      ((Math.min(...obs.lanes) + Math.max(...obs.lanes)) / 2) * LANE_WIDTH;
    this.scene.spawnBurst(centerX, 1.35, obs.z, 0xfde047, 26);
    this.scene.spawnBurst(centerX, 1.25, obs.z, 0x38bdf8, 12);
    this.scene.triggerCameraShake(0.22);
    this.sfx.playSmash();
    this.comboCount += 2;
    this.comboMultiplier = Math.min(5, 1 + Math.floor(this.comboCount / 8));
    this.score += 120 * this.comboMultiplier;
    this.callbacks.onActionCallout?.('SMASH! +120', 'punch');
    this.emitSnapshot();
  }

  private triggerWebSwing(forcedTarget?: ObstacleVisual): void {
    if (this.isSwinging) return;

    // Find the nearest upcoming Grapple Chasm within generous web-shoot reach!
    const targetChasm =
      forcedTarget ??
      this.obstacles.find(
        (obs) =>
          !obs.cleared &&
          obs.kind === 'chasm' &&
          obs.z > -18.5 &&
          obs.z < 3.2
      );

    this.isSwinging = true;
    this.isGrounded = false;
    this.isDucking = false;
    this.duckMinTimer = 0;
    this.jumpBufferTimer = 0;
    this.swingElapsed = 0;
    this.cardio.swings++;
    this.cardio.kcal += 0.24;
    this.sfx.playWebSwing();
    this.scene.spawnBurst(this.playerX, this.playerY + 1.8, -0.4, 0xc084fc, 14);

    if (targetChasm) {
      targetChasm.cleared = true;
      this.swingTargetObsId = targetChasm.id;
      this.swingAnchorZ = targetChasm.z;
      this.swingAnchorY = targetChasm.anchorY ?? 6.3;
      // Scale swing duration cleanly so you land right on the far side of the chasm!
      const distToFarEdge = Math.max(8, Math.abs(targetChasm.z) + targetChasm.depth * 0.55);
      this.swingDuration = Math.min(
        0.92,
        Math.max(0.58, distToFarEdge / this.speed)
      );
      this.comboCount += 2;
      this.comboMultiplier = Math.min(5, 1 + Math.floor(this.comboCount / 8));
      this.score += 150 * this.comboMultiplier;
      this.callbacks.onActionCallout?.('WEB SWING! +150', 'swing');
      this.emitSnapshot();
    } else {
      // Fun overhead web-zip flourish if triggered on open track so user can test anytime!
      this.swingTargetObsId = null;
      this.swingAnchorZ = -10;
      this.swingAnchorY = 6.3;
      this.swingDuration = 0.52;
      this.callbacks.onActionCallout?.('WEB ZIP!', 'swing');
    }
  }

  private startLoop(): void {
    this.lastFrameMs = performance.now();
    const tick = (nowMs: number) => {
      const rawDt = (nowMs - this.lastFrameMs) / 1000;
      this.lastFrameMs = nowMs;
      const dt = Math.min(0.05, Math.max(0.001, rawDt));

      if (this.mode === 'playing') {
        this.stepSimulation(dt, nowMs);
      } else {
        // Gentle idle showcase camera & track glide on menu/calibration
        const idleSpeed = this.mode === 'paused' || this.mode === 'gameover' ? 0 : 10;
        this.runTime += dt;
        this.scene.update(
          dt,
          {
            x: this.playerX,
            leanOffset: 0,
            y: this.playerY,
            vx: 0,
            vy: 0,
            isDucking: this.isDucking,
            isGrounded: this.isGrounded,
            isSwinging: false,
            swingAnchorZ: null,
            swingAnchorY: 6.3,
            punchTimer: 0,
            punchHand: this.punchHand,
            speed: idleSpeed,
            runTime: this.runTime,
            invulnTimer: 0,
          },
          this.coins,
          this.obstacles
        );
      }

      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private stepSimulation(dt: number, nowMs: number): void {
    this.runTime += dt;
    this.speed = Math.min(MAX_SPEED, this.speed + SPEED_ACCEL * dt);
    const dz = this.speed * dt;
    this.distanceM += dz;
    this.score += dz * 2.2 * this.comboMultiplier;
    this.cardio.kcal += dt * 0.11; // baseline active standing/cardio burn

    // 0. Invulnerability countdown & clean-streak heart recharge
    if (this.invulnTimer > 0) {
      this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    } else if (this.hearts < MAX_HEARTS) {
      this.cleanDistanceSinceHit += dz;
      if (this.cleanDistanceSinceHit >= HEART_RECHARGE_DIST_M) {
        this.cleanDistanceSinceHit = 0;
        this.hearts = Math.min(MAX_HEARTS, this.hearts + 1);
        this.sfx.playShieldRestore();
        this.callbacks.onActionCallout?.('♥ HEART RESTORED!', 'coin');
        this.emitSnapshot();
      }
    }

    // 1. Horizontal lane spring + subtle immediate visual lean-preview (hitbox stays centered!)
    const targetX = this.targetLane * LANE_WIDTH;
    const prevX = this.playerX;
    this.playerX += (targetX - this.playerX) * Math.min(1, dt * 20);
    this.playerVx = (this.playerX - prevX) / dt;

    let targetLean = 0;
    if (
      this.liveIntent &&
      this.liveIntent.active &&
      nowMs - this.liveIntent.timestampMs < 180 &&
      Math.abs(this.playerX - targetX) < 0.35
    ) {
      // Subtle ±0.42m immediate lean relative to active lane so shoulders shifting weight
      // gives instant 0ms visual feedback without risking corner-grazing!
      const rel = Math.max(-1, Math.min(1, this.liveIntent.dxNorm - this.targetLane));
      targetLean = Math.abs(rel) < 0.16 ? 0 : rel * 0.42;
    }
    this.visualLeanOffset +=
      (targetLean - this.visualLeanOffset) * Math.min(1, dt * 16);

    // 2. Punch animation + active smash window (honors crisp early punches as the wall arrives!)
    if (this.punchTimer > 0) {
      this.punchTimer = Math.max(0, this.punchTimer - dt);
    }
    if (this.punchActiveTimer > 0) {
      this.punchActiveTimer = Math.max(0, this.punchActiveTimer - dt);
      for (const obs of this.obstacles) {
        if (obs.cleared || obs.kind !== 'breakable') continue;
        if (obs.z > -13.5 && obs.z < 2.2 && obs.lanes.includes(this.targetLane)) {
          this.shatterObstacle(obs);
          this.punchActiveTimer = 0;
          break;
        }
      }
    }

    if (this.isSwinging) {
      this.swingElapsed += dt;
      const tNorm = Math.min(1, this.swingElapsed / this.swingDuration);
      // Smooth sine pendulum arc soaring across the chasm!
      const prevY = this.playerY;
      this.playerY = Math.sin(tNorm * Math.PI) * SWING_PEAK_HEIGHT;
      this.playerVy = (this.playerY - prevY) / dt;

      if (this.swingTargetObsId !== null) {
        const target = this.obstacles.find((o) => o.id === this.swingTargetObsId);
        this.swingAnchorZ = target ? target.z : (this.swingAnchorZ ?? 0) + dz;
      } else if (this.swingAnchorZ !== null) {
        this.swingAnchorZ += dz;
      }

      if (tNorm >= 1) {
        this.isSwinging = false;
        this.swingTargetObsId = null;
        this.swingAnchorZ = null;
        this.playerY = 0;
        this.playerVy = 0;
        this.isGrounded = true;
        this.scene.spawnBurst(this.playerX, 0.15, 0, 0xc084fc, 10);
      }
    } else if (!this.isGrounded) {
      this.playerVy -= GRAVITY * dt;
      this.playerY += this.playerVy * dt;
      if (this.playerY <= 0) {
        this.playerY = 0;
        this.playerVy = 0;
        this.isGrounded = true;
        this.scene.spawnBurst(this.playerX, 0.1, 0, 0x38bdf8, 6);
      }
    }

    // 3. Jump buffer execution upon landing (or entering early-rejump landing zone)
    if (this.jumpBufferTimer > 0) {
      this.jumpBufferTimer -= dt;
      this.tryExecuteJump();
    }

    // 4. Duck timer & release
    if (this.isDucking) {
      this.duckMinTimer = Math.max(0, this.duckMinTimer - dt);
      if (
        this.duckMinTimer <= 0 &&
        !this.duckHeldByWebcam &&
        !this.duckHeldByKeyboard
      ) {
        this.isDucking = false;
      }
    }

    // 5. Spawn upcoming obstacle & coin patterns
    if (this.distanceM >= this.nextSpawnDistance) {
      this.spawnNextPattern();
    }

    // 6. Advance & evaluate obstacles (generous hitboxes + Motion-Intent Auto-Complete)
    for (let i = this.obstacles.length - 1; i >= 0; i--) {
      const obs = this.obstacles[i];
      obs.z += dz;
      obs.mesh.position.z = obs.z;

      // Remove passed obstacles
      if (obs.z > 10) {
        this.scene.removeObject(obs.mesh);
        this.obstacles.splice(i, 1);
        continue;
      }

      if (obs.cleared || this.invulnTimer > 0) continue;

      const contact = evaluateObstacleContact(
        obs,
        this.obstacles,
        {
          x: this.playerX,
          y: this.playerY,
          targetLane: this.targetLane,
          isDucking: this.isDucking,
          isSwinging: this.isSwinging,
          laneWidth: LANE_WIDTH,
        },
        this.liveIntent,
        nowMs
      );

      if (contact.outcome === 'auto-vault') {
        obs.cleared = true;
        this.tryExecuteJump(true);
      } else if (contact.outcome === 'auto-slide') {
        obs.cleared = true;
        this.triggerDuck();
      } else if (contact.outcome === 'auto-smash') {
        this.punchHand = contact.hand;
        this.punchTimer = PUNCH_ANIM_SEC;
        this.cardio.punches++;
        this.cardio.kcal += 0.18;
        this.shatterObstacle(obs);
      } else if (contact.outcome === 'auto-swing') {
        this.triggerWebSwing(obs);
      } else if (contact.outcome === 'auto-dodge') {
        obs.cleared = true;
        this.targetLane = contact.targetLane;
        this.playerX = contact.targetLane * LANE_WIDTH * 0.85 + this.playerX * 0.15;
        this.cardio.dodges++;
        this.cardio.kcal += 0.14;
        this.sfx.playLaneShift();
        this.scene.spawnBurst(this.playerX, 0.8, 0, 0x38bdf8, 8);
        this.callbacks.onActionCallout?.('DODGE!', 'lane');
      } else if (contact.outcome === 'hit') {
        obs.cleared = true;
        this.handleImpact();
        if (this.mode !== 'playing') return;
      }
    }

    // 7. Advance & collect coins
    for (let i = this.coins.length - 1; i >= 0; i--) {
      const coin = this.coins[i];
      coin.z += dz;
      coin.mesh.position.z = coin.z;

      if (coin.z > 8 || coin.collected) {
        this.scene.removeObject(coin.mesh);
        this.coins.splice(i, 1);
        continue;
      }

      const coinX = coin.lane * LANE_WIDTH;
      const dx = Math.abs(this.playerX - coinX);
      const dy = Math.abs(this.playerY + (this.isDucking ? 0.5 : 1.0) - coin.y);
      if (Math.abs(coin.z) < 1.2 && dx < 1.05 && dy < 1.15) {
        coin.collected = true;
        this.coinsCollected++;
        this.comboCount++;
        this.comboMultiplier = Math.min(5, 1 + Math.floor(this.comboCount / 8));
        this.score += 35 * this.comboMultiplier;
        this.sfx.playCoin(this.comboCount);
        this.scene.spawnBurst(coinX, coin.y, coin.z, 0xfacc15, 9);
      }
    }

    // 8. Render 3D scene
    this.scene.update(
      dt,
      {
        x: this.playerX,
        leanOffset: this.visualLeanOffset,
        y: this.playerY,
        vx: this.playerVx,
        vy: this.playerVy,
        isDucking: this.isDucking,
        isGrounded: this.isGrounded,
        isSwinging: this.isSwinging,
        swingAnchorZ: this.swingAnchorZ,
        swingAnchorY: this.swingAnchorY,
        punchTimer: this.punchTimer,
        punchHand: this.punchHand,
        speed: this.speed,
        runTime: this.runTime,
        invulnTimer: this.invulnTimer,
      },
      this.coins,
      this.obstacles
    );

    // 9. Emit HUD snapshot at ~20Hz
    if (nowMs - this.lastSnapshotEmitMs >= 50) {
      this.lastSnapshotEmitMs = nowMs;
      this.emitSnapshot();
    }
  }

  private handleImpact(): void {
    this.hearts = Math.max(0, this.hearts - 1);
    this.comboCount = 0;
    this.comboMultiplier = 1;
    this.cleanDistanceSinceHit = 0;

    if (this.hearts > 0) {
      // Stumble recovery: keep cardio workout flowing while preserving real stakes!
      this.invulnTimer = STUMBLE_INVULN_SEC;
      this.speed = Math.max(BASE_SPEED, this.speed * 0.88);
      this.sfx.playStumble();
      this.scene.triggerCameraShake(0.42);
      this.scene.spawnBurst(this.playerX, this.playerY + 1.0, 0, 0xfb923c, 16);
      this.callbacks.onActionCallout?.(
        `STUMBLE! ${this.hearts} ♥ LEFT`,
        'stumble'
      );
      this.emitSnapshot();
      return;
    }

    // Out of hearts -> Game Over
    this.mode = 'gameover';
    this.sfx.playCrash();
    this.scene.triggerCameraShake(0.7);
    this.scene.spawnBurst(this.playerX, this.playerY + 1.0, 0, 0xef4444, 28);

    const roundedScore = Math.floor(this.score);
    if (roundedScore > this.bestScore) {
      this.bestScore = roundedScore;
      this.saveBestScore(this.bestScore);
    }

    this.emitSnapshot();
  }

  /**
   * Human-paced cardio pattern generator.
   * Respects adjacent-lane transitions by default and adds 1.55x runway
   * whenever a 2-lane cross (Far Left <-> Far Right) spawns!
   */
  private spawnNextPattern(): void {
    const spawnZ = -102;
    const speedFactor = this.speed / BASE_SPEED;
    const beatGap = 21.5 * speedFactor;

    const totalPatterns = this.armActionsEnabled ? 8 : 6;
    let patternIdx: number;

    // On the Spidey prototype, introduce Crystal Wall (Punch) and Grapple Chasm (Web-Swing)
    // right in the opening 3 beats so the player can test both new moves immediately!
    if (this.armActionsEnabled && this.patternSequenceCount === 0) {
      patternIdx = 6; // Breakable Crystal Wall (Punch!)
    } else if (this.armActionsEnabled && this.patternSequenceCount === 1) {
      patternIdx = 7; // Spider-Man Grapple Chasm (Web-Swing!)
    } else {
      patternIdx = Math.floor(Math.random() * totalPatterns);
      if (patternIdx === this.lastPatternIndex) {
        patternIdx = (patternIdx + 1) % totalPatterns;
      }
    }
    this.patternSequenceCount++;
    this.lastPatternIndex = patternIdx;

    if (patternIdx === 0) {
      // FULL-WIDTH LOW HURDLE -> Mandatory Cardio Jump!
      this.addObstacle('low', [-1, 0, 1], spawnZ, 0.5);
      const coinLane = chooseFairOpenLane(this.lastSafeLane);
      this.addCoin(coinLane, 1.4, spawnZ + 3.5);
      this.addCoin(coinLane, 2.35, spawnZ);
      this.addCoin(coinLane, 1.4, spawnZ - 3.5);
      this.lastSafeLane = coinLane;
      this.nextSpawnDistance = this.distanceM + beatGap;
    } else if (patternIdx === 1) {
      // FULL-WIDTH OVERHEAD LASER GATE -> Mandatory Cardio Duck/Squat!
      this.addObstacle('high', [-1, 0, 1], spawnZ, 0.65);
      const coinLane = chooseFairOpenLane(this.lastSafeLane);
      this.addCoin(coinLane, 0.6, spawnZ + 4);
      this.addCoin(coinLane, 0.6, spawnZ);
      this.addCoin(coinLane, 0.6, spawnZ - 4);
      this.lastSafeLane = coinLane;
      this.nextSpawnDistance = this.distanceM + beatGap;
    } else if (patternIdx === 2) {
      // DOUBLE MONOLITH -> Dodge into the 1 clear lane (fair adjacent bias + extra runway if 2-lane!)
      const openLane = chooseFairOpenLane(this.lastSafeLane);
      const runway = getRunwayMultiplier(this.lastSafeLane, openLane);
      const effectiveZ = spawnZ - (runway - 1) * beatGap * 0.7;
      const blocked = ([-1, 0, 1] as Lane[]).filter((l) => l !== openLane);
      for (const l of blocked) {
        this.addObstacle('tall', [l], effectiveZ, 2.4);
      }
      for (let k = -1; k <= 1; k++) {
        this.addCoin(openLane, 1.05, effectiveZ + k * 3.2);
      }
      this.lastSafeLane = openLane;
      this.nextSpawnDistance = this.distanceM + beatGap * (0.95 + (runway - 1));
    } else if (patternIdx === 3) {
      // SLALOM DUO -> Fair 1-lane-per-beat step, or generous 1.55x gap for a 2-lane cross!
      const firstOpen = chooseFairOpenLane(this.lastSafeLane);
      const firstRunway = getRunwayMultiplier(this.lastSafeLane, firstOpen);
      const firstZ = spawnZ - (firstRunway - 1) * beatGap * 0.6;
      for (const l of ([-1, 0, 1] as Lane[]).filter((x) => x !== firstOpen)) {
        this.addObstacle('tall', [l], firstZ, 2.4);
      }
      this.addCoin(firstOpen, 1.05, firstZ);

      const secondOpen = chooseFairOpenLane(firstOpen);
      const secondRunway = getRunwayMultiplier(firstOpen, secondOpen);
      const secondZ = firstZ - beatGap * secondRunway;
      for (const l of ([-1, 0, 1] as Lane[]).filter((x) => x !== secondOpen)) {
        this.addObstacle('tall', [l], secondZ, 2.4);
      }
      this.addCoin(secondOpen, 1.05, secondZ);
      this.lastSafeLane = secondOpen;
      this.nextSpawnDistance =
        this.distanceM + beatGap * (firstRunway + secondRunway);
    } else if (patternIdx === 4) {
      // JUMP -> DUCK CARDIO COMBO
      this.addObstacle('low', [-1, 0, 1], spawnZ, 0.5);
      this.addCoin(this.lastSafeLane, 2.2, spawnZ);

      const gateZ = spawnZ - beatGap * 1.18;
      this.addObstacle('high', [-1, 0, 1], gateZ, 0.65);
      this.addCoin(this.lastSafeLane, 0.6, gateZ);
      this.nextSpawnDistance = this.distanceM + beatGap * 2.28;
    } else if (patternIdx === 5) {
      // MIXED CHOICE: Tall block in one lane + low hurdle or high gate across the other two
      const tallOptions = ([-1, 0, 1] as Lane[]).filter(
        (l) => l !== this.lastSafeLane
      );
      const tallLane =
        tallOptions[Math.floor(Math.random() * tallOptions.length)];
      const otherLanes = ([-1, 0, 1] as Lane[]).filter((l) => l !== tallLane);
      this.addObstacle('tall', [tallLane], spawnZ, 2.4);
      const kind: ObstacleKind = Math.random() < 0.5 ? 'low' : 'high';
      this.addObstacle(kind, otherLanes, spawnZ, kind === 'low' ? 0.5 : 0.65);
      const rewardLane = otherLanes.includes(this.lastSafeLane)
        ? this.lastSafeLane
        : otherLanes[0];
      this.addCoin(rewardLane, kind === 'low' ? 2.25 : 0.6, spawnZ);
      this.lastSafeLane = rewardLane;
      this.nextSpawnDistance = this.distanceM + beatGap;
    } else if (patternIdx === 6) {
      // FULL-WIDTH BREAKABLE CRYSTAL WALL -> BOXING PUNCH TO SHATTER!
      this.addObstacle('breakable', [-1, 0, 1], spawnZ, 0.6);
      this.addCoin(this.lastSafeLane, 1.35, spawnZ + 4);
      this.addCoin(this.lastSafeLane, 1.35, spawnZ - 4);
      this.nextSpawnDistance = this.distanceM + beatGap * 1.12;
    } else {
      // BROKEN-BRIDGE GRAPPLE CHASM -> SPIDER-MAN WEB-SWING ACROSS!
      this.addObstacle('chasm', [-1, 0, 1], spawnZ, 8.2, 6.3);
      // High-altitude coin arc right along the pendulum swing path!
      this.addCoin(this.lastSafeLane, 2.2, spawnZ + 3.2);
      this.addCoin(this.lastSafeLane, 3.3, spawnZ);
      this.addCoin(this.lastSafeLane, 2.2, spawnZ - 3.2);
      this.nextSpawnDistance = this.distanceM + beatGap * 1.45;
    }
  }

  private addObstacle(
    kind: ObstacleKind,
    lanes: number[],
    z: number,
    depth: number,
    anchorY?: number
  ): void {
    const { mesh, cueMeshes } = this.scene.createObstacleMesh(kind, lanes);
    mesh.position.z = z;
    this.obstacles.push({
      id: this.nextEntityId++,
      kind,
      lanes,
      z,
      depth,
      anchorY,
      cleared: false,
      cueMeshes,
      mesh,
    });
  }

  private addCoin(lane: number, y: number, z: number): void {
    const mesh = this.scene.createCoinMesh(lane, y, z);
    this.coins.push({
      id: this.nextEntityId++,
      lane,
      y,
      z,
      collected: false,
      mesh,
    });
  }

  private clearWorld(): void {
    for (const obs of this.obstacles) {
      this.scene.removeObject(obs.mesh);
    }
    for (const coin of this.coins) {
      this.scene.removeObject(coin.mesh);
    }
    this.obstacles = [];
    this.coins = [];
  }

  private emitSnapshot(): void {
    this.callbacks.onSnapshot({
      mode: this.mode,
      score: Math.floor(this.score),
      bestScore: Math.max(this.bestScore, Math.floor(this.score)),
      distanceM: Math.floor(this.distanceM),
      speedMultiplier: Number((this.speed / BASE_SPEED).toFixed(1)),
      comboMultiplier: this.comboMultiplier,
      coins: this.coinsCollected,
      lane: this.targetLane,
      hearts: this.hearts,
      maxHearts: MAX_HEARTS,
      cardio: {
        jumps: this.cardio.jumps,
        ducks: this.cardio.ducks,
        dodges: this.cardio.dodges,
        punches: this.cardio.punches,
        swings: this.cardio.swings,
        kcal: Number(this.cardio.kcal.toFixed(1)),
      },
    });
  }

  private loadBestScore(): number {
    try {
      const val = Number(localStorage.getItem(BEST_SCORE_KEY) ?? '0');
      return Number.isFinite(val) && val > 0 ? Math.floor(val) : 0;
    } catch {
      return 0;
    }
  }

  private saveBestScore(score: number): void {
    try {
      localStorage.setItem(BEST_SCORE_KEY, String(score));
    } catch {
      // ignore storage restrictions
    }
  }

  dispose(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.clearWorld();
    this.scene.dispose();
  }
}
