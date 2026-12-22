import { UserProfile } from '../data/types';
import { AuthServicePort } from '../services/authService';

export interface ProfileModalOptions {
  modalEl: HTMLElement;
  auth: AuthServicePort;
  onToast: (message: string, tone?: 'good' | 'warn' | 'bad') => void;
}

type AuthTab = 'login' | 'register';

export class ProfileModalController {
  private readonly modalEl: HTMLElement;
  private readonly auth: AuthServicePort;
  private readonly onToast: (message: string, tone?: 'good' | 'warn' | 'bad') => void;
  private activeTab: AuthTab = 'login';
  private isOpen = false;
  private errorMessage = '';

  constructor(options: ProfileModalOptions) {
    this.modalEl = options.modalEl;
    this.auth = options.auth;
    this.onToast = options.onToast;

    this.modalEl.addEventListener('click', (e) => {
      if (e.target === this.modalEl) {
        this.close();
      }
    });
  }

  public open(initialTab?: AuthTab): void {
    if (initialTab) {
      this.activeTab = initialTab;
    }
    this.errorMessage = '';
    this.isOpen = true;
    this.modalEl.classList.add('is-visible');
    this.render(this.auth.getCurrentProfile());
  }

  public close(): void {
    this.isOpen = false;
    this.errorMessage = '';
    this.modalEl.classList.remove('is-visible');
  }

  public sync(profile: UserProfile): void {
    if (this.isOpen) {
      this.render(profile);
    }
  }

  private render(profile: UserProfile): void {
    const winRate =
      profile.record.totalMatches > 0
        ? Math.round((profile.record.wins / profile.record.totalMatches) * 100)
        : 0;

    if (!profile.isGuest) {
      this.modalEl.innerHTML = `
        <div class="auth-dialog" role="dialog" aria-modal="true" aria-label="Ho so tai khoan">
          <div class="auth-header">
            <div>
              <h2 class="auth-title">HO SO TAI KHOAN</h2>
              <p class="auth-sub">@${escapeHtml(profile.username)}</p>
            </div>
            <button type="button" class="auth-close-btn" data-action="close">DONG</button>
          </div>

          <div class="profile-summary-card">
            <div class="profile-name-row">
              <span class="profile-display-name">${escapeHtml(profile.displayName)}</span>
              <span class="profile-coin-tag">${profile.coins.toLocaleString('en-US')} XU</span>
            </div>
            <div class="profile-stats-grid">
              <div class="profile-stat-box">
                <span class="profile-stat-val">${profile.record.wins}</span>
                <span class="profile-stat-lbl">THANG</span>
              </div>
              <div class="profile-stat-box">
                <span class="profile-stat-val">${profile.record.losses}</span>
                <span class="profile-stat-lbl">THUA</span>
              </div>
              <div class="profile-stat-box">
                <span class="profile-stat-val">${winRate}%</span>
                <span class="profile-stat-lbl">TY LE THANG</span>
              </div>
              <div class="profile-stat-box">
                <span class="profile-stat-val">${profile.record.winStreak}</span>
                <span class="profile-stat-lbl">CHUOI THANG</span>
              </div>
            </div>
            <div class="profile-meta-line">
              <span>Tong tran: ${profile.record.totalMatches}</span>
              <span>Chuoi cao nhat: ${profile.record.bestStreak}</span>
            </div>
          </div>

          <div class="profile-inventory-line">
            <span>Vot so huu: ${profile.ownedRackets.length}</span>
            <span>Trang bi: ${profile.ownedGear.length}</span>
          </div>

          <div class="auth-actions-stack">
            <button type="button" class="lobby-btn lobby-btn--danger" data-action="logout">
              DANG XUAT (CHUYEN SANG KHACH)
            </button>
          </div>
        </div>
      `;

      this.modalEl.querySelector('[data-action="close"]')?.addEventListener('click', () => this.close());
      this.modalEl.querySelector('[data-action="logout"]')?.addEventListener('click', () => {
        this.auth.logoutToGuest();
        this.onToast('Da dang xuat ve che do Khach.', 'warn');
        this.render(this.auth.getCurrentProfile());
      });
      return;
    }

    const isLogin = this.activeTab === 'login';
    this.modalEl.innerHTML = `
      <div class="auth-dialog" role="dialog" aria-modal="true" aria-label="Dang nhap tai khoan">
        <div class="auth-header">
          <div>
            <h2 class="auth-title">TAI KHOAN NGUOI CHOI</h2>
            <p class="auth-sub">Dang dang choi o che do Khach (${profile.coins.toLocaleString('en-US')} XU)</p>
          </div>
          <button type="button" class="auth-close-btn" data-action="close">DONG</button>
        </div>

        <div class="guest-warning-box">
          Du lieu Khach chi luu tam tren thiet bi nay. Dang ky tai khoan de bao toan tien, vot va chi so rieng biet.
        </div>

        <div class="auth-tabs">
          <button type="button" class="auth-tab-btn ${isLogin ? 'is-active' : ''}" data-tab="login">DANG NHAP</button>
          <button type="button" class="auth-tab-btn ${!isLogin ? 'is-active' : ''}" data-tab="register">DANG KY</button>
        </div>

        ${this.errorMessage ? `<div class="auth-error-msg">${escapeHtml(this.errorMessage)}</div>` : ''}

        <form id="auth-form" class="auth-form" autocomplete="off">
          ${
            !isLogin
              ? `
            <label class="auth-field">
              <span>TEN HIEN THI</span>
              <input type="text" name="displayName" maxlength="20" placeholder="Vi du: Minh Quan" required />
            </label>
          `
              : ''
          }
          <label class="auth-field">
            <span>TEN DANG NHAP</span>
            <input type="text" name="username" maxlength="18" placeholder="chu thuong, so, _" required />
          </label>
          <label class="auth-field">
            <span>MAT KHAU</span>
            <input type="password" name="password" minlength="4" placeholder="Toi thieu 4 ky tu" required />
          </label>

          ${
            !isLogin
              ? `
            <label class="auth-checkbox">
              <input type="checkbox" name="carryGuest" checked />
              <span>Giu nguyen tien va trang bi hien tai cua Khach</span>
            </label>
          `
              : ''
          }

          <button type="submit" class="lobby-btn lobby-btn--primary">
            ${isLogin ? 'DANG NHAP NGAY' : 'TAO TAI KHOAN MOI'}
          </button>
        </form>

        <div class="auth-divider">HOAC</div>

        <button type="button" class="lobby-btn lobby-btn--ghost" data-action="guest">
          TIEP TUC CHOI NHANH (KHACH)
        </button>
      </div>
    `;

    this.modalEl.querySelector('[data-action="close"]')?.addEventListener('click', () => this.close());
    this.modalEl.querySelector('[data-action="guest"]')?.addEventListener('click', () => {
      this.auth.continueAsGuest();
      this.onToast('Dang choi che do Khach. Hay dang ky de luu lau dai.', 'warn');
      this.close();
    });

    this.modalEl.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextTab = btn.dataset.tab as AuthTab;
        if (nextTab && nextTab !== this.activeTab) {
          this.activeTab = nextTab;
          this.errorMessage = '';
          this.render(this.auth.getCurrentProfile());
        }
      });
    });

    const form = this.modalEl.querySelector<HTMLFormElement>('#auth-form');
    form?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const username = String(fd.get('username') ?? '');
      const password = String(fd.get('password') ?? '');

      if (this.activeTab === 'login') {
        const res = await this.auth.login(username, password);
        if (!res.ok) {
          this.errorMessage = res.message;
          this.render(this.auth.getCurrentProfile());
          return;
        }
        this.onToast(res.message, 'good');
        this.close();
      } else {
        const displayName = String(fd.get('displayName') ?? '');
        const carryGuest = fd.get('carryGuest') === 'on';
        const res = await this.auth.register(displayName, username, password, carryGuest);
        if (!res.ok) {
          this.errorMessage = res.message;
          this.render(this.auth.getCurrentProfile());
          return;
        }
        this.onToast(res.message, 'good');
        this.close();
      }
    });
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
