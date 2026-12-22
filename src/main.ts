import './styles/main.css';
import './styles/hud.css';
import './styles/controls.css';

import { AIDifficulty, GameMode, STAMINA } from './game/constants';
import { BadmintonEngine, HudState } from './game/engine';
import { InputController } from './game/input';

function mustGetEl<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) {
    throw new Error(`Missing required element: #${id}`);
  }
  return el as T;
}

const viewportCanvas = mustGetEl<HTMLDivElement>('viewport-canvas');
const joystickZone = mustGetEl<HTMLDivElement>('joystick-zone');
const joystickBase = mustGetEl<HTMLDivElement>('joystick-base');
const joystickKnob = mustGetEl<HTMLDivElement>('joystick-knob');

const btnClear = mustGetEl<HTMLButtonElement>('btn-clear');
const btnDrop = mustGetEl<HTMLButtonElement>('btn-drop');
const btnSmash = mustGetEl<HTMLButtonElement>('btn-smash');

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

const menuOverlay = mustGetEl<HTMLDivElement>('menu-overlay');
const menuTitle = mustGetEl<HTMLHeadingElement>('menu-title');
const menuSubtitle = mustGetEl<HTMLParagraphElement>('menu-subtitle');
const btnStartMatch = mustGetEl<HTMLButtonElement>('btn-start-match');
const btnStartPractice = mustGetEl<HTMLButtonElement>('btn-start-practice');
const btnResume = mustGetEl<HTMLButtonElement>('btn-resume');
const diffButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-diff]'));

let selectedDiff: AIDifficulty = 'medium';
let engine: BadmintonEngine;

const input = new InputController({
  joystickZone,
  joystickBase,
  joystickKnob,
  buttons: {
    clear: btnClear,
    drop: btnDrop,
    smash: btnSmash,
  },
  onFirstInteraction: () => {
    engine.unlockAudio();
  },
});

function updateStaminaBar(fillEl: HTMLDivElement, valEl: HTMLSpanElement, stamina: number): void {
  const clamped = Math.max(0, Math.min(STAMINA.MAX, stamina));
  fillEl.style.width = `${clamped}%`;
  valEl.textContent = `${clamped}`;
  fillEl.classList.toggle('is-low', clamped < STAMINA.LOW_THRESHOLD && clamped >= STAMINA.JUMP_SMASH_LOCK);
  fillEl.classList.toggle('is-critical', clamped < STAMINA.JUMP_SMASH_LOCK);
}

function renderHud(state: HudState): void {
  playerScoreEl.textContent = `${state.playerScore}`;
  aiScoreEl.textContent = `${state.aiScore}`;

  updateStaminaBar(playerStaminaFill, playerStaminaVal, state.playerStamina);
  updateStaminaBar(aiStaminaFill, aiStaminaVal, state.aiStamina);

  serveIndicatorEl.textContent =
    state.mode === 'practice'
      ? 'TAP LUYEN'
      : state.server === 'player'
        ? 'GIAO: BAN'
        : 'GIAO: AI';

  btnMute.textContent = state.muted ? 'AM: TAT' : 'AM: BAT';
  btnPause.textContent = state.paused ? 'TIEP' : 'DUNG';
  btnSmash.classList.toggle('is-locked', state.smashLocked);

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

  const showBanner = state.bannerTitle.length > 0 && state.phase !== 'menu' && !state.paused;
  rallyBannerEl.classList.toggle('is-visible', showBanner);
  rallyTitleEl.textContent = state.bannerTitle;
  rallySubEl.textContent = state.bannerSubtitle;

  const showOverlay = state.phase === 'menu' || state.paused || state.phase === 'match_over';
  menuOverlay.classList.toggle('is-visible', showOverlay);
  btnResume.classList.toggle('is-hidden', !state.paused);

  if (state.phase === 'match_over') {
    menuTitle.textContent = state.bannerTitle;
    menuSubtitle.textContent = `TY SO CHUNG CUOC ${state.playerScore} - ${state.aiScore}`;
  } else if (state.paused) {
    menuTitle.textContent = 'TAM DUNG';
    menuSubtitle.textContent = 'CHON TIEP TUC HOAC BAT DAU TRAN MOI';
  } else {
    menuTitle.textContent = 'PRO BADMINTON 3D';
    menuSubtitle.textContent = 'CHUAN BWF - CAM UNG DA DIEM';
  }
}

engine = new BadmintonEngine(viewportCanvas, input, renderHud);

function syncDifficultyButtons(): void {
  for (const btn of diffButtons) {
    btn.classList.toggle('is-selected', btn.dataset.diff === selectedDiff);
  }
}

for (const btn of diffButtons) {
  btn.addEventListener('click', () => {
    const diff = btn.dataset.diff as AIDifficulty | undefined;
    if (!diff) return;
    selectedDiff = diff;
    syncDifficultyButtons();
    engine.setDifficulty(diff);
  });
}

function launchMode(mode: GameMode): void {
  engine.startGame(mode, selectedDiff);
}

btnStartMatch.addEventListener('click', () => launchMode('match'));
btnStartPractice.addEventListener('click', () => launchMode('practice'));
btnResume.addEventListener('click', () => engine.togglePause());
btnPause.addEventListener('click', () => engine.togglePause());
btnMute.addEventListener('click', () => engine.toggleMute());

syncDifficultyButtons();
