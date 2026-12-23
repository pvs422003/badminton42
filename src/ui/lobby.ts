import {
  DEFAULT_PRACTICE_CONFIG,
  MATCH_TIERS,
  RELIEF_COINS_AMOUNT,
  RELIEF_COINS_THRESHOLD,
} from '../data/matches';
import { getRacketById } from '../data/rackets';
import { EquippedGear, MatchTier, PracticeConfig, RacketSpec, UserProfile } from '../data/types';
import { computeEffectiveStats } from '../data/upgrades';
import { AIDifficulty } from '../game/constants';
import { ShowcaseFocus } from '../game/engine';
import { AuthServicePort } from '../services/authService';
import { MultiplayerService, RoomStateSnapshot } from '../services/multiplayerService';
import { ProfileModalController } from './profile';
import { ShopViewsController } from './shop';

export type LobbyTab = 'match' | 'friends' | 'practice' | 'rackets' | 'upgrades' | 'gear' | 'consumables';

export interface LobbyControllerOptions {
  rootEl: HTMLElement;
  authModalEl: HTMLElement;
  toastEl: HTMLElement;
  auth: AuthServicePort;
  multiplayer: MultiplayerService;
  isMuted: () => boolean;
  onToggleMute: () => boolean;
  onStartBetMatch: (tier: MatchTier) => void;
  onStartPractice: (config: PracticeConfig) => void;
  onCreateFriendRoom: (pointsToWin: number) => void;
  onJoinFriendRoom: (code: string) => void;
  onStartFriendMatch: () => void;
  onLeaveFriendRoom: () => void;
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
  private friendPointsToWin = 11;
  private joinCodeInput = '';
  private previewLabel = '';
  private toastTimer: number | null = null;
  private visible = true;

  private dragPointerId: number | null = null;
  private lastDragX = 0;

  private readonly nameEl: HTMLElement;
  private readonly recordEl: HTMLElement;
  private readonly staminaPillBtn: HTMLButtonElement;
  private readonly staminaValEl: HTMLElement;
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
    this.staminaPillBtn = this.mustQuery('#lobby-stamina-pill') as HTMLButtonElement;
    this.staminaValEl = this.mustQuery('#lobby-stamina-val');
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

    this.staminaPillBtn.addEventListener('click', () => {
      this.setTab('consumables');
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

  public syncRoomState(_room: RoomStateSnapshot): void {
    if (this.visible && this.activeTab === 'friends') {
      this.renderFriendsTab();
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
    const eff = computeEffectiveStats(profile);
    const maxTL = Math.round(eff.maxStamina);
    const curTL = Math.min(maxTL, Math.round(profile.currentStamina));
    const tlPct = (curTL / Math.max(1, maxTL)) * 100;

    this.nameEl.textContent = profile.isGuest
      ? `${profile.displayName.toUpperCase()} (KHACH)`
      : profile.displayName.toUpperCase();
    this.recordEl.textContent = `${profile.record.wins}T - ${profile.record.losses}B | CHUOI ${profile.record.winStreak}`;
    this.staminaValEl.textContent = `TL ${curTL}/${maxTL}`;
    this.staminaPillBtn.classList.toggle('is-low', tlPct < 60 && tlPct >= 30);
    this.staminaPillBtn.classList.toggle('is-critical', tlPct < 30);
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
    } else if (this.activeTab === 'friends') {
      this.renderFriendsTab();
    } else if (this.activeTab === 'practice') {
      this.renderPracticeTab();
    } else if (this.activeTab === 'rackets') {
      this.shopViews.renderRacketShop(this.contentEl, profile);
    } else if (this.activeTab === 'upgrades') {
      this.shopViews.renderUpgradesPanel(this.contentEl, profile);
    } else if (this.activeTab === 'consumables') {
      this.shopViews.renderConsumablesShop(this.contentEl, profile);
    } else {
      this.shopViews.renderGearShop(this.contentEl, profile);
    }
  }

  private renderMatchTab(profile: UserProfile): void {
    const lowFunds = profile.coins < RELIEF_COINS_THRESHOLD;
    const maxTL = Math.round(computeEffectiveStats(profile).maxStamina);
    const curTL = Math.min(maxTL, Math.round(profile.currentStamina));
    const lowStamina = curTL < maxTL * 0.55;

    this.contentEl.innerHTML = `
      <div class="tab-panel">
        <div class="tab-panel-head">
          <h2 class="tab-title">THI DAU DAT CUOC</h2>
          <span class="tab-sub">Chon hang phong phu hop voi so du va the luc</span>
        </div>

        ${
          lowStamina
            ? `
          <div class="stamina-warn-card">
            <div>
              <div class="stamina-warn-title">THE LUC THAP (${curTL}/${maxTL} TL)</div>
              <div class="stamina-warn-desc">Mua nuoc hoac do an de hoi phuc the luc truoc khi dau tiep.</div>
            </div>
            <button type="button" class="lobby-btn lobby-btn--primary" id="btn-go-consumables">
              MUA DO AN / NUOC
            </button>
          </div>
        `
            : ''
        }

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

    this.contentEl.querySelector('#btn-go-consumables')?.addEventListener('click', () => {
      this.setTab('consumables');
    });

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

  private renderFriendsTab(): void {
    const room = this.options.multiplayer.getState();
    const pointOptions = [7, 11, 15, 21];
    const inRoom = room.status === 'creating' || room.status === 'waiting' || room.status === 'joining' || room.status === 'connected';

    if (inRoom) {
      const isHost = room.role === 'host';
      const peerName = room.peerInfo ? room.peerInfo.displayName : '';
      const peerRacket = room.peerInfo ? getRacketById(room.peerInfo.racketId).name : '';

      this.contentEl.innerHTML = `
        <div class="tab-panel">
          <div class="tab-panel-head">
            <h2 class="tab-title">PHONG SOLO BAN BE</h2>
            <span class="tab-sub">${isHost ? 'Ban la Chu phong' : 'Ban la Khach vao phong'}</span>
          </div>

          <div class="room-active-card">
            <div class="room-code-box">
              <span class="room-code-label">MA PHONG</span>
              <strong class="room-code-val">${room.roomCode}</strong>
              <button type="button" class="lobby-mini-btn" id="btn-copy-room">SAO CHEP MA</button>
            </div>

            <div class="room-status-line">${room.message}</div>

            <div class="room-meta-row">
              <span>So diem thang: <strong>${room.pointsToWin} DIEM</strong></span>
              <span>Trang thai: <strong>${room.status === 'connected' ? 'DA KET NOI' : 'DANG CHO'}</strong></span>
            </div>

            ${
              room.status === 'connected'
                ? `
              <div class="room-peer-card">
                <div class="room-peer-name">DOI THU: ${peerName || 'BAN BE'}</div>
                <div class="room-peer-sub">${peerRacket ? `Vot: ${peerRacket}` : 'Dang dong bo trang bi...'}</div>
              </div>
            `
                : ''
            }

            <div class="room-actions-row">
              ${
                isHost
                  ? `
                <button
                  type="button"
                  class="lobby-btn lobby-btn--secondary"
                  id="btn-start-pvp"
                  ${room.status === 'connected' ? '' : 'disabled'}
                >
                  ${room.status === 'connected' ? 'BAT DAU TRAN SOLO' : 'CHO BAN BE VAO...'}
                </button>
              `
                  : `
                <div class="room-wait-note">
                  ${room.status === 'connected' ? 'Dang cho chu phong bam Bat dau...' : 'Dang ket noi toi chu phong...'}
                </div>
              `
              }
              <button type="button" class="lobby-btn lobby-btn--danger" id="btn-leave-room">
                ROI PHONG
              </button>
            </div>
          </div>
        </div>
      `;

      this.contentEl.querySelector('#btn-copy-room')?.addEventListener('click', () => {
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          void navigator.clipboard.writeText(room.roomCode).then(() => {
            this.showToast(`Da sao chep ma phong ${room.roomCode}`, 'good');
          });
        } else {
          this.showToast(`Ma phong cua ban: ${room.roomCode}`, 'good');
        }
      });

      this.contentEl.querySelector('#btn-start-pvp')?.addEventListener('click', () => {
        this.options.onStartFriendMatch();
      });

      this.contentEl.querySelector('#btn-leave-room')?.addEventListener('click', () => {
        this.options.onLeaveFriendRoom();
      });
      return;
    }

    this.contentEl.innerHTML = `
      <div class="tab-panel">
        <div class="tab-panel-head">
          <h2 class="tab-title">DAU SOLO VOI BAN BE</h2>
          <span class="tab-sub">Tao phong lay ma hoac nhap ma phong de solo 1v1 truc tiep</span>
        </div>

        ${room.status === 'error' && room.message ? `<div class="auth-error-msg">${room.message}</div>` : ''}

        <div class="friend-grid">
          <div class="practice-card">
            <div class="practice-label">TAO PHONG MOI</div>
            <div class="practice-hint">Chon so diem thang roi gui ma 6 ky tu cho ban be</div>
            <div class="filter-pills">
              ${pointOptions
                .map(
                  (pts) => `
                <button type="button" class="filter-pill ${pts === this.friendPointsToWin ? 'is-active' : ''}" data-pvp-pts="${pts}">
                  ${pts} DIEM
                </button>
              `
                )
                .join('')}
            </div>
            <button type="button" class="lobby-btn lobby-btn--primary" id="btn-create-room">
              TAO PHONG SOLO
            </button>
          </div>

          <div class="practice-card">
            <div class="practice-label">VAO PHONG BANG MA</div>
            <div class="practice-hint">Nhap ma phong 6 ky tu do ban be gui</div>
            <form id="join-room-form" class="join-room-form">
              <input
                type="text"
                id="input-room-code"
                class="room-code-input"
                maxlength="6"
                placeholder="VI DU: BD7K4M"
                value="${this.joinCodeInput}"
                required
              />
              <button type="submit" class="lobby-btn lobby-btn--secondary">
                VAO PHONG
              </button>
            </form>
          </div>
        </div>
      </div>
    `;

    this.contentEl.querySelectorAll<HTMLButtonElement>('[data-pvp-pts]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pts = Number(btn.dataset.pvpPts);
        if (Number.isFinite(pts)) {
          this.friendPointsToWin = pts;
          this.renderFriendsTab();
        }
      });
    });

    this.contentEl.querySelector('#btn-create-room')?.addEventListener('click', () => {
      this.options.onCreateFriendRoom(this.friendPointsToWin);
    });

    const inputEl = this.contentEl.querySelector<HTMLInputElement>('#input-room-code');
    inputEl?.addEventListener('input', () => {
      inputEl.value = inputEl.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
      this.joinCodeInput = inputEl.value;
    });

    this.contentEl.querySelector<HTMLFormElement>('#join-room-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const code = inputEl?.value.trim() ?? '';
      if (code.length < 4) {
        this.showToast('Vui long nhap ma phong hop le.', 'warn');
        return;
      }
      this.options.onJoinFriendRoom(code);
    });
  }
}
