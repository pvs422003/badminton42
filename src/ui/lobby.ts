import {
  DEFAULT_PRACTICE_CONFIG,
  MATCH_TIERS,
  RELIEF_COINS_AMOUNT,
  RELIEF_COINS_THRESHOLD,
} from '../data/matches';
import { getRacketById } from '../data/rackets';
import { EquippedGear, MatchTier, PracticeConfig, RacketSpec, UserProfile } from '../data/types';
import { AIDifficulty } from '../game/constants';
import { ShowcaseFocus } from '../game/engine';
import { AuthServicePort } from '../services/authService';
import { ProfileModalController } from './profile';
import { ShopViewsController } from './shop';

export type LobbyTab = 'match' | 'practice' | 'rackets' | 'upgrades' | 'gear';

export interface LobbyControllerOptions {
  rootEl: HTMLElement;
  authModalEl: HTMLElement;
  toastEl: HTMLElement;
  auth: AuthServicePort;
  isMuted: () => boolean;
  onToggleMute: () => boolean;
  onStartBetMatch: (tier: MatchTier) => void;
  onStartPractice: (config: PracticeConfig) => void;
  onShowcaseFocusChange: (focus: ShowcaseFocus) => void;
  onShowcaseRotate: (deltaRad: number) => void;
  onPreviewLoadout: (racket: RacketSpec, gear: EquippedGear) => void;
  onSyncRealLoadout: (profile: UserProfile) => void;
}

export class LobbyController {
  private readonly rootEl: HTMLElement;
  private readonly toastEl: HTMLElement;
  private readonly auth: AuthServicePort;
  private readonly options: LobbyControllerOptions;
  private readonly profileModal: ProfileModalController;
  private readonly shopViews: ShopViewsController;

  private activeTab: LobbyTab = 'match';
  private practiceConfig: PracticeConfig = { ...DEFAULT_PRACTICE_CONFIG };
  private previewLabel = '';
  private toastTimer: number | null = null;
  private visible = true;

  private dragPointerId: number | null = null;
  private lastDragX = 0;

  private readonly nameEl: HTMLElement;
  private readonly recordEl: HTMLElement;
  private readonly coinsEl: HTMLElement;
  private readonly muteBtn: HTMLButtonElement;
  private readonly fullscreenBtn: HTMLButtonElement;
  private readonly accountBtn: HTMLButtonElement;
  private readonly guestStripEl: HTMLElement;
  private readonly stageEl: HTMLElement;
  private readonly stageLabelEl: HTMLElement;
  private readonly contentEl: HTMLElement;
  private readonly navButtons: HTMLButtonElement[];

  constructor(options: LobbyControllerOptions) {
    this.options = options;
    this.rootEl = options.rootEl;
    this.toastEl = options.toastEl;
    this.auth = options.auth;

    this.profileModal = new ProfileModalController({
      modalEl: options.authModalEl,
      auth: options.auth,
      onToast: (msg, tone) => this.showToast(msg, tone),
    });

    this.shopViews = new ShopViewsController(options.auth, {
      onPreviewLoadout: (racket, gear, label) => {
        this.previewLabel = label;
        this.updateStageLabel();
        this.options.onPreviewLoadout(racket, gear);
      },
      onResetPreview: () => {
        this.previewLabel = '';
        this.updateStageLabel();
        this.options.onSyncRealLoadout(this.auth.getCurrentProfile());
      },
      onToast: (msg, tone) => this.showToast(msg, tone),
    });

    this.nameEl = this.mustQuery('#lobby-player-name');
    this.recordEl = this.mustQuery('#lobby-player-record');
    this.coinsEl = this.mustQuery('#lobby-coins-val');
    this.muteBtn = this.mustQuery('#lobby-btn-mute') as HTMLButtonElement;
    this.fullscreenBtn = this.mustQuery('#lobby-btn-fullscreen') as HTMLButtonElement;
    this.accountBtn = this.mustQuery('#lobby-btn-account') as HTMLButtonElement;
    this.guestStripEl = this.mustQuery('#lobby-guest-strip');
    this.stageEl = this.mustQuery('#lobby-stage');
    this.stageLabelEl = this.mustQuery('#lobby-stage-label');
    this.contentEl = this.mustQuery('#lobby-sheet-content');
    this.navButtons = Array.from(this.rootEl.querySelectorAll<HTMLButtonElement>('[data-lobby-tab]'));

    this.bindEvents();
    this.renderAll(this.auth.getCurrentProfile());
  }

  private mustQuery(selector: string): HTMLElement {
    const el = this.rootEl.querySelector<HTMLElement>(selector);
    if (!el) {
      throw new Error(`Missing lobby element: ${selector}`);
    }
    return el;
  }

  private bindEvents(): void {
    this.accountBtn.addEventListener('click', () => {
      this.profileModal.open('login');
    });

    this.rootEl.querySelector('#lobby-profile-trigger')?.addEventListener('click', () => {
      this.profileModal.open('login');
    });

    this.guestStripEl.addEventListener('click', () => {
      this.profileModal.open('register');
    });

    this.muteBtn.addEventListener('click', () => {
      const muted = this.options.onToggleMute();
      this.muteBtn.textContent = muted ? 'AM: TAT' : 'AM: BAT';
    });

    this.fullscreenBtn.addEventListener('click', () => {
      void this.toggleFullscreenLandscape();
    });

    for (const btn of this.navButtons) {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.lobbyTab as LobbyTab;
        if (!tab || tab === this.activeTab) return;
        this.setTab(tab);
      });
    }

    // 3D Turntable drag rotation in the transparent stage zone
    this.stageEl.addEventListener('pointerdown', (e) => {
      if (this.dragPointerId !== null) return;
      this.dragPointerId = e.pointerId;
      this.lastDragX = e.clientX;
      try {
        this.stageEl.setPointerCapture(e.pointerId);
      } catch {
        // Ignore synthetic capture failures
      }
    });

    this.stageEl.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.dragPointerId) return;
      const dx = e.clientX - this.lastDragX;
      this.lastDragX = e.clientX;
      this.options.onShowcaseRotate(dx * 0.012);
    });

    const endDrag = (e: PointerEvent): void => {
      if (e.pointerId === this.dragPointerId) {
        this.dragPointerId = null;
      }
    };
    this.stageEl.addEventListener('pointerup', endDrag);
    this.stageEl.addEventListener('pointercancel', endDrag);
    this.stageEl.addEventListener('lostpointercapture', endDrag);
  }

  private async toggleFullscreenLandscape(): Promise<void> {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
        const orient = screen.orientation as ScreenOrientation & {
          lock?: (mode: string) => Promise<void>;
        };
        if (orient && typeof orient.lock === 'function') {
          try {
            await orient.lock('landscape');
          } catch {
            // Orientation lock may not be supported on desktop/iOS Safari
          }
        }
        this.fullscreenBtn.textContent = 'THOAT MAN';
      } else {
        await document.exitFullscreen();
        this.fullscreenBtn.textContent = 'TOAN MAN';
      }
    } catch {
      this.showToast('Trinh duyet khong ho tro toan man hinh tu dong.', 'warn');
    }
  }

  public setTab(tab: LobbyTab): void {
    this.activeTab = tab;
    this.shopViews.resetPreviews();

    const focus: ShowcaseFocus =
      tab === 'rackets' ? 'racket' : tab === 'gear' ? 'gear' : 'lobby';
    this.options.onShowcaseFocusChange(focus);

    this.rootEl.dataset.tab = tab;
    this.renderAll(this.auth.getCurrentProfile());
  }

  public setVisible(visible: boolean): void {
    this.visible = visible;
    this.rootEl.classList.toggle('is-hidden', !visible);
    if (visible) {
      this.shopViews.resetPreviews();
      const focus: ShowcaseFocus =
        this.activeTab === 'rackets' ? 'racket' : this.activeTab === 'gear' ? 'gear' : 'lobby';
      this.options.onShowcaseFocusChange(focus);
      this.renderAll(this.auth.getCurrentProfile());
    }
  }

  public isVisible(): boolean {
    return this.visible;
  }

  public syncProfile(profile: UserProfile): void {
    this.profileModal.sync(profile);
    if (this.visible) {
      this.renderAll(profile);
    }
  }

  public syncMuteLabel(): void {
    this.muteBtn.textContent = this.options.isMuted() ? 'AM: TAT' : 'AM: BAT';
  }

  public showToast(message: string, tone: 'good' | 'warn' | 'bad' = 'good'): void {
    this.toastEl.textContent = message;
    this.toastEl.dataset.tone = tone;
    this.toastEl.classList.add('is-visible');
    if (this.toastTimer !== null) {
      window.clearTimeout(this.toastTimer);
    }
    this.toastTimer = window.setTimeout(() => {
      this.toastEl.classList.remove('is-visible');
      this.toastTimer = null;
    }, 2400);
  }

  private updateStageLabel(): void {
    const profile = this.auth.getCurrentProfile();
    if (this.previewLabel) {
      this.stageLabelEl.textContent = `XEM TRUOC: ${this.previewLabel.toUpperCase()} - KEO DE XOAY`;
    } else {
      const racket = getRacketById(profile.equippedRacketId);
      this.stageLabelEl.textContent = `${racket.name.toUpperCase()} - KEO DE XOAY 3D`;
    }
  }

  private renderAll(profile: UserProfile): void {
    this.nameEl.textContent = profile.isGuest
      ? `${profile.displayName.toUpperCase()} (KHACH)`
      : profile.displayName.toUpperCase();
    this.recordEl.textContent = `${profile.record.wins}T - ${profile.record.losses}B | CHUOI ${profile.record.winStreak}`;
    this.coinsEl.textContent = `${profile.coins.toLocaleString('en-US')} XU`;
    this.accountBtn.textContent = profile.isGuest ? 'DANG NHAP' : 'TAI KHOAN';
    this.syncMuteLabel();
    this.guestStripEl.classList.toggle('is-hidden', !profile.isGuest);
    this.updateStageLabel();

    for (const btn of this.navButtons) {
      btn.classList.toggle('is-active', btn.dataset.lobbyTab === this.activeTab);
    }

    if (this.activeTab === 'match') {
      this.renderMatchTab(profile);
    } else if (this.activeTab === 'practice') {
      this.renderPracticeTab();
    } else if (this.activeTab === 'rackets') {
      this.shopViews.renderRacketShop(this.contentEl, profile);
    } else if (this.activeTab === 'upgrades') {
      this.shopViews.renderUpgradesPanel(this.contentEl, profile);
    } else {
      this.shopViews.renderGearShop(this.contentEl, profile);
    }
  }

  private renderMatchTab(profile: UserProfile): void {
    const lowFunds = profile.coins < RELIEF_COINS_THRESHOLD;

    this.contentEl.innerHTML = `
      <div class="tab-panel">
        <div class="tab-panel-head">
          <h2 class="tab-title">THI DAU DAT CUOC</h2>
          <span class="tab-sub">Chon hang phong phu hop voi so du va trinh do</span>
        </div>

        ${
          lowFunds
            ? `
          <div class="relief-card">
            <div>
              <div class="relief-title">HET TIEN DAT CUOC?</div>
              <div class="relief-desc">Nhan tro cap tap luyen +${RELIEF_COINS_AMOUNT} XU de tiep tuc thi dau.</div>
            </div>
            <button type="button" class="lobby-btn lobby-btn--secondary" id="btn-claim-relief">
              NHAN +${RELIEF_COINS_AMOUNT} XU
            </button>
          </div>
        `
            : ''
        }

        <div class="tier-list">
          ${MATCH_TIERS.map((tier) => {
            const canAfford = profile.coins >= tier.entryFee;
            const diffLabel =
              tier.difficulty === 'easy' ? 'AI DE' : tier.difficulty === 'medium' ? 'AI VUA' : 'AI KHO';
            return `
              <div class="tier-card" style="--tier-accent:${tier.accentColor}">
                <div class="tier-card-left">
                  <div class="tier-name-row">
                    <span class="tier-name">${tier.name}</span>
                    <span class="tier-mult">${tier.multiplierLabel}</span>
                  </div>
                  <div class="tier-sub">${tier.subtitle}</div>
                  <div class="tier-tags">
                    <span>${diffLabel}</span>
                    <span>${tier.pointsToWin} DIEM</span>
                    <span>THUONG ${tier.rewardCoins.toLocaleString('en-US')} XU</span>
                  </div>
                </div>
                <div class="tier-card-right">
                  <button
                    type="button"
                    class="tier-play-btn"
                    data-tier-id="${tier.id}"
                    ${canAfford ? '' : 'disabled'}
                  >
                    <span class="tier-play-label">${canAfford ? 'VAO TRAN' : 'KHONG DU XU'}</span>
                    <span class="tier-play-fee">CUOC ${tier.entryFee.toLocaleString('en-US')}</span>
                  </button>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;

    this.contentEl.querySelector('#btn-claim-relief')?.addEventListener('click', () => {
      const res = this.auth.claimReliefCoins();
      this.showToast(res.message, res.ok ? 'good' : 'warn');
    });

    this.contentEl.querySelectorAll<HTMLButtonElement>('[data-tier-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tier = MATCH_TIERS.find((t) => t.id === btn.dataset.tierId);
        if (!tier) return;
        this.options.onStartBetMatch(tier);
      });
    });
  }

  private renderPracticeTab(): void {
    const cfg = this.practiceConfig;
    const diffs: Array<{ key: AIDifficulty; label: string }> = [
      { key: 'easy', label: 'DE' },
      { key: 'medium', label: 'VUA' },
      { key: 'hard', label: 'KHO' },
    ];

    this.contentEl.innerHTML = `
      <div class="tab-panel">
        <div class="tab-panel-head">
          <h2 class="tab-title">PHONG LUYEN TAP</h2>
          <span class="tab-sub">Mien phi vao cua - Khong mat tien cuoc</span>
        </div>

        <div class="practice-card">
          <div class="practice-row">
            <div>
              <div class="practice-label">AI DO CAU</div>
              <div class="practice-hint">Bat de danh rally lien tuc, tat de tap giao cau va canh bien</div>
            </div>
            <button type="button" class="toggle-pill ${cfg.aiReturnEnabled ? 'is-on' : ''}" id="toggle-ai-return">
              ${cfg.aiReturnEnabled ? 'BAT' : 'TAT'}
            </button>
          </div>

          <div class="practice-row">
            <div>
              <div class="practice-label">HOI THE LUC NHANH</div>
              <div class="practice-hint">Hoi TL sieu nhanh de tap lien tuc NHAY + SMASH</div>
            </div>
            <button type="button" class="toggle-pill ${cfg.fastStaminaRegen ? 'is-on' : ''}" id="toggle-fast-stamina">
              ${cfg.fastStaminaRegen ? 'BAT' : 'TAT'}
            </button>
          </div>

          <div class="practice-diff-block">
            <div class="practice-label">DO KHO AI TAP LUYEN</div>
            <div class="practice-diff-row">
              ${diffs
                .map(
                  (d) => `
                <button type="button" class="filter-pill ${cfg.difficulty === d.key ? 'is-active' : ''}" data-prac-diff="${d.key}">
                  ${d.label}
                </button>
              `
                )
                .join('')}
            </div>
          </div>

          <div class="practice-tips">
            Meo: Bam NHAY (hoac Space) khi cau len cao, sau do giu & keo SMASH (hoac L) de thuc hien Jump Smash cam sat bien.
          </div>

          <button type="button" class="lobby-btn lobby-btn--primary" id="btn-launch-practice">
            BAT DAU TAP LUYEN MIEN PHI
          </button>
        </div>
      </div>
    `;

    this.contentEl.querySelector('#toggle-ai-return')?.addEventListener('click', () => {
      this.practiceConfig.aiReturnEnabled = !this.practiceConfig.aiReturnEnabled;
      this.renderPracticeTab();
    });

    this.contentEl.querySelector('#toggle-fast-stamina')?.addEventListener('click', () => {
      this.practiceConfig.fastStaminaRegen = !this.practiceConfig.fastStaminaRegen;
      this.renderPracticeTab();
    });

    this.contentEl.querySelectorAll<HTMLButtonElement>('[data-prac-diff]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const diff = btn.dataset.pracDiff as AIDifficulty;
        if (!diff) return;
        this.practiceConfig.difficulty = diff;
        this.renderPracticeTab();
      });
    });

    this.contentEl.querySelector('#btn-launch-practice')?.addEventListener('click', () => {
      this.options.onStartPractice({ ...this.practiceConfig });
    });
  }
}
