import * as THREE from 'three';
import { BadmintonAI } from './ai';
import { SoundEngine } from './audio';
import {
  ShotSolveResult,
  applyDispersionToTarget,
  computeDispersionRadius,
  computeStaminaReachFactor,
  solveShotVelocity,
} from './ballistics';
import {
  AthleteAnimState,
  CharacterVisualAdapter,
  ProceduralBadmintonAthlete,
  mapShotTypeToAnim,
} from './characterRig';
import {
  AIDifficulty,
  COURT,
  GameMode,
  MATCH_RULES,
  PHYSICS,
  PLAYER_PARAMS,
  STAMINA,
  ShotType,
  Side,
  TimingGrade,
} from './constants';
import { CourtArena } from './court';
import { EffectsManager } from './effects';
import { InputController, ReleasedShotCommand, ShotButtonType } from './input';
import {
  ShuttleState,
  createShuttleState,
  getServiceBoxBounds,
  isInSinglesCourt,
  isValidServiceLanding,
  predictLanding,
  stepShuttle,
} from './physics';

export type MatchPhase = 'menu' | 'serve_ready' | 'rally' | 'point_over' | 'match_over';

export interface HudState {
  playerScore: number;
  aiScore: number;
  playerStamina: number;
  aiStamina: number;
  server: Side;
  mode: GameMode;
  difficulty: AIDifficulty;
  phase: MatchPhase;
  smashLocked: boolean;
  speedKmh: number;
  speedVisible: boolean;
  feedbackText: string;
  feedbackTone: 'neutral' | 'good' | 'warn' | 'bad';
  bannerTitle: string;
  bannerSubtitle: string;
  netWarningVisible: boolean;
  paused: boolean;
  muted: boolean;
}

interface AthleteRuntime {
  side: Side;
  x: number;
  z: number;
  vx: number;
  vz: number;
  stamina: number;
  animState: AthleteAnimState;
  animTime: number;
  swingLockTimer: number;
  jumpHeight: number;
  jumpTimer: number;
  forehand: boolean;
  contactTarget: THREE.Vector3 | null;
  adapter: CharacterVisualAdapter;
}

interface BufferedShot {
  command: ReleasedShotCommand;
  expiresAt: number;
}

export class BadmintonEngine {
  private readonly container: HTMLElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly court: CourtArena;
  private readonly effects: EffectsManager;
  private readonly audio: SoundEngine;
  private readonly ai: BadmintonAI;
  private readonly input: InputController;
  private readonly onHudUpdate: (state: HudState) => void;

  private readonly player: AthleteRuntime;
  private readonly opponent: AthleteRuntime;
  private readonly shuttle: ShuttleState;

  private phase: MatchPhase = 'menu';
  private mode: GameMode = 'match';
  private server: Side = 'player';
  private playerScore = 0;
  private aiScore = 0;
  private isServiceFlight = false;
  private shotSequenceId = 0;

  private paused = false;
  private contextLost = false;
  private rafId = 0;
  private lastTimeMs = 0;
  private accumulator = 0;
  private elapsedSec = 0;
  private hitStopTimer = 0;
  private phaseTimer = 0;

  private cameraShakeTime = 0;
  private cameraShakeIntensity = 0;
  private cameraZoomBoost = 0;
  private baseCamPos = new THREE.Vector3(0, 7.6, 11.4);
  private baseLookAt = new THREE.Vector3(0, 0.9, -0.75);

  private homeLandingActive = false;
  private homeLandingX = 0;
  private homeLandingZ = 0;
  private homeLandingTotalTime = 1;
  private homeLandingElapsed = 0;

  private bufferedShot: BufferedShot | null = null;
  private lastSolvePreview: ShotSolveResult | null = null;
  private lastPreviewShotType: ShotType = 'clear';
  private hudSyncTimer = 0;

  private feedbackText = '';
  private feedbackTone: HudState['feedbackTone'] = 'neutral';
  private feedbackTimer = 0;
  private speedKmh = 0;
  private speedTimer = 0;
  private bannerTitle = '';
  private bannerSubtitle = '';
  private netWarningVisible = false;

  private readonly boundResize: () => void;
  private readonly boundVisibility: () => void;
  private readonly boundContextLost: (e: Event) => void;
  private readonly boundContextRestored: () => void;

  constructor(
    container: HTMLElement,
    input: InputController,
    onHudUpdate: (state: HudState) => void
  ) {
    this.container = container;
    this.input = input;
    this.onHudUpdate = onHudUpdate;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0c1522);
    this.scene.fog = new THREE.Fog(0x0c1522, 18, 34);

    this.camera = new THREE.PerspectiveCamera(44, 9 / 16, 0.2, 60);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;

    this.container.appendChild(this.renderer.domElement);

    this.court = new CourtArena(this.renderer);
    this.scene.add(this.court.group);

    this.effects = new EffectsManager();
    this.scene.add(this.effects.group);

    this.audio = new SoundEngine();
    this.ai = new BadmintonAI();

    this.player = this.createAthlete('player', 0.85, PLAYER_PARAMS.HOME_Z_PLAYER);
    this.opponent = this.createAthlete('ai', -0.85, PLAYER_PARAMS.HOME_Z_AI);
    this.scene.add(this.player.adapter.root);
    this.scene.add(this.opponent.adapter.root);

    this.shuttle = createShuttleState(0.6, 1.15, 2.9, 'player');

    this.boundResize = () => this.handleResize();
    this.boundVisibility = () => this.handleVisibilityChange();
    this.boundContextLost = (e: Event) => {
      e.preventDefault();
      this.contextLost = true;
    };
    this.boundContextRestored = () => {
      this.contextLost = false;
      this.handleResize();
    };

    window.addEventListener('resize', this.boundResize);
    document.addEventListener('visibilitychange', this.boundVisibility);
    this.renderer.domElement.addEventListener('webglcontextlost', this.boundContextLost, false);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.boundContextRestored, false);

    this.handleResize();
    this.setupServePositions();
    this.emitHud();
    this.lastTimeMs = performance.now();
    this.rafId = requestAnimationFrame((t) => this.loop(t));
  }

  private createAthlete(side: Side, x: number, z: number): AthleteRuntime {
    return {
      side,
      x,
      z,
      vx: 0,
      vz: 0,
      stamina: STAMINA.MAX,
      animState: 'idle',
      animTime: 0,
      swingLockTimer: 0,
      jumpHeight: 0,
      jumpTimer: 0,
      forehand: true,
      contactTarget: null,
      adapter: new ProceduralBadmintonAthlete(side),
    };
  }

  public unlockAudio(): void {
    this.audio.unlock();
  }

  public startGame(mode: GameMode, difficulty: AIDifficulty): void {
    this.audio.unlock();
    this.mode = mode;
    this.ai.setDifficulty(difficulty);
    this.playerScore = 0;
    this.aiScore = 0;
    this.server = 'player';
    this.player.stamina = STAMINA.MAX;
    this.opponent.stamina = STAMINA.MAX;
    this.paused = false;
    this.bannerTitle = '';
    this.bannerSubtitle = '';
    this.input.reset();
    this.setupServePositions();
    this.emitHud();
  }

  public setDifficulty(diff: AIDifficulty): void {
    this.ai.setDifficulty(diff);
    this.emitHud();
  }

  public togglePause(): void {
    if (this.phase === 'menu' || this.phase === 'match_over') {
      return;
    }
    this.paused = !this.paused;
    this.input.reset();
    this.emitHud();
  }

  public toggleMute(): void {
    this.audio.unlock();
    this.audio.setMuted(!this.audio.isMuted());
    this.emitHud();
  }

  public returnToMenu(): void {
    this.phase = 'menu';
    this.paused = false;
    this.input.reset();
    this.effects.updateAimVisual({
      visible: false,
      targetX: 0,
      targetZ: 0,
      dispersionRadius: 0.2,
      netBlocked: false,
      netHitX: 0,
      netHitY: 0,
      path: [],
      isSmash: false,
    });
    this.effects.updateHomeLandingMarker(false, 0, 0, 1);
    this.emitHud();
  }

  private handleResize(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    const aspect = w / h;

    this.renderer.setSize(w, h, false);
    this.camera.aspect = aspect;

    if (aspect < 0.52) {
      this.camera.fov = 52;
      this.baseCamPos.set(0, 8.7, 13.0);
      this.baseLookAt.set(0, 0.75, -0.65);
    } else if (aspect < 0.62) {
      this.camera.fov = 48;
      this.baseCamPos.set(0, 8.1, 12.1);
      this.baseLookAt.set(0, 0.85, -0.7);
    } else if (aspect < 0.85) {
      this.camera.fov = 44;
      this.baseCamPos.set(0, 7.6, 11.4);
      this.baseLookAt.set(0, 0.9, -0.75);
    } else {
      this.camera.fov = 41;
      this.baseCamPos.set(0, 7.4, 11.1);
      this.baseLookAt.set(0, 0.9, -0.8);
    }

    this.camera.updateProjectionMatrix();
  }

  private handleVisibilityChange(): void {
    if (document.hidden && this.phase !== 'menu' && this.phase !== 'match_over') {
      this.paused = true;
      this.input.reset();
      this.emitHud();
    }
  }

  private setupServePositions(): void {
    this.phase = 'serve_ready';
    this.phaseTimer = this.server === 'ai' ? 0.9 : 0;
    this.isServiceFlight = true;
    this.homeLandingActive = false;
    this.bufferedShot = null;
    this.netWarningVisible = false;
    this.effects.clearTrail();
    this.effects.updateHomeLandingMarker(false, 0, 0, 1);
    this.ai.resetForPoint();

    const serverScore = this.server === 'player' ? this.playerScore : this.aiScore;
    const isEven = serverScore % 2 === 0;

    if (this.server === 'player') {
      const sideX = isEven ? 0.95 : -0.95;
      this.player.x = sideX;
      this.player.z = 2.65;
      this.opponent.x = -sideX * 1.1;
      this.opponent.z = -3.85;
      this.shuttle.x = this.player.x - 0.16;
      this.shuttle.y = 1.12;
      this.shuttle.z = this.player.z - 0.32;
    } else {
      const sideX = isEven ? -0.95 : 0.95;
      this.opponent.x = sideX;
      this.opponent.z = -2.65;
      this.player.x = -sideX * 1.1;
      this.player.z = 3.85;
      this.shuttle.x = this.opponent.x + 0.16;
      this.shuttle.y = 1.12;
      this.shuttle.z = this.opponent.z + 0.32;
    }

    this.player.vx = 0;
    this.player.vz = 0;
    this.opponent.vx = 0;
    this.opponent.vz = 0;
    this.player.animState = 'idle';
    this.opponent.animState = 'idle';
    this.player.jumpHeight = 0;
    this.opponent.jumpHeight = 0;

    this.shuttle.vx = 0;
    this.shuttle.vy = 0;
    this.shuttle.vz = 0;
    this.shuttle.active = false;
    this.shuttle.lastHitter = this.server;
    this.shuttle.netTouched = false;
    this.shuttle.dirX = 0;
    this.shuttle.dirY = 0.2;
    this.shuttle.dirZ = this.server === 'player' ? -1 : 1;

    this.bannerTitle = this.server === 'player' ? 'LUOT BAN GIAO CAU' : 'AI CHUAN BI GIAO';
    this.bannerSubtitle = this.server === 'player' ? 'GIU VA KEO NUT DANH DE GIAO' : '';
  }

  private loop(nowMs: number): void {
    this.rafId = requestAnimationFrame((t) => this.loop(t));
    if (this.contextLost) {
      return;
    }

    const rawDt = Math.min(PHYSICS.MAX_FRAME_DT, Math.max(0, (nowMs - this.lastTimeMs) * 0.001));
    this.lastTimeMs = nowMs;

    if (!this.paused) {
      if (this.hitStopTimer > 0) {
        this.hitStopTimer -= rawDt;
      } else {
        this.elapsedSec += rawDt;
        this.input.update(rawDt);
        this.updateGameplay(rawDt);
        this.court.update(rawDt);
        this.effects.update(rawDt);
      }
      this.updateCamera(rawDt);
    }

    this.effects.updateShuttle(this.shuttle);
    this.renderer.render(this.scene, this.camera);

    this.hudSyncTimer += rawDt;
    if (this.hudSyncTimer >= 0.05) {
      this.hudSyncTimer = 0;
      this.emitHud();
    }
  }

  private updateGameplay(dt: number): void {
    if (this.feedbackTimer > 0) {
      this.feedbackTimer -= dt;
      if (this.feedbackTimer <= 0) {
        this.feedbackText = '';
      }
    }
    if (this.speedTimer > 0) {
      this.speedTimer -= dt;
      if (this.speedTimer <= 0) {
        this.speedKmh = 0;
      }
    }

    if (this.phase === 'menu' || this.phase === 'match_over') {
      this.updateAthleteVisual(this.player, dt);
      this.updateAthleteVisual(this.opponent, dt);
      return;
    }

    if (this.phase === 'point_over') {
      this.phaseTimer -= dt;
      this.updateAthleteVisual(this.player, dt);
      this.updateAthleteVisual(this.opponent, dt);
      if (this.phaseTimer <= 0) {
        this.setupServePositions();
      }
      return;
    }

    const snap = this.input.getSnapshot();
    const released = this.input.consumePendingRelease();
    if (released) {
      this.bufferedShot = {
        command: released,
        expiresAt: this.elapsedSec + PLAYER_PARAMS.INPUT_BUFFER_SEC,
      };
    }

    if (this.bufferedShot && this.elapsedSec > this.bufferedShot.expiresAt) {
      this.bufferedShot = null;
    }

    if (this.phase === 'serve_ready') {
      this.updateServeReady(dt, snap);
      this.updateAthleteVisual(this.player, dt);
      this.updateAthleteVisual(this.opponent, dt);
      return;
    }

    this.moveAthlete(this.player, snap.moveX, snap.moveZ, dt, true);
    this.updateAimPreview(snap);

    const aiDecision = this.ai.update(
      dt,
      this.shuttle,
      this.shotSequenceId,
      this.opponent.x,
      this.opponent.z,
      this.opponent.stamina,
      this.player.x,
      this.player.z,
      this.mode === 'practice'
    );
    this.moveAthlete(this.opponent, aiDecision.moveX, aiDecision.moveZ, dt, false);

    if (this.bufferedShot) {
      if (this.tryExecutePlayerRallyShot(this.bufferedShot.command)) {
        this.bufferedShot = null;
      }
    }

    if (aiDecision.shouldHit && this.shuttle.active && this.shuttle.lastHitter === 'player') {
      this.executeAIShot(aiDecision);
    }

    this.accumulator += dt;
    while (this.accumulator >= PHYSICS.FIXED_DT) {
      this.accumulator -= PHYSICS.FIXED_DT;
      this.stepShuttlePhysics(PHYSICS.FIXED_DT);
    }

    if (this.homeLandingActive) {
      this.homeLandingElapsed += dt;
      const remainRatio = Math.max(0, 1 - this.homeLandingElapsed / Math.max(0.05, this.homeLandingTotalTime));
      this.effects.updateHomeLandingMarker(true, this.homeLandingX, this.homeLandingZ, remainRatio);
    } else {
      this.effects.updateHomeLandingMarker(false, 0, 0, 1);
    }

    this.updateAthleteVisual(this.player, dt);
    this.updateAthleteVisual(this.opponent, dt);
  }

  private updateServeReady(dt: number, snap: ReturnType<InputController['getSnapshot']>): void {
    if (this.server === 'player') {
      const box = getServiceBoxBounds('player', this.playerScore);
      const isEven = this.playerScore % 2 === 0;
      const minPx = isEven ? 0.25 : -COURT.SINGLES_HALF_WIDTH + 0.35;
      const maxPx = isEven ? COURT.SINGLES_HALF_WIDTH - 0.35 : -0.25;

      this.player.x = Math.max(minPx, Math.min(maxPx, this.player.x + snap.moveX * 2.2 * dt));
      this.player.z = Math.max(COURT.SHORT_SERVICE_LINE + 0.35, Math.min(COURT.HALF_LENGTH - 0.5, this.player.z + snap.moveZ * 2.2 * dt));

      this.shuttle.x = this.player.x - 0.16;
      this.shuttle.y = 1.12;
      this.shuttle.z = this.player.z - 0.32;

      if (snap.charge) {
        const target = this.computeServeTarget(box, snap.charge.shotType, snap.charge.powerRatio, snap.charge.aimOffsetX, snap.charge.aimOffsetZ);
        const solved = solveShotVelocity({
          originX: this.shuttle.x,
          originY: this.shuttle.y,
          originZ: this.shuttle.z,
          targetX: target.x,
          targetZ: target.z,
          shotType: 'serve',
          hitter: 'player',
          powerRatio: snap.charge.powerRatio,
          stamina: this.player.stamina,
          collectPath: true,
        });
        this.lastSolvePreview = solved;
        this.player.animState = 'charge';
        this.player.forehand = true;
        this.input.setChargeProgressUI(snap.charge.shotType, snap.charge.powerRatio, false);
        this.effects.updateAimVisual({
          visible: true,
          targetX: solved.actualTargetX,
          targetZ: solved.actualTargetZ,
          dispersionRadius: solved.dispersionRadius,
          netBlocked: solved.netBlocked,
          netHitX: solved.netHitX,
          netHitY: solved.netHitY,
          path: solved.path,
          isSmash: false,
        });
      } else {
        this.input.setChargeProgressUI(null, 0, false);
        this.effects.updateAimVisual({
          visible: false,
          targetX: 0,
          targetZ: 0,
          dispersionRadius: 0.15,
          netBlocked: false,
          netHitX: 0,
          netHitY: 0,
          path: [],
          isSmash: false,
        });
      }

      if (this.bufferedShot) {
        const cmd = this.bufferedShot.command;
        this.bufferedShot = null;
        const target = this.computeServeTarget(box, cmd.shotType, cmd.powerRatio, cmd.aimOffsetX, cmd.aimOffsetZ);
        const solved = solveShotVelocity({
          originX: this.shuttle.x,
          originY: this.shuttle.y,
          originZ: this.shuttle.z,
          targetX: target.x,
          targetZ: target.z,
          shotType: 'serve',
          hitter: 'player',
          powerRatio: cmd.powerRatio,
          stamina: this.player.stamina,
        });
        this.launchShuttle(this.player, solved, 'serve', false, 'perfect');
        this.phase = 'rally';
        this.bannerTitle = '';
        this.bannerSubtitle = '';
      }
    } else {
      this.moveAthlete(this.player, snap.moveX, snap.moveZ, dt, true);
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        const box = getServiceBoxBounds('ai', this.aiScore);
        const tx = THREE.MathUtils.lerp(box.minX + 0.35, box.maxX - 0.35, Math.random());
        const tz = THREE.MathUtils.lerp(box.minZ + 0.45, box.maxZ - 0.55, Math.random());
        const solved = solveShotVelocity({
          originX: this.shuttle.x,
          originY: this.shuttle.y,
          originZ: this.shuttle.z,
          targetX: tx,
          targetZ: tz,
          shotType: 'serve',
          hitter: 'ai',
          powerRatio: 0.65,
          stamina: this.opponent.stamina,
        });
        this.launchShuttle(this.opponent, solved, 'serve', false, 'perfect');
        this.phase = 'rally';
        this.bannerTitle = '';
        this.bannerSubtitle = '';
      }
    }
  }

  private computeServeTarget(
    box: { minX: number; maxX: number; minZ: number; maxZ: number },
    shotBtn: ShotButtonType,
    powerRatio: number,
    aimOffsetX: number,
    aimOffsetZ: number
  ): { x: number; z: number } {
    const padX = 0.24;
    const padZ = 0.25;
    const centerX = (box.minX + box.maxX) * 0.5;
    const halfSpanX = (box.maxX - box.minX) * 0.5 - padX;
    const x = THREE.MathUtils.clamp(centerX + aimOffsetX * halfSpanX, box.minX + padX, box.maxX - padX);

    let depthRatio = shotBtn === 'drop' ? 0.14 + powerRatio * 0.2 : 0.35 + powerRatio * 0.58;
    depthRatio = THREE.MathUtils.clamp(depthRatio - aimOffsetZ * 0.35, 0.08, 0.92);
    const z = THREE.MathUtils.lerp(box.maxZ - padZ, box.minZ + padZ, depthRatio);
    return { x, z };
  }

  private computeRallyTarget(
    shotBtn: ShotButtonType,
    powerRatio: number,
    aimOffsetX: number,
    aimOffsetZ: number
  ): { x: number; z: number; effectiveShot: ShotType; smashLocked: boolean } {
    const reachFactor = computeStaminaReachFactor(this.player.stamina);
    const maxWidth = (COURT.SINGLES_HALF_WIDTH - 0.18) * reachFactor;
    const x = THREE.MathUtils.clamp(aimOffsetX * maxWidth, -maxWidth, maxWidth);

    let effectiveShot: ShotType = shotBtn;
    let smashLocked = false;

    if (shotBtn === 'smash') {
      const canJump =
        this.shuttle.y >= PLAYER_PARAMS.JUMP_SMASH_MIN_SHUTTLE_Y &&
        this.player.stamina >= STAMINA.JUMP_SMASH_LOCK;
      if (this.player.stamina < STAMINA.JUMP_SMASH_LOCK) {
        smashLocked = true;
        effectiveShot = 'drive';
      } else if (!canJump && this.shuttle.y < 1.62) {
        effectiveShot = 'drive';
      } else {
        effectiveShot = 'smash';
      }
    }

    let z: number;
    if (effectiveShot === 'drop') {
      const baseZ = -0.82 - powerRatio * 1.1;
      z = THREE.MathUtils.clamp(baseZ + aimOffsetZ * 0.95, -2.55, -0.58);
    } else if (effectiveShot === 'smash') {
      const deepMax = -2.1 - (3.85 * reachFactor);
      const baseZ = THREE.MathUtils.lerp(-2.2, deepMax, powerRatio);
      z = THREE.MathUtils.clamp(baseZ + aimOffsetZ * 1.55, -COURT.HALF_LENGTH + 0.25, -1.65);
    } else if (effectiveShot === 'drive') {
      const deepMax = -2.6 - (3.3 * reachFactor);
      const baseZ = THREE.MathUtils.lerp(-2.8, deepMax, powerRatio);
      z = THREE.MathUtils.clamp(baseZ + aimOffsetZ * 1.4, -COURT.HALF_LENGTH + 0.25, -2.1);
    } else {
      const deepMax = -2.75 - (3.85 * reachFactor);
      const baseZ = THREE.MathUtils.lerp(-2.85, deepMax, powerRatio);
      z = THREE.MathUtils.clamp(baseZ + aimOffsetZ * 1.45, -COURT.HALF_LENGTH + 0.2, -2.35);
    }

    return { x, z, effectiveShot, smashLocked };
  }

  private updateAimPreview(snap: ReturnType<InputController['getSnapshot']>): void {
    if (!snap.charge) {
      this.netWarningVisible = false;
      this.input.setChargeProgressUI(null, 0, false);
      this.effects.updateAimVisual({
        visible: false,
        targetX: 0,
        targetZ: 0,
        dispersionRadius: 0.2,
        netBlocked: false,
        netHitX: 0,
        netHitY: 0,
        path: [],
        isSmash: false,
      });
      return;
    }

    const { x, z, effectiveShot, smashLocked } = this.computeRallyTarget(
      snap.charge.shotType,
      snap.charge.powerRatio,
      snap.charge.aimOffsetX,
      snap.charge.aimOffsetZ
    );

    const originX = this.homeLandingActive ? this.homeLandingX : this.player.x;
    const originZ = this.homeLandingActive ? Math.max(0.45, this.homeLandingZ) : Math.max(0.45, this.player.z);
    const originY =
      effectiveShot === 'smash'
        ? Math.max(2.15, Math.min(2.65, this.shuttle.y))
        : effectiveShot === 'drop'
          ? Math.max(1.45, Math.min(2.2, this.shuttle.y))
          : Math.max(1.25, Math.min(2.15, this.shuttle.y));

    const solved = solveShotVelocity({
      originX,
      originY,
      originZ,
      targetX: x,
      targetZ: z,
      shotType: effectiveShot,
      hitter: 'player',
      powerRatio: snap.charge.powerRatio,
      stamina: this.player.stamina,
      collectPath: true,
    });

    const reachDist = Math.hypot(originX - this.player.x, originZ - this.player.z);
    const stretch = reachDist / PLAYER_PARAMS.REACH_RADIUS_XZ;
    solved.dispersionRadius = computeDispersionRadius(this.player.stamina, effectiveShot, stretch);

    this.lastSolvePreview = solved;
    this.lastPreviewShotType = effectiveShot;
    this.netWarningVisible = solved.netBlocked;

    this.player.forehand = originX >= this.player.x - 0.12;
    if (this.player.swingLockTimer <= 0) {
      this.player.animState = 'charge';
    }

    this.input.setChargeProgressUI(snap.charge.shotType, snap.charge.powerRatio, smashLocked);
    this.effects.updateAimVisual({
      visible: true,
      targetX: solved.actualTargetX,
      targetZ: solved.actualTargetZ,
      dispersionRadius: solved.dispersionRadius,
      netBlocked: solved.netBlocked,
      netHitX: solved.netHitX,
      netHitY: solved.netHitY,
      path: solved.path,
      isSmash: effectiveShot === 'smash',
    });
  }

  private tryExecutePlayerRallyShot(cmd: ReleasedShotCommand): boolean {
    if (!this.shuttle.active || this.shuttle.lastHitter !== 'ai' || this.shuttle.z < 0.08) {
      return false;
    }

    const distXZ = Math.hypot(this.shuttle.x - this.player.x, this.shuttle.z - this.player.z);
    if (
      distXZ > PLAYER_PARAMS.REACH_RADIUS_XZ ||
      this.shuttle.y < PLAYER_PARAMS.REACH_MIN_Y ||
      this.shuttle.y > PLAYER_PARAMS.REACH_MAX_Y
    ) {
      return false;
    }

    const { x, z, effectiveShot, smashLocked } = this.computeRallyTarget(
      cmd.shotType,
      cmd.powerRatio,
      cmd.aimOffsetX,
      cmd.aimOffsetZ
    );

    if (cmd.shotType === 'smash' && smashLocked) {
      this.audio.playStaminaWarning();
      this.showFeedback('THIEU THE LUC', 'warn');
    }

    const stretchRatio = distXZ / PLAYER_PARAMS.REACH_RADIUS_XZ;
    let timingGrade: TimingGrade = 'perfect';
    if (this.shuttle.y > 2.35 && this.shuttle.vy > 1.8) {
      timingGrade = 'early';
    } else if (this.shuttle.y < 0.72 || stretchRatio > 0.82) {
      timingGrade = 'late';
    } else if (this.player.stamina < STAMINA.LOW_THRESHOLD && stretchRatio > 0.6) {
      timingGrade = 'late';
    }

    const dispersion = computeDispersionRadius(this.player.stamina, effectiveShot, stretchRatio);
    const dispersed = applyDispersionToTarget(x, z, dispersion, timingGrade);

    const isJumpSmash =
      effectiveShot === 'smash' &&
      !smashLocked &&
      this.shuttle.y >= PLAYER_PARAMS.JUMP_SMASH_MIN_SHUTTLE_Y;

    const contactY = isJumpSmash
      ? Math.min(2.85, Math.max(this.shuttle.y, 2.25))
      : this.shuttle.y;

    const solved = solveShotVelocity({
      originX: this.shuttle.x,
      originY: contactY,
      originZ: this.shuttle.z,
      targetX: dispersed.x,
      targetZ: dispersed.z,
      shotType: effectiveShot,
      hitter: 'player',
      powerRatio: cmd.powerRatio,
      stamina: this.player.stamina,
    });

    if (this.shuttle.z < 2.2 && stretchRatio > 0.65 && !isJumpSmash) {
      this.player.animState = 'lunge';
      this.player.stamina = Math.max(0, this.player.stamina - STAMINA.LUNGE_COST);
    }

    this.spendShotStamina(this.player, effectiveShot, cmd.powerRatio, isJumpSmash);
    this.launchShuttle(this.player, solved, effectiveShot, isJumpSmash, timingGrade);

    const label = timingGrade === 'perfect' ? 'CHUAN' : timingGrade === 'early' ? 'SOM' : 'TRE';
    this.showFeedback(label, timingGrade === 'perfect' ? 'good' : 'warn');

    if (isJumpSmash) {
      this.hitStopTimer = timingGrade === 'perfect' ? 0.042 : 0.028;
      this.cameraShakeTime = 0.22;
      this.cameraShakeIntensity = timingGrade === 'perfect' ? 0.16 : 0.1;
      this.cameraZoomBoost = 0.72;
      if (timingGrade === 'perfect' && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try {
          navigator.vibrate(25);
        } catch {
          // Ignore unsupported browser vibration errors
        }
      }
    }

    this.effects.updateAimVisual({
      visible: false,
      targetX: 0,
      targetZ: 0,
      dispersionRadius: 0.2,
      netBlocked: false,
      netHitX: 0,
      netHitY: 0,
      path: [],
      isSmash: false,
    });
    this.netWarningVisible = false;
    return true;
  }

  private executeAIShot(decision: ReturnType<BadmintonAI['update']>): void {
    const isJumpSmash =
      decision.wantsJumpSmash &&
      decision.shotType === 'smash' &&
      this.opponent.stamina >= STAMINA.JUMP_SMASH_LOCK;

    const solved = solveShotVelocity({
      originX: this.shuttle.x,
      originY: isJumpSmash ? Math.max(this.shuttle.y, 2.2) : this.shuttle.y,
      originZ: this.shuttle.z,
      targetX: decision.targetX,
      targetZ: decision.targetZ,
      shotType: decision.shotType,
      hitter: 'ai',
      powerRatio: decision.powerRatio,
      stamina: this.opponent.stamina,
    });

    this.spendShotStamina(this.opponent, decision.shotType, decision.powerRatio, isJumpSmash);
    this.launchShuttle(this.opponent, solved, decision.shotType, isJumpSmash, 'perfect');
  }

  private spendShotStamina(
    athlete: AthleteRuntime,
    shotType: ShotType,
    powerRatio: number,
    isJumpSmash: boolean
  ): void {
    let cost = 0;
    if (shotType === 'smash') {
      cost = STAMINA.SMASH_BASE_COST + powerRatio * STAMINA.SMASH_POWER_COST + (isJumpSmash ? 4 : 0);
    } else if (shotType === 'clear') {
      cost = STAMINA.CLEAR_BASE_COST + powerRatio * STAMINA.CLEAR_POWER_COST;
    } else if (shotType === 'drive') {
      cost = STAMINA.DRIVE_COST;
    } else if (shotType === 'drop') {
      cost = STAMINA.DROP_COST;
    }
    athlete.stamina = Math.max(0, athlete.stamina - cost);
  }

  private launchShuttle(
    hitter: AthleteRuntime,
    solved: ShotSolveResult,
    shotType: ShotType,
    isJumpSmash: boolean,
    timing: TimingGrade
  ): void {
    this.shuttle.vx = solved.vx;
    this.shuttle.vy = solved.vy;
    this.shuttle.vz = solved.vz;
    this.shuttle.active = true;
    this.shuttle.lastHitter = hitter.side;
    this.shuttle.netTouched = false;
    this.isServiceFlight = shotType === 'serve';
    this.shotSequenceId++;

    const spd = Math.max(0.01, solved.speed);
    this.shuttle.dirX = solved.vx / spd;
    this.shuttle.dirY = solved.vy / spd;
    this.shuttle.dirZ = solved.vz / spd;
    this.shuttle.dirVx = 0;
    this.shuttle.dirVy = 0;
    this.shuttle.dirVz = 0;

    hitter.forehand = hitter.side === 'player' ? this.shuttle.x >= hitter.x - 0.1 : this.shuttle.x <= hitter.x + 0.1;
    hitter.contactTarget = new THREE.Vector3(this.shuttle.x, this.shuttle.y, this.shuttle.z);
    hitter.animState = mapShotTypeToAnim(shotType, isJumpSmash);
    hitter.animTime = 0;
    hitter.swingLockTimer = isJumpSmash ? 0.52 : 0.3;

    if (isJumpSmash) {
      hitter.jumpTimer = 0.52;
    }

    const receiver = hitter.side === 'player' ? this.opponent : this.player;
    if (receiver.swingLockTimer <= 0) {
      receiver.animState = 'split_step';
      receiver.animTime = 0;
    }

    this.effects.clearTrail();
    this.effects.setTrailStyle(shotType === 'smash');
    this.effects.spawnHitBurst(this.shuttle.x, this.shuttle.y, this.shuttle.z, shotType === 'smash');
    this.audio.playShot(shotType, solved.speedKmh, timing);

    if (shotType === 'smash' || solved.speedKmh >= 180) {
      this.speedKmh = solved.speedKmh;
      this.speedTimer = 1.45;
    }

    if (hitter.side === 'ai') {
      this.refreshHomeLandingPrediction();
    } else {
      this.homeLandingActive = false;
    }
  }

  private refreshHomeLandingPrediction(): void {
    const pred = predictLanding(this.shuttle, false, 4, true);
    if (pred.z > 0.05 && pred.timeToLand > 0.04) {
      this.homeLandingActive = true;
      this.homeLandingX = pred.x;
      this.homeLandingZ = pred.z;
      this.homeLandingTotalTime = pred.timeToLand;
      this.homeLandingElapsed = 0;
    } else {
      this.homeLandingActive = false;
    }
  }

  private stepShuttlePhysics(dt: number): void {
    if (!this.shuttle.active) {
      return;
    }

    const stepRes = stepShuttle(this.shuttle, dt, true);

    if (stepRes.netEvent !== 'none') {
      const isCord = stepRes.netEvent === 'cord_over' || stepRes.netEvent === 'cord_back';
      this.court.triggerNetWave(stepRes.netHitX, stepRes.netHitY, isCord ? 1.15 : 0.85);
      this.audio.playNetHit(isCord);
      if (stepRes.netEvent === 'cord_over' && this.shuttle.lastHitter === 'ai') {
        this.refreshHomeLandingPrediction();
      } else if (stepRes.netEvent !== 'cord_over') {
        this.homeLandingActive = false;
      }
    }

    if (stepRes.hitFloor) {
      this.audio.playFloorBounce();
      this.homeLandingActive = false;
      this.resolveRallyPoint();
    }
  }

  private resolveRallyPoint(): void {
    const landX = this.shuttle.x;
    const landZ = this.shuttle.z;
    const hitter = this.shuttle.lastHitter;
    const landedOnHitterSide = (hitter === 'player' && landZ >= 0) || (hitter === 'ai' && landZ <= 0);

    let winner: Side;
    let reason: string;

    if (landedOnHitterSide) {
      winner = hitter === 'player' ? 'ai' : 'player';
      reason = 'CHAM LUOI';
    } else if (this.isServiceFlight) {
      const serverScore = hitter === 'player' ? this.playerScore : this.aiScore;
      const validServe = isValidServiceLanding(landX, landZ, hitter, serverScore);
      if (validServe) {
        winner = hitter;
        reason = 'GIAO CAU AN DIEM';
      } else {
        winner = hitter === 'player' ? 'ai' : 'player';
        reason = 'LOI GIAO CAU';
      }
    } else if (isInSinglesCourt(landX, landZ)) {
      winner = hitter;
      reason = 'TRONG SAN';
    } else {
      winner = hitter === 'player' ? 'ai' : 'player';
      reason = 'NGOAI BIEN';
    }

    this.player.stamina = Math.min(STAMINA.MAX, this.player.stamina + STAMINA.REGEN_BETWEEN_POINTS);
    this.opponent.stamina = Math.min(STAMINA.MAX, this.opponent.stamina + STAMINA.REGEN_BETWEEN_POINTS);

    if (this.mode === 'practice') {
      this.server = 'player';
      this.phase = 'point_over';
      this.phaseTimer = 1.05;
      this.bannerTitle = reason;
      this.bannerSubtitle = 'CHE DO TAP LUYEN';
      this.audio.playPointTone(winner === 'player');
      return;
    }

    if (winner === 'player') {
      this.playerScore++;
      this.server = 'player';
      this.bannerTitle = 'BAN GHI DIEM';
    } else {
      this.aiScore++;
      this.server = 'ai';
      this.bannerTitle = 'AI GHI DIEM';
    }
    this.bannerSubtitle = reason;
    this.audio.playPointTone(winner === 'player');

    const playerWon =
      (this.playerScore >= MATCH_RULES.POINTS_TO_WIN &&
        this.playerScore - this.aiScore >= MATCH_RULES.WIN_BY) ||
      this.playerScore >= MATCH_RULES.MAX_POINTS;

    const aiWon =
      (this.aiScore >= MATCH_RULES.POINTS_TO_WIN &&
        this.aiScore - this.playerScore >= MATCH_RULES.WIN_BY) ||
      this.aiScore >= MATCH_RULES.MAX_POINTS;

    if (playerWon || aiWon) {
      this.phase = 'match_over';
      this.bannerTitle = playerWon ? 'CHIEN THANG' : 'THUA CUOC';
      this.bannerSubtitle = `${this.playerScore} - ${this.aiScore}`;
    } else {
      this.phase = 'point_over';
      this.phaseTimer = MATCH_RULES.POINT_RESET_DELAY;
    }
  }

  private moveAthlete(
    athlete: AthleteRuntime,
    inputX: number,
    inputZ: number,
    dt: number,
    isPlayer: boolean
  ): void {
    const mag = Math.hypot(inputX, inputZ);
    const normX = mag > 1 ? inputX / mag : inputX;
    const normZ = mag > 1 ? inputZ / mag : inputZ;
    const clampedMag = Math.min(1, mag);

    const staminaMult =
      athlete.stamina < STAMINA.LOW_THRESHOLD ? PLAYER_PARAMS.LOW_STAMINA_SPEED_MULT : 1.0;
    const maxSpeed = PLAYER_PARAMS.BASE_MAX_SPEED * staminaMult;

    const targetVx = normX * maxSpeed;
    const targetVz = normZ * maxSpeed;

    const prevSpeed = Math.hypot(athlete.vx, athlete.vz);
    const dotTurn = prevSpeed > 2.2 && clampedMag > 0.65
      ? (athlete.vx * targetVx + athlete.vz * targetVz) / (prevSpeed * maxSpeed)
      : 1;

    if (dotTurn < -0.25) {
      this.audio.playShoeSqueak(Math.min(1, prevSpeed / maxSpeed));
    }

    const rate = clampedMag > 0.05 ? PLAYER_PARAMS.ACCEL : PLAYER_PARAMS.DECEL;
    athlete.vx += (targetVx - athlete.vx) * Math.min(1, rate * dt);
    athlete.vz += (targetVz - athlete.vz) * Math.min(1, rate * dt);

    athlete.x += athlete.vx * dt;
    athlete.z += athlete.vz * dt;

    const maxX = COURT.DOUBLES_HALF_WIDTH + 0.55;
    athlete.x = Math.max(-maxX, Math.min(maxX, athlete.x));

    if (isPlayer) {
      athlete.z = Math.max(0.45, Math.min(COURT.HALF_LENGTH + 0.95, athlete.z));
    } else {
      athlete.z = Math.max(-COURT.HALF_LENGTH - 0.95, Math.min(-0.45, athlete.z));
    }

    const speed = Math.hypot(athlete.vx, athlete.vz);
    if (speed > maxSpeed * 0.72) {
      athlete.stamina = Math.max(0, athlete.stamina - STAMINA.SPRINT_DRAIN_PER_SEC * dt);
    } else if (speed < 0.4) {
      athlete.stamina = Math.min(STAMINA.MAX, athlete.stamina + STAMINA.REGEN_IDLE_PER_SEC * dt);
    } else {
      athlete.stamina = Math.min(STAMINA.MAX, athlete.stamina + STAMINA.REGEN_WALK_PER_SEC * dt);
    }
  }

  private updateAthleteVisual(athlete: AthleteRuntime, dt: number): void {
    athlete.animTime += dt;

    if (athlete.jumpTimer > 0) {
      athlete.jumpTimer = Math.max(0, athlete.jumpTimer - dt);
      const p = 1 - athlete.jumpTimer / 0.52;
      athlete.jumpHeight = Math.sin(p * Math.PI) * PLAYER_PARAMS.JUMP_SMASH_APEX_BOOST;
    } else {
      athlete.jumpHeight = 0;
    }

    if (athlete.swingLockTimer > 0) {
      athlete.swingLockTimer -= dt;
      if (athlete.swingLockTimer <= 0) {
        athlete.contactTarget = null;
        athlete.animState = 'idle';
      }
    } else if (athlete.animState !== 'charge') {
      const speed = Math.hypot(athlete.vx, athlete.vz);
      if (athlete.animState === 'split_step' && athlete.animTime < 0.18) {
        // Keep split-step active until hop finishes
      } else {
        athlete.animState = speed > 0.35 ? 'move' : 'idle';
      }
    }

    const snap = athlete.side === 'player' ? this.input.getSnapshot() : null;
    athlete.adapter.updateVisual(dt, {
      x: athlete.x,
      z: athlete.z,
      vx: athlete.vx,
      vz: athlete.vz,
      facingZ: athlete.side === 'player' ? -1 : 1,
      stamina: athlete.stamina,
      animState: athlete.animState,
      animTime: athlete.animTime,
      chargeRatio: snap?.charge?.powerRatio ?? 0,
      forehand: athlete.forehand,
      contactTarget: athlete.contactTarget,
      jumpHeight: athlete.jumpHeight,
    });
  }

  private updateCamera(dt: number): void {
    const trackX = THREE.MathUtils.clamp(this.shuttle.x * 0.16, -0.58, 0.58);
    const trackZ = THREE.MathUtils.clamp(this.shuttle.z * 0.05, -0.35, 0.35);

    this.cameraZoomBoost = THREE.MathUtils.lerp(this.cameraZoomBoost, 0, Math.min(1, dt * 5.2));

    let shakeX = 0;
    let shakeY = 0;
    if (this.cameraShakeTime > 0) {
      this.cameraShakeTime = Math.max(0, this.cameraShakeTime - dt);
      const amp = this.cameraShakeIntensity * (this.cameraShakeTime / 0.22);
      shakeX = (Math.random() * 2 - 1) * amp;
      shakeY = (Math.random() * 2 - 1) * amp;
    }

    const desiredX = this.baseCamPos.x + trackX + shakeX;
    const desiredY = this.baseCamPos.y - this.cameraZoomBoost * 0.55 + shakeY;
    const desiredZ = this.baseCamPos.z + trackZ - this.cameraZoomBoost * 0.95;

    const smooth = Math.min(1, dt * 7.5);
    this.camera.position.x = THREE.MathUtils.lerp(this.camera.position.x, desiredX, smooth);
    this.camera.position.y = THREE.MathUtils.lerp(this.camera.position.y, desiredY, smooth);
    this.camera.position.z = THREE.MathUtils.lerp(this.camera.position.z, desiredZ, smooth);

    this.camera.lookAt(
      this.baseLookAt.x + trackX * 0.4,
      this.baseLookAt.y,
      this.baseLookAt.z
    );
  }

  private showFeedback(text: string, tone: HudState['feedbackTone']): void {
    this.feedbackText = text;
    this.feedbackTone = tone;
    this.feedbackTimer = 0.85;
  }

  private emitHud(): void {
    this.onHudUpdate({
      playerScore: this.playerScore,
      aiScore: this.aiScore,
      playerStamina: Math.round(this.player.stamina),
      aiStamina: Math.round(this.opponent.stamina),
      server: this.server,
      mode: this.mode,
      difficulty: this.ai.getDifficulty(),
      phase: this.phase,
      smashLocked: this.player.stamina < STAMINA.JUMP_SMASH_LOCK,
      speedKmh: this.speedKmh,
      speedVisible: this.speedTimer > 0 && this.speedKmh > 0,
      feedbackText: this.feedbackText,
      feedbackTone: this.feedbackTone,
      bannerTitle: this.bannerTitle,
      bannerSubtitle: this.bannerSubtitle,
      netWarningVisible: this.netWarningVisible && this.lastSolvePreview !== null && this.lastPreviewShotType === 'smash',
      paused: this.paused,
      muted: this.audio.isMuted(),
    });
  }

  public dispose(): void {
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.boundResize);
    document.removeEventListener('visibilitychange', this.boundVisibility);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.boundContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.boundContextRestored);
    this.court.dispose();
    this.effects.dispose();
    this.player.adapter.dispose();
    this.opponent.adapter.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
