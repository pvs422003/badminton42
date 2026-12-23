import './styles/main.css';
import './styles/hud.css';
import './styles/controls.css';
import './styles/lobby.css';
import './styles/shop.css';

import { getMatchTierById } from './data/matches';
import { getRacketById } from './data/rackets';
import {
  MatchResultSummary,
  MatchStartConfig,
  MatchTier,
  PracticeConfig,
  UserProfile,
} from './data/types';
import { computeEffectiveStats } from './data/upgrades';
import { STAMINA } from './game/constants';
import { BadmintonEngine, HudState } from './game/engine';
import { InputController } from './game/input';
import { LocalAuthService } from './services/authService';
import { MultiplayerService, PeerLoadoutInfo } from './services/multiplayerService';
import { LobbyController } from './ui/lobby';

function mustGetEl<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) {
    throw new Error(`Missing required element: #${id}`);
  }
  return el as T;
}

const viewportCanvas = mustGetEl<HTMLDivElement>('viewport-canvas');
const hudLayer = mustGetEl<HTMLDivElement>('hud-layer');
const controlsLayer = mustGetEl<HTMLDivElement>('controls-layer');
const lobbyLayer = mustGetEl<HTMLElement>('lobby-layer');
const authModal = mustGetEl<HTMLDivElement>('auth-modal');
const lobbyToast = mustGetEl<HTMLDivElement>('lobby-toast');

const joystickZone = mustGetEl<HTMLDivElement>('joystick-zone');
const joystickBase = mustGetEl<HTMLDivElement>('joystick-base');
const joystickKnob = mustGetEl<HTMLDivElement>('joystick-knob');

const btnJump = mustGetEl<HTMLButtonElement>('btn-jump');
const btnClear = mustGetEl<HTMLButtonElement>('btn-clear');
const btnDrop = mustGetEl<HTMLButtonElement>('btn-drop');
const btnSmash = mustGetEl<HTMLButtonElement>('btn-smash');

const hudAiNameEl = mustGetEl<HTMLSpanElement>('hud-ai-name');
const hudPlayerNameEl = mustGetEl<HTMLSpanElement>('hud-player-name');
const matchMetaPillEl = mustGetEl<HTMLSpanElement>('match-meta-pill');
const playerScoreEl = mustGetEl<HTMLSpanElement>('player-score');
const aiScoreEl = mustGetEl<HTMLSpanElement>('ai-score');
const playerStaminaFill = mustGetEl<HTMLDivElement>('player-stamina-fill');
const aiStaminaFill = mustGetEl<HTMLDivElement>('ai-stamina-fill');
const playerStaminaVal = mustGetEl<HTMLSpanElement>('player-stamina-val');
const aiStaminaVal = mustGetEl<HTMLSpanElement>('ai-stamina-val');
const serveIndicatorEl = mustGetEl<HTMLSpanElement>('serve-indicator');

const speedBadgeEl = mustGetEl<HTMLDivElement>('speed-badge');
const feedbackToastEl = mustGetEl<HTMLDivElement>('feedback-toast');
const netWarningEl = mustGetEl<HTMLDivElement>('net-warning-badge');
const rallyBannerEl = mustGetEl<HTMLDivElement>('rally-banner');
const rallyTitleEl = mustGetEl<HTMLDivElement>('rally-banner-title');
const rallySubEl = mustGetEl<HTMLDivElement>('rally-banner-sub');

const btnPause = mustGetEl<HTMLButtonElement>('btn-pause');
const btnMute = mustGetEl<HTMLButtonElement>('btn-mute');

const matchOverlay = mustGetEl<HTMLDivElement>('match-overlay');
const matchOverlayTitle = mustGetEl<HTMLHeadingElement>('match-overlay-title');
const matchOverlaySubtitle = mustGetEl<HTMLParagraphElement>('match-overlay-subtitle');
const matchRewardBox = mustGetEl<HTMLDivElement>('match-reward-box');
const btnResume = mustGetEl<HTMLButtonElement>('btn-resume');
const btnRematch = mustGetEl<HTMLButtonElement>('btn-rematch');
const btnBackLobby = mustGetEl<HTMLButtonElement>('btn-back-lobby');
const orientationOverlay = mustGetEl<HTMLDivElement>('orientation-overlay');
const btnLockLandscape = mustGetEl<HTMLButtonElement>('btn-lock-landscape');
const btnDismissOrient = mustGetEl<HTMLButtonElement>('btn-dismiss-orient');

const auth = new LocalAuthService();
const multiplayer = new MultiplayerService();
let lastSettledResult: MatchResultSummary | null = null;
let engine: BadmintonEngine;
let lobby: LobbyController;

const input = new InputController({
  joystickZone,
  joystickBase,
  joystickKnob,
  buttons: {
    clear: btnClear,
    drop: btnDrop,
    smash: btnSmash,
  },
  jumpButton: btnJump,
  onFirstInteraction: () => {
    engine.unlockAudio();
  },
});

function buildLocalPeerInfo(pointsToWin: number): PeerLoadoutInfo {
  const profile = auth.getCurrentProfile();
  const maxStamina = Math.round(computeEffectiveStats(profile).maxStamina);
  return {
    displayName: profile.displayName,
    racketId: profile.equippedRacketId,
    gear: { ...profile.equippedGear },
    pointsToWin,
    maxStamina,
    currentStamina: Math.round(profile.currentStamina),
  };
}

function syncEngineLoadout(profile: UserProfile): void {
  const racket = getRacketById(profile.equippedRacketId);
  const stats = computeEffectiveStats(profile);
  engine.applyPlayerLoadout(racket, profile.equippedGear, stats, profile.currentStamina);
  hudPlayerNameEl.textContent = profile.displayName.toUpperCase();
}

function updateStaminaBar(
  fillEl: HTMLDivElement,
  valEl: HTMLSpanElement,
  stamina: number,
  maxStamina: number
): void {
  const safeMax = Math.max(1, maxStamina);
  const clamped = Math.max(0, Math.min(safeMax, stamina));
  const pct = (clamped / safeMax) * 100;
  const lowThreshold = STAMINA.LOW_THRESHOLD * (safeMax / STAMINA.MAX);
  fillEl.style.width = `${pct.toFixed(1)}%`;
  valEl.textContent = `${clamped}/${safeMax}`;
  fillEl.classList.toggle('is-low', clamped < lowThreshold && clamped >= STAMINA.JUMP_SMASH_LOCK);
  fillEl.classList.toggle('is-critical', clamped < STAMINA.JUMP_SMASH_LOCK);
}

function renderHud(state: HudState): void {
  const inLobby = state.phase === 'lobby';
  hudLayer.classList.toggle('is-hidden', inLobby);
  controlsLayer.classList.toggle('is-hidden', inLobby);

  if (inLobby) {
    matchOverlay.classList.remove('is-visible');
    return;
  }

  hudAiNameEl.textContent = state.opponentName.toUpperCase();
  playerScoreEl.textContent = `${state.playerScore}`;
  aiScoreEl.textContent = `${state.aiScore}`;

  updateStaminaBar(playerStaminaFill, playerStaminaVal, state.playerStamina, state.playerMaxStamina);
  updateStaminaBar(aiStaminaFill, aiStaminaVal, state.aiStamina, state.aiMaxStamina);

  serveIndicatorEl.textContent =
    state.mode === 'practice'
      ? 'TAP LUYEN'
      : state.server === 'player'
        ? 'GIAO: BAN'
        : `GIAO: ${state.opponentName.toUpperCase()}`;

  matchMetaPillEl.textContent = state.isMultiplayer
    ? `PHONG ${state.roomCode} (${state.pointsToWin}D)`
    : state.mode === 'practice'
      ? 'MIEN PHI'
      : `${state.tierName} (${state.pointsToWin}D)`;

  btnMute.textContent = state.muted ? 'AM: TAT' : 'AM: BAT';
  btnPause.textContent = state.paused ? 'TIEP' : 'DUNG';
  btnSmash.classList.toggle('is-locked', state.smashLocked);
  btnJump.classList.toggle('is-locked', state.jumpLocked);
  btnJump.classList.toggle('is-airborne', state.isAirborne);

  speedBadgeEl.classList.toggle('is-visible', state.speedVisible);
  if (state.speedVisible) {
    speedBadgeEl.textContent = `${state.speedKmh} KM/H`;
  }

  feedbackToastEl.classList.toggle('is-visible', state.feedbackText.length > 0);
  feedbackToastEl.dataset.tone = state.feedbackTone;
  if (state.feedbackText.length > 0) {
    feedbackToastEl.textContent = state.feedbackText;
  }

  netWarningEl.classList.toggle('is-visible', state.netWarningVisible);

  const showBanner = state.bannerTitle.length > 0 && !state.paused && state.phase !== 'match_over';
  rallyBannerEl.classList.toggle('is-visible', showBanner);
  rallyTitleEl.textContent = state.bannerTitle;
  rallySubEl.textContent = state.bannerSubtitle;

  const showOverlay = state.paused || state.phase === 'match_over';
  matchOverlay.classList.toggle('is-visible', showOverlay);
  btnResume.classList.toggle('is-hidden', !state.paused);
  btnRematch.classList.toggle('is-hidden', state.phase !== 'match_over');

  if (state.phase === 'match_over') {
    const res = lastSettledResult;
    matchOverlayTitle.textContent = state.bannerTitle;
    matchOverlaySubtitle.textContent = `TY SO CHUNG CUOC ${state.playerScore} - ${state.aiScore}`;

    if (res && res.mode === 'match') {
      matchRewardBox.classList.remove('is-hidden', 'is-win', 'is-loss');
      matchRewardBox.classList.add(res.playerWon ? 'is-win' : 'is-loss');
      const curProfile = auth.getCurrentProfile();
      const maxTL = Math.round(computeEffectiveStats(curProfile).maxStamina);

      if (res.isMultiplayer) {
        matchRewardBox.innerHTML = `
          <span>SOLO BAN BE: <strong>${res.opponentName ?? 'BAN BE'}</strong></span>
          <span class="match-reward-delta">THE LUC CON LAI: ${curProfile.currentStamina}/${maxTL} TL</span>
          <span>SO DU HIEN TAI: <strong>${curProfile.coins.toLocaleString('en-US')} XU</strong></span>
        `;
        btnRematch.disabled = !multiplayer.isConnected();
        btnRematch.textContent =
          multiplayer.getState().role === 'host' ? 'DAU LAI VOI BAN BE' : 'YEU CAU DAU LAI';
      } else {
        const deltaText = res.playerWon
          ? `+${res.rewardCoins.toLocaleString('en-US')} XU (LAI +${res.netCoins.toLocaleString('en-US')} XU)`
          : `-${res.entryFee.toLocaleString('en-US')} XU TIEN CUOC`;
        matchRewardBox.innerHTML = `
          <span>HANG PHONG: <strong>${res.tierName ?? 'THI DAU'}</strong></span>
          <span class="match-reward-delta">${deltaText}</span>
          <span>THE LUC CON: <strong>${curProfile.currentStamina}/${maxTL} TL</strong> | SO DU: <strong>${curProfile.coins.toLocaleString('en-US')} XU</strong></span>
        `;
        btnRematch.disabled = curProfile.coins < res.entryFee;
        btnRematch.textContent =
          curProfile.coins < res.entryFee
            ? 'KHONG DU XU DAU LAI'
            : `DAU LAI (CUOC ${res.entryFee.toLocaleString('en-US')} XU)`;
      }
    } else {
      matchRewardBox.classList.add('is-hidden');
      btnRematch.disabled = false;
      btnRematch.textContent = 'DAU LAI';
    }
  } else if (state.paused) {
    matchOverlayTitle.textContent = 'TAM DUNG';
    matchOverlaySubtitle.textContent = state.isMultiplayer
      ? 'TRAN SOLO DANG DIEN RA TRUC TUYEN'
      : state.mode === 'match' && state.entryFee > 0
        ? 'ROI SANH GIUA TRAN SE KHONG HOAN TIEN CUOC VA VAN GIU HAO MON THE LUC'
        : 'CHON TIEP TUC HOAC VE SANH CHINH';
    matchRewardBox.classList.add('is-hidden');
  }
}

function handleMatchComplete(rawSummary: Omit<MatchResultSummary, 'netCoins'>): void {
  lastSettledResult = auth.settleMatchResult(rawSummary);
}

engine = new BadmintonEngine(viewportCanvas, input, renderHud, handleMatchComplete);
engine.setPvpPacketSender((pkt) => multiplayer.send(pkt));

function launchBetMatch(tier: MatchTier): void {
  const betRes = auth.placeMatchBet(tier.entryFee);
  if (!betRes.ok) {
    lobby.showToast(betRes.message, 'bad');
    return;
  }

  lastSettledResult = null;
  syncEngineLoadout(auth.getCurrentProfile());
  lobby.setVisible(false);

  const config: MatchStartConfig = {
    mode: 'match',
    difficulty: tier.difficulty,
    pointsToWin: tier.pointsToWin,
    aiSpeedBoost: tier.aiSpeedBoost,
    tierId: tier.id,
    tierName: tier.name,
    entryFee: tier.entryFee,
    rewardCoins: tier.rewardCoins,
    practiceAiReturn: true,
    practiceFastStamina: false,
    isMultiplayer: false,
  };
  engine.startMatch(config);
}

function launchPracticeMatch(cfg: PracticeConfig): void {
  lastSettledResult = null;
  syncEngineLoadout(auth.getCurrentProfile());
  lobby.setVisible(false);

  const config: MatchStartConfig = {
    mode: 'practice',
    difficulty: cfg.difficulty,
    pointsToWin: 99,
    aiSpeedBoost: 1.0,
    tierName: 'TAP LUYEN',
    entryFee: 0,
    rewardCoins: 0,
    practiceAiReturn: cfg.aiReturnEnabled,
    practiceFastStamina: cfg.fastStaminaRegen,
    isMultiplayer: false,
  };
  engine.startMatch(config);
}

function launchPvpMatch(pointsToWin: number): void {
  const room = multiplayer.getState();
  if (room.status !== 'connected' || !room.role) {
    lobby.showToast('Chua ket noi voi ban be trong phong.', 'warn');
    return;
  }

  lastSettledResult = null;
  syncEngineLoadout(auth.getCurrentProfile());

  if (room.peerInfo) {
    const oppRacket = getRacketById(room.peerInfo.racketId);
    engine.applyOpponentLoadout(oppRacket, room.peerInfo.gear);
  }

  lobby.setVisible(false);

  const config: MatchStartConfig = {
    mode: 'match',
    difficulty: 'medium',
    pointsToWin,
    aiSpeedBoost: 1.0,
    tierName: `SOLO ${room.roomCode}`,
    entryFee: 0,
    rewardCoins: 0,
    practiceAiReturn: true,
    practiceFastStamina: false,
    isMultiplayer: true,
    multiplayerRole: room.role,
    roomCode: room.roomCode,
    opponentName: room.peerInfo?.displayName ?? 'BAN BE',
  };
  engine.startMatch(config);
}

function returnToLobby(): void {
  const activeCfg = engine.getActiveMatchConfig();
  if (!lobby.isVisible() && activeCfg.mode === 'match' && !lastSettledResult) {
    // Preserve fatigue even when leaving mid-match
    auth.saveStamina(engine.getCurrentPersistentStamina());
  }
  lastSettledResult = null;
  syncEngineLoadout(auth.getCurrentProfile());
  engine.enterLobby('lobby');
  lobby.setVisible(true);
}

multiplayer.onStateChange((snap) => {
  lobby.syncRoomState(snap);
});

multiplayer.onPacket((pkt) => {
  if (pkt.type === 'start_match') {
    launchPvpMatch(pkt.pointsToWin);
    return;
  }
  if (pkt.type === 'rematch_request') {
    const room = multiplayer.getState();
    if (room.role === 'host' && room.status === 'connected') {
      multiplayer.send({ type: 'start_match', pointsToWin: room.pointsToWin, serverIsHost: true });
      launchPvpMatch(room.pointsToWin);
    }
    return;
  }
  if (pkt.type === 'leave') {
    if (!lobby.isVisible() && engine.getActiveMatchConfig().isMultiplayer) {
      returnToLobby();
      lobby.setTab('friends');
      lobby.showToast('Ban be da roi khoi phong dau.', 'warn');
    }
    return;
  }
  engine.handleRemotePvpPacket(pkt);
});

lobby = new LobbyController({
  rootEl: lobbyLayer,
  authModalEl: authModal,
  toastEl: lobbyToast,
  auth,
  multiplayer,
  isMuted: () => engine.isMuted(),
  onToggleMute: () => engine.toggleMute(),
  onStartBetMatch: (tier) => launchBetMatch(tier),
  onStartPractice: (cfg) => launchPracticeMatch(cfg),
  onCreateFriendRoom: (pointsToWin) => {
    multiplayer.createRoom(buildLocalPeerInfo(pointsToWin), pointsToWin);
  },
  onJoinFriendRoom: (code) => {
    multiplayer.joinRoom(code, buildLocalPeerInfo(11));
  },
  onStartFriendMatch: () => {
    const room = multiplayer.getState();
    if (room.role !== 'host' || room.status !== 'connected') {
      lobby.showToast('Cho ban be vao phong truoc khi bat dau.', 'warn');
      return;
    }
    multiplayer.send({ type: 'start_match', pointsToWin: room.pointsToWin, serverIsHost: true });
    launchPvpMatch(room.pointsToWin);
  },
  onLeaveFriendRoom: () => {
    multiplayer.disconnect(true);
    lobby.showToast('Da roi khoi phong solo.', 'warn');
  },
  onShowcaseFocusChange: (focus) => engine.setShowcaseFocus(focus),
  onShowcaseRotate: (deltaRad) => engine.rotateShowcase(deltaRad),
  onPreviewLoadout: (racket, gear) => engine.previewPlayerEquipment(racket, gear),
  onSyncRealLoadout: (profile) => syncEngineLoadout(profile),
});

auth.subscribe((profile) => {
  syncEngineLoadout(profile);
  lobby.syncProfile(profile);
});

syncEngineLoadout(auth.getCurrentProfile());

btnPause.addEventListener('click', () => engine.togglePause());
btnMute.addEventListener('click', () => {
  engine.toggleMute();
  lobby.syncMuteLabel();
});
btnResume.addEventListener('click', () => engine.togglePause());
btnBackLobby.addEventListener('click', () => returnToLobby());

btnDismissOrient.addEventListener('click', () => {
  orientationOverlay.classList.add('is-dismissed');
});

btnLockLandscape.addEventListener('click', async () => {
  try {
    if (!document.fullscreenElement) {
      await document.documentElement.requestFullscreen();
    }
    const orient = screen.orientation as ScreenOrientation & {
      lock?: (mode: string) => Promise<void>;
    };
    if (orient && typeof orient.lock === 'function') {
      await orient.lock('landscape');
    }
  } catch {
    // Fallback if browser blocks programmatic orientation lock
  }
  orientationOverlay.classList.add('is-dismissed');
});

btnRematch.addEventListener('click', () => {
  const prev = engine.getActiveMatchConfig();
  if (prev.isMultiplayer) {
    const room = multiplayer.getState();
    if (room.status !== 'connected') {
      lobby.showToast('Khong con ket noi voi ban be.', 'warn');
      returnToLobby();
      return;
    }
    if (room.role === 'host') {
      multiplayer.send({ type: 'start_match', pointsToWin: room.pointsToWin, serverIsHost: true });
      launchPvpMatch(room.pointsToWin);
    } else {
      multiplayer.send({ type: 'rematch_request' });
      btnRematch.disabled = true;
      btnRematch.textContent = 'DA GUI YEU CAU...';
    }
    return;
  }

  if (prev.mode === 'match' && prev.tierId) {
    const tier = getMatchTierById(prev.tierId);
    if (tier) {
      launchBetMatch(tier);
      return;
    }
  }
  launchPracticeMatch({
    aiReturnEnabled: prev.practiceAiReturn,
    difficulty: prev.difficulty,
    fastStaminaRegen: prev.practiceFastStamina,
  });
});
