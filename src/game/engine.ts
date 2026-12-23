import * as THREE from 'three';
import { DEFAULT_EQUIPPED_GEAR } from '../data/gear';
import { RACKET_CATALOG } from '../data/rackets';
import {
  EffectivePlayerStats,
  EquippedGear,
  MatchResultSummary,
  MatchStartConfig,
  RacketSpec,
} from '../data/types';
import { DEFAULT_UPGRADES, computeEffectiveStats } from '../data/upgrades';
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
import { PvpPacket } from '../services/multiplayerService';
import {
  ShuttleState,
  createShuttleState,
  getServiceBoxBounds,
  isInSinglesCourt,
  isValidServiceLanding,
  predictLanding,
  stepShuttle,
} from './physics';

export type MatchPhase = 'lobby' | 'serve_ready' | 'rally' | 'point_over' | 'match_over';
export type ShowcaseFocus = 'lobby' | 'racket' | 'gear';

export interface HudState {
  playerScore: number;
  aiScore: number;
  pointsToWin: number;
  playerStamina: number;
  playerMaxStamina: number;
  playerFatigueCap: number;
  aiStamina: number;
  aiMaxStamina: number;
  opponentName: string;
  isMultiplayer: boolean;
  roomCode: string;
  server: Side;
  mode: GameMode;
  difficulty: AIDifficulty;
  phase: MatchPhase;
  tierName: string;
  entryFee: number;
  rewardCoins: number;
  smashLocked: boolean;
  jumpLocked: boolean;
  isAirborne: boolean;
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
  maxStamina: number;
  animState: AthleteAnimState;
  animTime: number;
  swingLockTimer: number;
  jumpHeight: number;
  jumpVy: number;
  isAirborne: boolean;
  jumpLandCooldown: number;
  jumpLandAnimTimer: number;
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
  private readonly onMatchComplete?: (summary: Omit<MatchResultSummary, 'netCoins'>) => void;
  private onSendPvpPacket?: (pkt: PvpPacket) => void;

  private readonly player: AthleteRuntime;
  private readonly opponent: AthleteRuntime;
  private readonly shuttle: ShuttleState;

  private playerStats: EffectivePlayerStats;
  private playerStoredStamina: number = STAMINA.MAX;
  private matchFatigueCap: number = STAMINA.MAX;
  private matchStaminaFloor = 12;

  private remoteTargetX = 0;
  private remoteTargetZ: number = PLAYER_PARAMS.HOME_Z_AI;
  private remoteTargetVx = 0;
  private remoteTargetVz = 0;
  private remoteJumpHeight = 0;
  private remoteJumpVy = 0;
  private remoteAnimState: AthleteAnimState = 'idle';
  private remoteForehand = true;
  private remoteChargeRatio = 0;
  private pvpPoseAccum = 0;
  private activeMatchConfig: MatchStartConfig = {
    mode: 'match',
    difficulty: 'medium',
    pointsToWin: MATCH_RULES.POINTS_TO_WIN,
    aiSpeedBoost: 1.0,
    entryFee: 0,
    rewardCoins: 0,
    practiceAiReturn: true,
    practiceFastStamina: false,
  };

  private phase: MatchPhase = 'lobby';
  private showcaseFocus: ShowcaseFocus = 'lobby';
  private showcaseYaw = 0.25;
  private showcaseAutoSpin = true;
  private lobbyRenderAccum = 0;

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
  private baseCamPos = new THREE.Vector3(0, 8.45, 13.95);
  private baseLookAt = new THREE.Vector3(0, 0.75, 0.05);
  private shuttleLookTemp = new THREE.Vector3();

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
    onHudUpdate: (state: HudState) => void,
    onMatchComplete?: (summary: Omit<MatchResultSummary, 'netCoins'>) => void
  ) {
    this.container = container;
    this.input = input;
    this.onHudUpdate = onHudUpdate;
    this.onMatchComplete = onMatchComplete;

    this.playerStats = computeEffectiveStats({
      upgrades: DEFAULT_UPGRADES,
      equippedRacketId: RACKET_CATALOG[0].id,
    });

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0c1522);
    this.scene.fog = new THREE.Fog(0x0c1522, 18, 36);

    this.camera = new THREE.PerspectiveCamera(44, 9 / 16, 0.2, 65);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;

    this.container.appendChild(this.renderer.domElement);

    this.court = new CourtArena(this.renderer);
    this.scene.add(this.court.group);

    this.effects = new EffectsManager();
    this.scene.add(this.effects.group);

    this.audio = new SoundEngine();
    this.ai = new BadmintonAI();

    this.player = this.createAthlete('player', 0, 2.2);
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

    this.applyPlayerLoadout(RACKET_CATALOG[0], DEFAULT_EQUIPPED_GEAR, this.playerStats);
    this.handleResize();
    this.enterLobby('lobby');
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
      maxStamina: STAMINA.MAX,
      animState: 'idle',
      animTime: 0,
      swingLockTimer: 0,
      jumpHeight: 0,
      jumpVy: 0,
      isAirborne: false,
      jumpLandCooldown: 0,
      jumpLandAnimTimer: 0,
      forehand: true,
      contactTarget: null,
      adapter: new ProceduralBadmintonAthlete(side),
    };
  }

  public unlockAudio(): void {
    this.audio.unlock();
  }

  public isMuted(): boolean {
    return this.audio.isMuted();
  }

  public toggleMute(): boolean {
    this.audio.unlock();
    this.audio.setMuted(!this.audio.isMuted());
    this.emitHud();
    return this.audio.isMuted();
  }

  public applyPlayerLoadout(
    racket: RacketSpec,
    gear: EquippedGear,
    stats: EffectivePlayerStats,
    storedStamina?: number
  ): void {
    this.playerStats = { ...stats };
    this.player.maxStamina = stats.maxStamina;
    if (storedStamina !== undefined) {
      this.playerStoredStamina = Math.max(8, Math.min(stats.maxStamina, storedStamina));
    } else {
      this.playerStoredStamina = Math.min(this.playerStoredStamina, stats.maxStamina);
    }
    this.player.stamina = Math.min(this.player.stamina, stats.maxStamina);
    this.input.setChargeSpeedMultiplier(stats.chargeSpeedMult);
    this.player.adapter.applyEquipment(racket, gear);
  }

  public applyOpponentLoadout(racket: RacketSpec, gear: EquippedGear): void {
    this.opponent.adapter.applyEquipment(racket, gear);
  }

  public setPvpPacketSender(sender: ((pkt: PvpPacket) => void) | undefined): void {
    this.onSendPvpPacket = sender;
  }

  public getCurrentPersistentStamina(): number {
    return Math.round(Math.max(8, Math.min(this.player.maxStamina, this.matchFatigueCap)));
  }

  public handleRemotePvpPacket(pkt: PvpPacket): void {
    if (!this.activeMatchConfig.isMultiplayer) {
      return;
    }

    if (pkt.type === 'pose') {
      // Mirror opponent coordinates across net (x -> -x, z -> -z)
      this.remoteTargetX = -pkt.x;
      this.remoteTargetZ = -pkt.z;
      this.remoteTargetVx = -pkt.vx;
      this.remoteTargetVz = -pkt.vz;
      this.remoteJumpHeight = pkt.jumpHeight;
      this.remoteJumpVy = pkt.jumpVy;
      this.remoteAnimState = pkt.animState;
      this.remoteForehand = pkt.forehand;
      this.remoteChargeRatio = pkt.chargeRatio;
      this.opponent.stamina = pkt.stamina;
      this.opponent.maxStamina = Math.max(STAMINA.MAX, pkt.maxStamina);
      return;
    }

    if (pkt.type === 'shot') {
      const mirroredX = -pkt.x;
      const mirroredZ = -pkt.z;
      const mirroredVx = -pkt.vx;
      const mirroredVz = -pkt.vz;
      const speed = Math.hypot(mirroredVx, pkt.vy, mirroredVz);

      this.shuttle.x = mirroredX;
      this.shuttle.y = pkt.y;
      this.shuttle.z = mirroredZ;

      const syntheticSolved: ShotSolveResult = {
        vx: mirroredVx,
        vy: pkt.vy,
        vz: mirroredVz,
        speed,
        speedKmh: pkt.speedKmh,
        launchAngle: Math.atan2(pkt.vy, Math.hypot(mirroredVx, mirroredVz)),
        actualTargetX: 0,
        actualTargetZ: 0,
        landTime: 0.8,
        netBlocked: false,
        netHitX: 0,
        netHitY: 0,
        netClearance: 0.2,
        dispersionRadius: 0.15,
        path: [],
      };

      this.launchShuttle(this.opponent, syntheticSolved, pkt.shotType, pkt.isJumpSmash, pkt.timing, false);
      if (this.phase === 'serve_ready') {
        this.phase = 'rally';
        this.bannerTitle = '';
        this.bannerSubtitle = '';
      }
      return;
    }

    if (pkt.type === 'point_sync' && this.activeMatchConfig.multiplayerRole === 'guest') {
      this.playerScore = pkt.guestScore;
      this.aiScore = pkt.hostScore;
      this.server = pkt.serverIsHost ? 'ai' : 'player';
      this.shuttle.active = false;
      this.homeLandingActive = false;

      const regenBetween = STAMINA.REGEN_BETWEEN_POINTS * this.playerStats.staminaRegenMult;
      this.player.stamina = Math.min(this.matchFatigueCap, this.player.stamina + regenBetween);

      const playerWonPoint = !pkt.winnerIsHost;
      this.bannerTitle = playerWonPoint ? 'BAN GHI DIEM' : `${this.activeMatchConfig.opponentName ?? 'BAN BE'} GHI DIEM`;
      this.bannerSubtitle = pkt.reason;
      this.audio.playPointTone(playerWonPoint);

      if (pkt.matchOver) {
        const playerWon = this.playerScore > this.aiScore;
        this.phase = 'match_over';
        this.input.setEnabled(false);
        this.input.reset();
        this.bannerTitle = playerWon ? 'CHIEN THANG' : 'THUA CUOC';
        this.bannerSubtitle = `${this.playerScore} - ${this.aiScore}`;
        this.emitHud();
        this.onMatchComplete?.({
          mode: this.mode,
          playerWon,
          playerScore: this.playerScore,
          aiScore: this.aiScore,
          tierId: this.activeMatchConfig.tierId,
          tierName: this.activeMatchConfig.tierName,
          entryFee: this.activeMatchConfig.entryFee,
          rewardCoins: this.activeMatchConfig.rewardCoins,
          endingStamina: this.getCurrentPersistentStamina(),
          isMultiplayer: true,
          opponentName: this.activeMatchConfig.opponentName,
        });
      } else {
        this.phase = 'point_over';
        this.phaseTimer = MATCH_RULES.POINT_RESET_DELAY + 0.5;
      }
      this.emitHud();
      return;
    }

    if (pkt.type === 'serve_sync' && this.activeMatchConfig.multiplayerRole === 'guest') {
      this.playerScore = pkt.guestScore;
      this.aiScore = pkt.hostScore;
      this.server = pkt.serverIsHost ? 'ai' : 'player';
      this.setupServePositions();
      this.emitHud();
    }
  }

  public previewPlayerEquipment(racket: RacketSpec, gear: EquippedGear): void {
    this.player.adapter.applyEquipment(racket, gear);
  }

  public setShowcaseFocus(focus: ShowcaseFocus): void {
    this.showcaseFocus = focus;
    if (focus === 'racket') {
      this.showcaseAutoSpin = false;
      this.showcaseYaw = 0.55;
    } else if (focus === 'gear') {
      this.showcaseAutoSpin = false;
      this.showcaseYaw = 0.25;
    } else {
      this.showcaseAutoSpin = true;
    }
  }

  public rotateShowcase(deltaRad: number): void {
    this.showcaseAutoSpin = false;
    this.showcaseYaw += deltaRad;
  }

  public enterLobby(focus: ShowcaseFocus = 'lobby'): void {
    this.phase = 'lobby';
    this.paused = false;
    this.showcaseFocus = focus;
    this.showcaseAutoSpin = focus === 'lobby';
    this.input.setEnabled(false);
    this.input.reset();
    this.bannerTitle = '';
    this.bannerSubtitle = '';
    this.feedbackText = '';
    this.speedKmh = 0;
    this.netWarningVisible = false;
    this.homeLandingActive = false;
    this.effects.clearTrail();
    this.effects.updateHomeLandingMarker(false, 0, 0, 1);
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

    this.player.x = 0;
    this.player.z = 2.6;
    this.player.vx = 0;
    this.player.vz = 0;
    this.player.jumpHeight = 0;
    this.player.jumpVy = 0;
    this.player.isAirborne = false;
    this.player.animState = 'showcase';
    this.player.stamina = this.player.maxStamina;

    this.opponent.adapter.root.visible = false;
    this.shuttle.active = false;
    this.shuttle.y = -5;
    this.emitHud();
  }

  public startMatch(config: MatchStartConfig): void {
    this.audio.unlock();
    this.activeMatchConfig = { ...config };
    this.mode = config.mode;
    this.ai.setDifficulty(config.difficulty);
    this.playerScore = 0;
    this.aiScore = 0;
    this.server = config.isMultiplayer && config.multiplayerRole === 'guest' ? 'ai' : 'player';
    this.player.maxStamina = this.playerStats.maxStamina;

    if (config.mode === 'practice') {
      this.player.stamina = this.playerStats.maxStamina;
      this.matchFatigueCap = this.playerStats.maxStamina;
      this.matchStaminaFloor = 12;
    } else {
      const startTL = Math.max(8, Math.min(this.playerStats.maxStamina, this.playerStoredStamina));
      this.player.stamina = startTL;
      this.matchFatigueCap = startTL;
      // Guarantee a single match can NEVER drain stamina down to 0
      const maxSingleMatchLoss = Math.round(this.playerStats.maxStamina * 0.42);
      this.matchStaminaFloor =
        startTL > 14 ? Math.max(12, startTL - maxSingleMatchLoss) : Math.max(8, startTL - 4);
    }

    this.opponent.maxStamina = STAMINA.MAX;
    this.opponent.stamina = STAMINA.MAX;
    this.opponent.adapter.root.visible = true;
    this.remoteTargetX = 0;
    this.remoteTargetZ = PLAYER_PARAMS.HOME_Z_AI;
    this.remoteTargetVx = 0;
    this.remoteTargetVz = 0;
    this.remoteJumpHeight = 0;
    this.remoteAnimState = 'idle';
    this.pvpPoseAccum = 0;

    this.paused = false;
    this.bannerTitle = '';
    this.bannerSubtitle = '';
    this.input.reset();
    this.input.setEnabled(true);
    this.setupServePositions();
    this.emitHud();
  }

  public getActiveMatchConfig(): MatchStartConfig {
    return { ...this.activeMatchConfig };
  }

  public togglePause(): void {
    if (this.phase === 'lobby' || this.phase === 'match_over') {
      return;
    }
    this.paused = !this.paused;
    this.input.setEnabled(!this.paused);
    this.input.reset();
    this.emitHud();
  }

  private handleResize(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    const aspect = w / h;

    this.renderer.setSize(w, h, false);
    this.camera.aspect = aspect;

    if (aspect >= 1.85) {
      // Wide landscape smartphones (19.5:9 / 20:9 / 21:9)
      this.camera.fov = 47;
      this.baseCamPos.set(0, 8.65, 14.35);
      this.baseLookAt.set(0, 0.72, 0.12);
    } else if (aspect >= 1.35) {
      // Standard 16:9 / 16:10 landscape phones & desktop
      this.camera.fov = 45;
      this.baseCamPos.set(0, 8.4, 13.85);
      this.baseLookAt.set(0, 0.76, 0.0);
    } else if (aspect >= 0.95) {
      // Tablets & near-square viewports
      this.camera.fov = 45;
      this.baseCamPos.set(0, 8.2, 13.15);
      this.baseLookAt.set(0, 0.8, -0.35);
    } else if (aspect >= 0.6) {
      this.camera.fov = 49;
      this.baseCamPos.set(0, 8.3, 12.4);
      this.baseLookAt.set(0, 0.82, -0.65);
    } else {
      this.camera.fov = 52;
      this.baseCamPos.set(0, 8.7, 13.0);
      this.baseLookAt.set(0, 0.75, -0.65);
    }

    this.camera.updateProjectionMatrix();
  }

  private handleVisibilityChange(): void {
    if (document.hidden && this.phase !== 'lobby' && this.phase !== 'match_over') {
      this.paused = true;
      this.input.setEnabled(false);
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

    this.resetAthleteMotion(this.player);
    this.resetAthleteMotion(this.opponent);

    this.shuttle.vx = 0;
    this.shuttle.vy = 0;
    this.shuttle.vz = 0;
    this.shuttle.active = false;
    this.shuttle.lastHitter = this.server;
    this.shuttle.netTouched = false;
    this.shuttle.dirX = 0;
    this.shuttle.dirY = 0.2;
    this.shuttle.dirZ = this.server === 'player' ? -1 : 1;

    const oppLabel = this.activeMatchConfig.isMultiplayer
      ? (this.activeMatchConfig.opponentName ?? 'BAN BE')
      : 'AI';
    this.bannerTitle = this.server === 'player' ? 'LUOT BAN GIAO CAU' : `${oppLabel} CHUAN BI GIAO`;
    this.bannerSubtitle = this.server === 'player' ? 'GIU VA KEO NUT DANH DE GIAO' : '';
  }

  private resetAthleteMotion(athlete: AthleteRuntime): void {
    athlete.vx = 0;
    athlete.vz = 0;
    athlete.animState = 'idle';
    athlete.animTime = 0;
    athlete.swingLockTimer = 0;
    athlete.jumpHeight = 0;
    athlete.jumpVy = 0;
    athlete.isAirborne = false;
    athlete.jumpLandCooldown = 0;
    athlete.jumpLandAnimTimer = 0;
    athlete.contactTarget = null;
  }

  private loop(nowMs: number): void {
    this.rafId = requestAnimationFrame((t) => this.loop(t));
    if (this.contextLost) {
      return;
    }

    const rawDt = Math.min(PHYSICS.MAX_FRAME_DT, Math.max(0, (nowMs - this.lastTimeMs) * 0.001));
    this.lastTimeMs = nowMs;

    if (this.phase === 'lobby') {
      // Lightweight ~30fps showcase update in lobby to conserve mobile battery
      this.lobbyRenderAccum += rawDt;
      if (this.lobbyRenderAccum < 1 / 34) {
        return;
      }
      const stepDt = Math.min(0.05, this.lobbyRenderAccum);
      this.lobbyRenderAccum = 0;

      if (this.showcaseAutoSpin) {
        this.showcaseYaw += stepDt * 0.42;
      }
      this.player.animState = 'showcase';
      this.player.adapter.updateVisual(stepDt, {
        x: this.player.x,
        z: this.player.z,
        vx: 0,
        vz: 0,
        facingZ: 1,
        stamina: this.player.maxStamina,
        maxStamina: this.player.maxStamina,
        animState: 'showcase',
        animTime: this.elapsedSec,
        chargeRatio: 0,
        forehand: true,
        contactTarget: null,
        jumpHeight: 0,
        showcaseYaw: this.showcaseYaw,
      });
      this.updateShowcaseCamera(stepDt);
      this.renderer.render(this.scene, this.camera);
      return;
    }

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

  private updateShowcaseCamera(dt: number): void {
    const smooth = Math.min(1, dt * 6.5);
    const isLandscape = this.camera.aspect >= 1.05;

    let dist = 2.95;
    let baseTx = 0;
    let ty = 1.24;
    let baseLx = 0;
    let ly = 1.02;
    const lz = 2.6;

    if (this.showcaseFocus === 'racket') {
      dist = 2.15;
      baseTx = 0.24;
      ty = 1.46;
      baseLx = 0.08;
      ly = 1.26;
    } else if (this.showcaseFocus === 'gear') {
      dist = 2.75;
      baseTx = 0;
      ty = 1.18;
      baseLx = 0;
      ly = 0.98;
    }

    const halfVertical = dist * Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5));
    const halfHoriz = halfVertical * this.camera.aspect;
    // Shift camera & target right in landscape so the athlete sits centered in the Left 42% Showcase Stage
    const paneOffset = isLandscape ? halfHoriz * 0.52 : 0;

    const tx = baseTx + paneOffset;
    const tz = lz + dist;
    const lx = baseLx + paneOffset;

    this.camera.position.x = THREE.MathUtils.lerp(this.camera.position.x, tx, smooth);
    this.camera.position.y = THREE.MathUtils.lerp(this.camera.position.y, ty, smooth);
    this.camera.position.z = THREE.MathUtils.lerp(this.camera.position.z, tz, smooth);
    this.camera.lookAt(lx, ly, lz);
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

    if (this.phase === 'match_over') {
      this.updateJumpPhysics(this.player, dt);
      this.updateJumpPhysics(this.opponent, dt);
      this.updateAthleteVisual(this.player, dt);
      this.updateAthleteVisual(this.opponent, dt);
      return;
    }

    if (this.phase === 'point_over') {
      this.phaseTimer -= dt;
      this.updateJumpPhysics(this.player, dt);
      if (this.activeMatchConfig.isMultiplayer) {
        this.updateRemoteOpponent(dt);
      } else {
        this.updateJumpPhysics(this.opponent, dt);
      }
      this.updateAthleteVisual(this.player, dt);
      this.updateAthleteVisual(this.opponent, dt);
      if (this.phaseTimer <= 0) {
        if (!this.activeMatchConfig.isMultiplayer || this.activeMatchConfig.multiplayerRole === 'host') {
          this.setupServePositions();
          if (this.activeMatchConfig.isMultiplayer) {
            this.onSendPvpPacket?.({
              type: 'serve_sync',
              serverIsHost: this.server === 'player',
              hostScore: this.playerScore,
              guestScore: this.aiScore,
            });
          }
        }
      }
      return;
    }

    const snap = this.input.getSnapshot();
    const released = this.input.consumePendingRelease();
    const jumpPressed = this.input.consumePendingJump();

    if (released) {
      this.bufferedShot = {
        command: released,
        expiresAt: this.elapsedSec + this.playerStats.inputBufferSec,
      };
    }

    if (this.bufferedShot && this.elapsedSec > this.bufferedShot.expiresAt) {
      this.bufferedShot = null;
    }

    if (this.phase === 'serve_ready') {
      this.updateJumpPhysics(this.player, dt);
      if (this.activeMatchConfig.isMultiplayer) {
        this.updateRemoteOpponent(dt);
        this.maybeBroadcastPvpPose(dt, snap);
      } else {
        this.updateJumpPhysics(this.opponent, dt);
      }
      this.updateServeReady(dt, snap);
      this.input.setJumpButtonUI(true, false, 0);
      this.updateAthleteVisual(this.player, dt);
      this.updateAthleteVisual(this.opponent, dt);
      return;
    }

    if (jumpPressed) {
      this.tryPlayerJump();
    }

    // Gradual match-duration stamina wear during active rally (never drops below matchStaminaFloor)
    if (this.mode === 'match') {
      const durationDrain = 0.055 * this.playerStats.staminaCostMult * dt;
      this.matchFatigueCap = Math.max(this.matchStaminaFloor, this.matchFatigueCap - durationDrain);
      if (this.player.stamina > this.matchFatigueCap) {
        this.player.stamina = this.matchFatigueCap;
      }
    }

    this.updateJumpPhysics(this.player, dt);
    this.moveAthlete(this.player, snap.moveX, snap.moveZ, dt, true);
    this.updateAimPreview(snap);

    const jumpLocked = this.player.stamina < STAMINA.JUMP_SMASH_LOCK;
    const cdRatio = Math.min(1, this.player.jumpLandCooldown / PLAYER_PARAMS.JUMP_LAND_COOLDOWN);
    this.input.setJumpButtonUI(jumpLocked, this.player.isAirborne, cdRatio);

    if (this.activeMatchConfig.isMultiplayer) {
      this.updateRemoteOpponent(dt);
      this.maybeBroadcastPvpPose(dt, snap);
    } else {
      this.updateJumpPhysics(this.opponent, dt);
      const aiDecision = this.ai.update(
        dt,
        this.shuttle,
        this.shotSequenceId,
        this.opponent.x,
        this.opponent.z,
        this.opponent.stamina,
        this.player.x,
        this.player.z,
        this.mode === 'practice',
        this.mode === 'practice' ? this.activeMatchConfig.practiceAiReturn : true
      );
      this.moveAthlete(this.opponent, aiDecision.moveX, aiDecision.moveZ, dt, false);

      if (aiDecision.shouldHit && this.shuttle.active && this.shuttle.lastHitter === 'player') {
        this.executeAIShot(aiDecision);
      }
    }

    if (this.bufferedShot) {
      if (this.tryExecutePlayerRallyShot(this.bufferedShot.command)) {
        this.bufferedShot = null;
      }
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

  private tryPlayerJump(): void {
    if (this.player.isAirborne || this.player.jumpLandCooldown > 0) {
      return;
    }
    if (this.player.stamina < STAMINA.JUMP_SMASH_LOCK) {
      this.audio.playStaminaWarning();
      this.showFeedback('THIEU THE LUC', 'warn');
      return;
    }

    const cost = STAMINA.JUMP_COST * this.playerStats.staminaCostMult;
    this.player.stamina = Math.max(this.matchStaminaFloor, this.player.stamina - cost);
    if (this.mode === 'match') {
      this.matchFatigueCap = Math.max(
        this.matchStaminaFloor,
        this.matchFatigueCap - 0.55 * this.playerStats.staminaCostMult
      );
    }
    this.player.isAirborne = true;
    this.player.jumpHeight = 0.015;
    this.player.jumpVy = this.playerStats.jumpVelocity;
    this.player.animState = 'jump_rise';
    this.player.animTime = 0;
    this.audio.playJumpTakeoff();
  }

  private updateJumpPhysics(athlete: AthleteRuntime, dt: number): void {
    if (athlete.jumpLandCooldown > 0) {
      athlete.jumpLandCooldown = Math.max(0, athlete.jumpLandCooldown - dt);
    }
    if (athlete.jumpLandAnimTimer > 0) {
      athlete.jumpLandAnimTimer = Math.max(0, athlete.jumpLandAnimTimer - dt);
    }

    if (!athlete.isAirborne) {
      athlete.jumpHeight = 0;
      athlete.jumpVy = 0;
      return;
    }

    athlete.jumpVy -= PLAYER_PARAMS.JUMP_GRAVITY * dt;
    athlete.jumpHeight += athlete.jumpVy * dt;

    if (athlete.jumpHeight <= 0) {
      athlete.jumpHeight = 0;
      athlete.jumpVy = 0;
      athlete.isAirborne = false;
      athlete.jumpLandCooldown = PLAYER_PARAMS.JUMP_LAND_COOLDOWN;
      athlete.jumpLandAnimTimer = 0.2;
      if (athlete.swingLockTimer <= 0.04) {
        athlete.animState = 'jump_land';
        athlete.animTime = 0;
      }
      if (athlete.side === 'player') {
        this.audio.playShoeSqueak(0.35);
      }
    }
  }

  private updateServeReady(dt: number, snap: ReturnType<InputController['getSnapshot']>): void {
    if (this.server === 'player') {
      const box = getServiceBoxBounds('player', this.playerScore);
      const isEven = this.playerScore % 2 === 0;
      const minPx = isEven ? 0.25 : -COURT.SINGLES_HALF_WIDTH + 0.35;
      const maxPx = isEven ? COURT.SINGLES_HALF_WIDTH - 0.35 : -0.25;

      this.player.x = Math.max(minPx, Math.min(maxPx, this.player.x + snap.moveX * 2.2 * dt));
      this.player.z = Math.max(
        COURT.SHORT_SERVICE_LINE + 0.35,
        Math.min(COURT.HALF_LENGTH - 0.5, this.player.z + snap.moveZ * 2.2 * dt)
      );

      this.shuttle.x = this.player.x - 0.16;
      this.shuttle.y = 1.12;
      this.shuttle.z = this.player.z - 0.32;

      if (snap.charge) {
        const target = this.computeServeTarget(
          box,
          snap.charge.shotType,
          snap.charge.powerRatio,
          snap.charge.aimOffsetX,
          snap.charge.aimOffsetZ
        );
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
        solved.dispersionRadius = computeDispersionRadius(
          this.player.stamina,
          'serve',
          0.25,
          this.playerStats.dispersionMult,
          this.playerStats.maxStamina
        );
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
        const target = this.computeServeTarget(
          box,
          cmd.shotType,
          cmd.powerRatio,
          cmd.aimOffsetX,
          cmd.aimOffsetZ
        );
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
      if (this.activeMatchConfig.isMultiplayer) {
        // Wait for remote friend to serve
        this.shuttle.x = this.opponent.x + 0.16;
        this.shuttle.y = 1.12;
        this.shuttle.z = this.opponent.z + 0.32;
        return;
      }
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
    const normalizedStamina = (this.player.stamina / this.playerStats.maxStamina) * STAMINA.MAX;
    const reachFactor = computeStaminaReachFactor(normalizedStamina);
    const powerBonus = this.playerStats.powerRangeBonus;
    const maxWidth = Math.min(COURT.SINGLES_HALF_WIDTH - 0.14, (COURT.SINGLES_HALF_WIDTH - 0.18) * reachFactor + powerBonus * 0.12);
    const x = THREE.MathUtils.clamp(aimOffsetX * maxWidth, -maxWidth, maxWidth);

    let effectiveShot: ShotType = shotBtn;
    let smashLocked = false;
    const airborne = this.player.isAirborne && this.player.jumpHeight > 0.08;

    if (shotBtn === 'smash') {
      const canOverheadSmash =
        airborne ||
        this.shuttle.y >= PLAYER_PARAMS.JUMP_SMASH_MIN_SHUTTLE_Y;
      if (this.player.stamina < STAMINA.JUMP_SMASH_LOCK && !airborne) {
        smashLocked = true;
        effectiveShot = 'drive';
      } else if (!canOverheadSmash && this.shuttle.y < 1.62) {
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
      const airSteepBonus = airborne ? 0.35 : 0;
      const deepMax = Math.max(
        -COURT.HALF_LENGTH + 0.18,
        -2.1 - 3.65 * reachFactor - powerBonus * 0.85
      );
      const nearMin = Math.max(-2.2, -1.65 + airSteepBonus);
      const baseZ = THREE.MathUtils.lerp(-2.2 + airSteepBonus * 0.6, deepMax, powerRatio);
      z = THREE.MathUtils.clamp(baseZ + aimOffsetZ * 1.55, -COURT.HALF_LENGTH + 0.18, nearMin);
    } else if (effectiveShot === 'drive') {
      const deepMax = Math.max(
        -COURT.HALF_LENGTH + 0.2,
        -2.6 - 3.2 * reachFactor - powerBonus * 0.65
      );
      const baseZ = THREE.MathUtils.lerp(-2.8, deepMax, powerRatio);
      z = THREE.MathUtils.clamp(baseZ + aimOffsetZ * 1.4, -COURT.HALF_LENGTH + 0.2, -2.05);
    } else {
      const deepMax = Math.max(
        -COURT.HALF_LENGTH + 0.16,
        -2.75 - 3.65 * reachFactor - powerBonus * 0.85
      );
      const baseZ = THREE.MathUtils.lerp(-2.85, deepMax, powerRatio);
      z = THREE.MathUtils.clamp(baseZ + aimOffsetZ * 1.45, -COURT.HALF_LENGTH + 0.16, -2.3);
    }

    return { x, z, effectiveShot, smashLocked };
  }

  private computeAirborneContactY(effectiveShot: ShotType, shuttleY: number): number {
    if (this.player.isAirborne && this.player.jumpHeight > 0.08) {
      const elevatedReach = 2.02 + this.player.jumpHeight * 0.94;
      return Math.min(3.35, Math.max(shuttleY, elevatedReach));
    }
    if (effectiveShot === 'smash') {
      return Math.max(2.1, Math.min(2.65, shuttleY));
    }
    return shuttleY;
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

    let originY: number;
    if (this.player.isAirborne && this.player.jumpHeight > 0.08) {
      originY = this.computeAirborneContactY(effectiveShot, this.shuttle.y);
    } else if (effectiveShot === 'smash') {
      originY = Math.max(2.15, Math.min(2.65, this.shuttle.y));
    } else if (effectiveShot === 'drop') {
      originY = Math.max(1.45, Math.min(2.2, this.shuttle.y));
    } else {
      originY = Math.max(1.25, Math.min(2.15, this.shuttle.y));
    }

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
    const stretch = reachDist / this.playerStats.reachRadiusXZ;
    solved.dispersionRadius = computeDispersionRadius(
      this.player.stamina,
      effectiveShot,
      stretch,
      this.playerStats.dispersionMult,
      this.playerStats.maxStamina
    );

    this.lastSolvePreview = solved;
    this.lastPreviewShotType = effectiveShot;
    this.netWarningVisible = solved.netBlocked;

    this.player.forehand = originX >= this.player.x - 0.12;
    if (this.player.swingLockTimer <= 0 && !this.player.isAirborne) {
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

    const airborne = this.player.isAirborne && this.player.jumpHeight > 0.08;
    const reachXZ = this.playerStats.reachRadiusXZ + (airborne ? 0.1 : 0);
    const minY = airborne ? PLAYER_PARAMS.REACH_MIN_Y + this.player.jumpHeight * 0.35 : PLAYER_PARAMS.REACH_MIN_Y;
    const maxY = PLAYER_PARAMS.REACH_MAX_Y + this.player.jumpHeight * PLAYER_PARAMS.JUMP_AIR_REACH_BONUS_Y;

    const distXZ = Math.hypot(this.shuttle.x - this.player.x, this.shuttle.z - this.player.z);
    if (distXZ > reachXZ || this.shuttle.y < minY || this.shuttle.y > maxY) {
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

    const stretchRatio = distXZ / reachXZ;
    const sweetBonus = this.playerStats.perfectWindowBonus;
    const lowThreshold = STAMINA.LOW_THRESHOLD * (this.playerStats.maxStamina / STAMINA.MAX);

    let timingGrade: TimingGrade = 'perfect';
    if (!airborne && this.shuttle.y > 2.35 + sweetBonus * 1.4 && this.shuttle.vy > 1.8) {
      timingGrade = 'early';
    } else if (this.shuttle.y < 0.72 - sweetBonus || stretchRatio > 0.82 + sweetBonus * 0.7) {
      timingGrade = 'late';
    } else if (this.player.stamina < lowThreshold && stretchRatio > 0.6 + sweetBonus) {
      timingGrade = 'late';
    }

    const dispersion = computeDispersionRadius(
      this.player.stamina,
      effectiveShot,
      stretchRatio,
      this.playerStats.dispersionMult,
      this.playerStats.maxStamina
    );
    const dispersed = applyDispersionToTarget(x, z, dispersion, timingGrade);

    const isJumpSmash = effectiveShot === 'smash' && !smashLocked && airborne;
    const contactY = airborne
      ? this.computeAirborneContactY(effectiveShot, this.shuttle.y)
      : this.shuttle.y;

    // Sync shuttle origin height with exact ballistics solve origin
    this.shuttle.y = contactY;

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

    if (this.shuttle.z < 2.2 && stretchRatio > 0.65 && !airborne) {
      this.player.animState = 'lunge';
      this.player.stamina = Math.max(
        this.matchStaminaFloor,
        this.player.stamina - STAMINA.LUNGE_COST * this.playerStats.staminaCostMult
      );
    }

    this.spendShotStamina(this.player, effectiveShot, cmd.powerRatio, isJumpSmash, true);
    this.launchShuttle(this.player, solved, effectiveShot, isJumpSmash, timingGrade);

    const label = isJumpSmash
      ? timingGrade === 'perfect'
        ? 'JUMP SMASH CHUAN'
        : 'JUMP SMASH'
      : timingGrade === 'perfect'
        ? 'CHUAN'
        : timingGrade === 'early'
          ? 'SOM'
          : 'TRE';
    this.showFeedback(label, timingGrade === 'perfect' || isJumpSmash ? 'good' : 'warn');

    if (isJumpSmash || (effectiveShot === 'smash' && timingGrade === 'perfect')) {
      this.hitStopTimer = isJumpSmash ? (timingGrade === 'perfect' ? 0.045 : 0.032) : 0.022;
      this.cameraShakeTime = isJumpSmash ? 0.24 : 0.14;
      this.cameraShakeIntensity = isJumpSmash ? (timingGrade === 'perfect' ? 0.17 : 0.12) : 0.08;
      this.cameraZoomBoost = isJumpSmash ? 0.78 : 0.4;
      if (
        isJumpSmash &&
        timingGrade === 'perfect' &&
        typeof navigator !== 'undefined' &&
        typeof navigator.vibrate === 'function'
      ) {
        try {
          navigator.vibrate(28);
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

    const contactY = isJumpSmash ? Math.max(this.shuttle.y, 2.32) : this.shuttle.y;
    this.shuttle.y = contactY;

    const solved = solveShotVelocity({
      originX: this.shuttle.x,
      originY: contactY,
      originZ: this.shuttle.z,
      targetX: decision.targetX,
      targetZ: decision.targetZ,
      shotType: decision.shotType,
      hitter: 'ai',
      powerRatio: decision.powerRatio,
      stamina: this.opponent.stamina,
    });

    if (isJumpSmash && !this.opponent.isAirborne) {
      this.opponent.isAirborne = true;
      this.opponent.jumpHeight = 0.28;
      this.opponent.jumpVy = 2.8;
    }

    this.spendShotStamina(this.opponent, decision.shotType, decision.powerRatio, isJumpSmash, false);
    this.launchShuttle(this.opponent, solved, decision.shotType, isJumpSmash, 'perfect');
  }

  private spendShotStamina(
    athlete: AthleteRuntime,
    shotType: ShotType,
    powerRatio: number,
    isJumpSmash: boolean,
    isPlayer: boolean
  ): void {
    let cost = 0;
    if (shotType === 'smash') {
      cost = STAMINA.SMASH_BASE_COST + powerRatio * STAMINA.SMASH_POWER_COST + (isJumpSmash ? 3.5 : 0);
    } else if (shotType === 'clear') {
      cost = STAMINA.CLEAR_BASE_COST + powerRatio * STAMINA.CLEAR_POWER_COST;
    } else if (shotType === 'drive') {
      cost = STAMINA.DRIVE_COST;
    } else if (shotType === 'drop') {
      cost = STAMINA.DROP_COST;
    }
    if (isPlayer) {
      cost *= this.playerStats.staminaCostMult;
      const floor = this.mode === 'match' ? this.matchStaminaFloor : 0;
      athlete.stamina = Math.max(floor, athlete.stamina - cost);
      if (this.mode === 'match') {
        const fatigueWear =
          shotType === 'smash'
            ? (isJumpSmash ? 2.1 : 1.5) * this.playerStats.staminaCostMult
            : shotType === 'clear' || shotType === 'drive'
              ? 0.45 * this.playerStats.staminaCostMult
              : 0.2 * this.playerStats.staminaCostMult;
        this.matchFatigueCap = Math.max(this.matchStaminaFloor, this.matchFatigueCap - fatigueWear);
        if (athlete.stamina > this.matchFatigueCap) {
          athlete.stamina = this.matchFatigueCap;
        }
      }
    } else {
      athlete.stamina = Math.max(0, athlete.stamina - cost);
    }
  }

  private launchShuttle(
    hitter: AthleteRuntime,
    solved: ShotSolveResult,
    shotType: ShotType,
    isJumpSmash: boolean,
    timing: TimingGrade,
    broadcastPvp = true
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
    hitter.swingLockTimer = isJumpSmash ? 0.44 : 0.3;

    const receiver = hitter.side === 'player' ? this.opponent : this.player;
    if (receiver.swingLockTimer <= 0 && !receiver.isAirborne) {
      receiver.animState = 'split_step';
      receiver.animTime = 0;
    }

    this.effects.clearTrail();
    this.effects.setTrailStyle(shotType === 'smash');
    this.effects.spawnHitBurst(this.shuttle.x, this.shuttle.y, this.shuttle.z, shotType === 'smash');
    this.audio.playShot(shotType, solved.speedKmh, timing);

    if (shotType === 'smash' || solved.speedKmh >= 175) {
      this.speedKmh = solved.speedKmh;
      this.speedTimer = 1.45;
    }

    if (hitter.side === 'ai') {
      this.refreshHomeLandingPrediction();
    } else {
      this.homeLandingActive = false;
      if (broadcastPvp && this.activeMatchConfig.isMultiplayer) {
        this.onSendPvpPacket?.({
          type: 'shot',
          x: this.shuttle.x,
          y: this.shuttle.y,
          z: this.shuttle.z,
          vx: solved.vx,
          vy: solved.vy,
          vz: solved.vz,
          shotType,
          isJumpSmash,
          timing,
          speedKmh: solved.speedKmh,
        });
      }
    }
  }

  private updateRemoteOpponent(dt: number): void {
    const smooth = Math.min(1, dt * 16);
    this.opponent.x = THREE.MathUtils.lerp(this.opponent.x, this.remoteTargetX, smooth);
    this.opponent.z = THREE.MathUtils.lerp(this.opponent.z, this.remoteTargetZ, smooth);
    this.opponent.vx = this.remoteTargetVx;
    this.opponent.vz = this.remoteTargetVz;
    this.opponent.jumpHeight = THREE.MathUtils.lerp(this.opponent.jumpHeight, this.remoteJumpHeight, smooth);
    this.opponent.jumpVy = this.remoteJumpVy;
    this.opponent.isAirborne = this.opponent.jumpHeight > 0.04;
    if (this.opponent.swingLockTimer <= 0) {
      this.opponent.animState = this.remoteAnimState;
      this.opponent.forehand = this.remoteForehand;
    }
  }

  private maybeBroadcastPvpPose(dt: number, snap: ReturnType<InputController['getSnapshot']>): void {
    this.pvpPoseAccum += dt;
    if (this.pvpPoseAccum < 0.04) {
      return;
    }
    this.pvpPoseAccum = 0;
    this.onSendPvpPacket?.({
      type: 'pose',
      x: this.player.x,
      z: this.player.z,
      vx: this.player.vx,
      vz: this.player.vz,
      jumpHeight: this.player.jumpHeight,
      jumpVy: this.player.jumpVy,
      stamina: Math.round(this.player.stamina),
      maxStamina: Math.round(this.player.maxStamina),
      animState: this.player.animState,
      forehand: this.player.forehand,
      chargeRatio: snap.charge?.powerRatio ?? 0,
    });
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
      if (this.activeMatchConfig.isMultiplayer && this.activeMatchConfig.multiplayerRole === 'guest') {
        // Guest waits for authoritative Host point_sync packet
        return;
      }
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

    const regenBetween = STAMINA.REGEN_BETWEEN_POINTS * this.playerStats.staminaRegenMult;
    const playerCap = this.mode === 'match' ? this.matchFatigueCap : this.player.maxStamina;
    this.player.stamina = Math.min(playerCap, this.player.stamina + regenBetween);
    this.opponent.stamina = Math.min(this.opponent.maxStamina, this.opponent.stamina + STAMINA.REGEN_BETWEEN_POINTS);

    if (this.mode === 'practice') {
      if (this.activeMatchConfig.practiceFastStamina) {
        this.player.stamina = this.player.maxStamina;
      }
      this.server = 'player';
      this.phase = 'point_over';
      this.phaseTimer = 0.95;
      this.bannerTitle = reason;
      this.bannerSubtitle = 'CHE DO TAP LUYEN';
      this.audio.playPointTone(winner === 'player');
      return;
    }

    const oppLabel = this.activeMatchConfig.isMultiplayer
      ? (this.activeMatchConfig.opponentName ?? 'BAN BE')
      : 'AI';

    if (winner === 'player') {
      this.playerScore++;
      this.server = 'player';
      this.bannerTitle = 'BAN GHI DIEM';
    } else {
      this.aiScore++;
      this.server = 'ai';
      this.bannerTitle = `${oppLabel} GHI DIEM`;
    }
    this.bannerSubtitle = reason;
    this.audio.playPointTone(winner === 'player');

    const targetPoints = this.activeMatchConfig.pointsToWin || MATCH_RULES.POINTS_TO_WIN;
    const maxCap = Math.min(MATCH_RULES.MAX_POINTS, targetPoints + 9);

    const playerWon =
      (this.playerScore >= targetPoints && this.playerScore - this.aiScore >= MATCH_RULES.WIN_BY) ||
      this.playerScore >= maxCap;

    const aiWon =
      (this.aiScore >= targetPoints && this.aiScore - this.playerScore >= MATCH_RULES.WIN_BY) ||
      this.aiScore >= maxCap;

    const matchOver = playerWon || aiWon;

    if (this.activeMatchConfig.isMultiplayer && this.activeMatchConfig.multiplayerRole === 'host') {
      this.onSendPvpPacket?.({
        type: 'point_sync',
        hostScore: this.playerScore,
        guestScore: this.aiScore,
        serverIsHost: this.server === 'player',
        reason,
        winnerIsHost: winner === 'player',
        matchOver,
      });
    }

    if (matchOver) {
      this.phase = 'match_over';
      this.input.setEnabled(false);
      this.input.reset();
      this.bannerTitle = playerWon ? 'CHIEN THANG' : 'THUA CUOC';
      this.bannerSubtitle = `${this.playerScore} - ${this.aiScore}`;
      this.emitHud();
      this.onMatchComplete?.({
        mode: this.mode,
        playerWon,
        playerScore: this.playerScore,
        aiScore: this.aiScore,
        tierId: this.activeMatchConfig.tierId,
        tierName: this.activeMatchConfig.tierName,
        entryFee: this.activeMatchConfig.entryFee,
        rewardCoins: this.activeMatchConfig.rewardCoins,
        endingStamina: this.getCurrentPersistentStamina(),
        isMultiplayer: this.activeMatchConfig.isMultiplayer,
        opponentName: this.activeMatchConfig.opponentName,
      });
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

    const lowThreshold = STAMINA.LOW_THRESHOLD * (athlete.maxStamina / STAMINA.MAX);
    const staminaMult = athlete.stamina < lowThreshold ? PLAYER_PARAMS.LOW_STAMINA_SPEED_MULT : 1.0;

    const baseSpeed = isPlayer
      ? this.playerStats.moveSpeed
      : PLAYER_PARAMS.BASE_MAX_SPEED * this.activeMatchConfig.aiSpeedBoost;
    const airControlMult = athlete.isAirborne ? 0.65 : 1.0;
    const maxSpeed = baseSpeed * staminaMult * airControlMult;

    const targetVx = normX * maxSpeed;
    const targetVz = normZ * maxSpeed;

    const prevSpeed = Math.hypot(athlete.vx, athlete.vz);
    const dotTurn =
      !athlete.isAirborne && prevSpeed > 2.2 && clampedMag > 0.65
        ? (athlete.vx * targetVx + athlete.vz * targetVz) / (prevSpeed * Math.max(0.01, maxSpeed))
        : 1;

    if (dotTurn < -0.25) {
      this.audio.playShoeSqueak(Math.min(1, prevSpeed / Math.max(0.01, maxSpeed)));
    }

    const accelRate = isPlayer ? this.playerStats.moveAccel : PLAYER_PARAMS.ACCEL;
    const decelRate = isPlayer ? this.playerStats.moveDecel : PLAYER_PARAMS.DECEL;
    const rate = (clampedMag > 0.05 ? accelRate : decelRate) * (athlete.isAirborne ? 0.35 : 1.0);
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
    const regenMult = isPlayer
      ? this.playerStats.staminaRegenMult * (this.mode === 'practice' && this.activeMatchConfig.practiceFastStamina ? 3.2 : 1.0)
      : 1.0;
    const drainMult = isPlayer ? this.playerStats.staminaCostMult : 1.0;

    const regenCap = isPlayer && this.mode === 'match' ? this.matchFatigueCap : athlete.maxStamina;
    const staminaFloor = isPlayer && this.mode === 'match' ? this.matchStaminaFloor : 0;

    if (!athlete.isAirborne && speed > maxSpeed * 0.72) {
      const sprintDrain = STAMINA.SPRINT_DRAIN_PER_SEC * drainMult;
      if (isPlayer && this.mode === 'practice' && this.activeMatchConfig.practiceFastStamina) {
        athlete.stamina = Math.min(regenCap, athlete.stamina + STAMINA.REGEN_WALK_PER_SEC * regenMult * dt);
      } else {
        athlete.stamina = Math.max(staminaFloor, athlete.stamina - sprintDrain * dt);
      }
    } else if (speed < 0.4) {
      athlete.stamina = Math.min(regenCap, athlete.stamina + STAMINA.REGEN_IDLE_PER_SEC * regenMult * dt);
    } else {
      athlete.stamina = Math.min(regenCap, athlete.stamina + STAMINA.REGEN_WALK_PER_SEC * regenMult * dt);
    }
  }

  private updateAthleteVisual(athlete: AthleteRuntime, dt: number): void {
    athlete.animTime += dt;

    if (athlete.swingLockTimer > 0) {
      athlete.swingLockTimer -= dt;
      if (athlete.swingLockTimer <= 0) {
        athlete.contactTarget = null;
        athlete.animState = athlete.isAirborne ? 'jump_air' : 'idle';
      }
    } else if (athlete.isAirborne) {
      if (athlete.animState === 'jump_rise' && athlete.animTime < 0.12) {
        // Keep takeoff burst
      } else {
        athlete.animState = 'jump_air';
      }
    } else if (athlete.jumpLandAnimTimer > 0) {
      athlete.animState = 'jump_land';
    } else if (athlete.animState !== 'charge') {
      const speed = Math.hypot(athlete.vx, athlete.vz);
      if (athlete.animState === 'split_step' && athlete.animTime < 0.18) {
        // Keep split-step active until hop finishes
      } else {
        athlete.animState = speed > 0.35 ? 'move' : 'idle';
      }
    }

    const snap = athlete.side === 'player' ? this.input.getSnapshot() : null;
    const chargeRatio =
      athlete.side === 'player'
        ? (snap?.charge?.powerRatio ?? 0)
        : this.activeMatchConfig.isMultiplayer
          ? this.remoteChargeRatio
          : 0;
    this.shuttleLookTemp.set(this.shuttle.x, this.shuttle.y, this.shuttle.z);
    athlete.adapter.updateVisual(dt, {
      x: athlete.x,
      z: athlete.z,
      vx: athlete.vx,
      vz: athlete.vz,
      facingZ: athlete.side === 'player' ? -1 : 1,
      stamina: athlete.stamina,
      maxStamina: athlete.maxStamina,
      animState: athlete.animState,
      animTime: athlete.animTime,
      chargeRatio,
      forehand: athlete.forehand,
      contactTarget: athlete.contactTarget,
      lookTarget: this.phase === 'rally' || this.phase === 'serve_ready' ? this.shuttleLookTemp : null,
      jumpHeight: athlete.jumpHeight,
      jumpVy: athlete.jumpVy,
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
      const amp = this.cameraShakeIntensity * (this.cameraShakeTime / 0.24);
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

    this.camera.lookAt(this.baseLookAt.x + trackX * 0.4, this.baseLookAt.y, this.baseLookAt.z);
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
      pointsToWin: this.activeMatchConfig.pointsToWin,
      playerStamina: Math.round(this.player.stamina),
      playerMaxStamina: Math.round(this.player.maxStamina),
      playerFatigueCap: Math.round(this.matchFatigueCap),
      aiStamina: Math.round(this.opponent.stamina),
      aiMaxStamina: Math.round(this.opponent.maxStamina),
      opponentName: this.activeMatchConfig.isMultiplayer
        ? (this.activeMatchConfig.opponentName ?? 'BAN BE')
        : 'AI',
      isMultiplayer: Boolean(this.activeMatchConfig.isMultiplayer),
      roomCode: this.activeMatchConfig.roomCode ?? '',
      server: this.server,
      mode: this.mode,
      difficulty: this.ai.getDifficulty(),
      phase: this.phase,
      tierName: this.activeMatchConfig.tierName ?? (this.mode === 'practice' ? 'TAP LUYEN' : 'TRAN DAU'),
      entryFee: this.activeMatchConfig.entryFee,
      rewardCoins: this.activeMatchConfig.rewardCoins,
      smashLocked: this.player.stamina < STAMINA.JUMP_SMASH_LOCK && !this.player.isAirborne,
      jumpLocked: this.player.stamina < STAMINA.JUMP_SMASH_LOCK,
      isAirborne: this.player.isAirborne,
      speedKmh: this.speedKmh,
      speedVisible: this.speedTimer > 0 && this.speedKmh > 0,
      feedbackText: this.feedbackText,
      feedbackTone: this.feedbackTone,
      bannerTitle: this.bannerTitle,
      bannerSubtitle: this.bannerSubtitle,
      netWarningVisible:
        this.netWarningVisible && this.lastSolvePreview !== null && this.lastPreviewShotType === 'smash',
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
