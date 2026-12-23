import { CONSUMABLE_CATALOG } from '../data/consumables';
import { GEAR_SLOT_LABELS, getGearBySlot, getGearItemById } from '../data/gear';
import {
  FRAME_SHAPE_LABELS,
  RACKET_CATALOG,
  RACKET_CATEGORY_LABELS,
  STIFFNESS_LABELS,
  getRacketById,
} from '../data/rackets';
import {
  EquippedGear,
  GearItem,
  GearSlot,
  RacketCategory,
  RacketSpec,
  UpgradeStatKey,
  UserProfile,
} from '../data/types';
import {
  MAX_UPGRADE_LEVEL,
  UPGRADE_DEFINITIONS,
  computeEffectiveStats,
  getUpgradeCost,
} from '../data/upgrades';
import { AuthServicePort } from '../services/authService';

export interface ShopCallbacks {
  onPreviewLoadout: (racket: RacketSpec, gear: EquippedGear, label: string) => void;
  onResetPreview: () => void;
  onToast: (message: string, tone?: 'good' | 'warn' | 'bad') => void;
}

export class ShopViewsController {
  private readonly auth: AuthServicePort;
  private readonly callbacks: ShopCallbacks;

  private selectedRacketCategory: RacketCategory | 'all' = 'all';
  private previewRacketId: string | null = null;
  private selectedGearSlot: GearSlot = 'shirt';
  private previewGearId: string | null = null;

  constructor(auth: AuthServicePort, callbacks: ShopCallbacks) {
    this.auth = auth;
    this.callbacks = callbacks;
  }

  public resetPreviews(): void {
    this.previewRacketId = null;
    this.previewGearId = null;
    this.callbacks.onResetPreview();
  }

  public renderRacketShop(container: HTMLElement, profile: UserProfile): void {
    const activeRacketId = this.previewRacketId ?? profile.equippedRacketId;
    const inspected = getRacketById(activeRacketId);
    const filtered =
      this.selectedRacketCategory === 'all'
        ? RACKET_CATALOG
        : RACKET_CATALOG.filter((r) => r.category === this.selectedRacketCategory);

    const owned = profile.ownedRackets.includes(inspected.id);
    const equipped = profile.equippedRacketId === inspected.id;
    const canAfford = profile.coins >= inspected.price;

    const categories: Array<RacketCategory | 'all'> = [
      'all',
      'attack',
      'allround',
      'speed',
      'control',
      'legend',
    ];

    container.innerHTML = `
      <div class="shop-section">
        <div class="shop-inspect-card">
          <div class="shop-inspect-top">
            <div>
              <div class="shop-inspect-series">${inspected.series.toUpperCase()} - ${FRAME_SHAPE_LABELS[inspected.frameShape].toUpperCase()}</div>
              <h3 class="shop-inspect-name">${inspected.name}</h3>
              <div class="shop-inspect-meta">
                <span>Dua: ${STIFFNESS_LABELS[inspected.stiffness]}</span>
                <span>${inspected.balanceLabel}</span>
                <span>${inspected.weightLabel}</span>
              </div>
            </div>
            <div class="shop-swatch-stack" aria-hidden="true">
              <span class="swatch-dot" style="background:${inspected.frameColor}"></span>
              <span class="swatch-dot" style="background:${inspected.frameAccent}"></span>
              <span class="swatch-dot" style="background:${inspected.stringColor}"></span>
            </div>
          </div>

          <p class="shop-inspect-desc">${inspected.description}</p>

          <div class="racket-stat-bars">
            ${renderStatBar('SUC MANH', inspected.stats.power, 50, '#f97316')}
            ${renderStatBar('TOC DO VUNG', inspected.stats.swingSpeed, 50, '#38bdf8')}
            ${renderStatBar('KIEM SOAT', inspected.stats.control, 50, '#4ade80')}
            ${renderStatBar('TIET KIEM TL', inspected.stats.staminaEfficiency, 40, '#a78bfa')}
          </div>

          <div class="shop-inspect-footer">
            <div class="shop-price-tag">${inspected.price === 0 ? 'MIEN PHI' : `${inspected.price.toLocaleString('en-US')} XU`}</div>
            <button
              type="button"
              class="lobby-btn ${equipped ? 'lobby-btn--equipped' : owned ? 'lobby-btn--secondary' : 'lobby-btn--primary'}"
              data-racket-action="${equipped ? 'equipped' : owned ? 'equip' : 'buy'}"
              data-racket-id="${inspected.id}"
              ${!owned && !canAfford ? 'disabled' : ''}
            >
              ${equipped ? 'DANG DUNG' : owned ? 'TRANG BI' : `MUA ${inspected.price.toLocaleString('en-US')} XU`}
            </button>
          </div>
        </div>

        <div class="filter-pills">
          ${categories
            .map(
              (cat) => `
            <button type="button" class="filter-pill ${cat === this.selectedRacketCategory ? 'is-active' : ''}" data-racket-cat="${cat}">
              ${RACKET_CATEGORY_LABELS[cat]}
            </button>
          `
            )
            .join('')}
        </div>

        <div class="shop-grid">
          ${filtered
            .map((r) => {
              const isOwned = profile.ownedRackets.includes(r.id);
              const isEquipped = profile.equippedRacketId === r.id;
              const isSelected = inspected.id === r.id;
              const statusLabel = isEquipped
                ? 'DANG DUNG'
                : isOwned
                  ? 'DA SO HUU'
                  : `${r.price.toLocaleString('en-US')} XU`;
              return `
                <button
                  type="button"
                  class="shop-card ${isSelected ? 'is-selected' : ''} ${isEquipped ? 'is-equipped' : ''}"
                  data-select-racket="${r.id}"
                >
                  <div class="shop-card-stripe" style="background:linear-gradient(90deg, ${r.frameColor}, ${r.frameAccent})"></div>
                  <div class="shop-card-title">${r.name}</div>
                  <div class="shop-card-sub">${FRAME_SHAPE_LABELS[r.frameShape]} | ${STIFFNESS_LABELS[r.stiffness]}</div>
                  <div class="shop-card-mini-stats">
                    <span>SM +${r.stats.power}</span>
                    <span>TD +${r.stats.swingSpeed}</span>
                    <span>KS +${r.stats.control}</span>
                  </div>
                  <div class="shop-card-badge ${isEquipped ? 'is-gold' : isOwned ? 'is-green' : ''}">${statusLabel}</div>
                </button>
              `;
            })
            .join('')}
        </div>
      </div>
    `;

    container.querySelectorAll<HTMLButtonElement>('[data-racket-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cat = btn.dataset.racketCat as RacketCategory | 'all';
        this.selectedRacketCategory = cat;
        this.renderRacketShop(container, this.auth.getCurrentProfile());
      });
    });

    container.querySelectorAll<HTMLButtonElement>('[data-select-racket]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.selectRacket;
        if (!id) return;
        this.previewRacketId = id;
        const spec = getRacketById(id);
        const curProfile = this.auth.getCurrentProfile();
        this.callbacks.onPreviewLoadout(
          spec,
          curProfile.equippedGear,
          `${spec.name} (${FRAME_SHAPE_LABELS[spec.frameShape]})`
        );
        this.renderRacketShop(container, curProfile);
      });
    });

    const actionBtn = container.querySelector<HTMLButtonElement>('[data-racket-action]');
    actionBtn?.addEventListener('click', () => {
      const action = actionBtn.dataset.racketAction;
      const id = actionBtn.dataset.racketId;
      if (!id) return;

      if (action === 'buy') {
        const res = this.auth.buyRacket(id);
        this.callbacks.onToast(res.message, res.ok ? 'good' : 'bad');
        if (res.ok) {
          this.previewRacketId = id;
        }
      } else if (action === 'equip') {
        const res = this.auth.equipRacket(id);
        this.callbacks.onToast(res.message, res.ok ? 'good' : 'warn');
        if (res.ok) {
          this.previewRacketId = id;
        }
      }
    });
  }

  public renderUpgradesPanel(container: HTMLElement, profile: UserProfile): void {
    const eff = computeEffectiveStats(profile);
    const equippedRacket = getRacketById(profile.equippedRacketId);

    container.innerHTML = `
      <div class="shop-section">
        <div class="effective-summary-card">
          <div class="effective-summary-title">TONG CHI SO THUC TE (NANG CAP + ${equippedRacket.name.toUpperCase()})</div>
          <div class="effective-summary-grid">
            <div><span>TL Toi Da</span><strong>${Math.round(eff.maxStamina)}</strong></div>
            <div><span>Toc Do Chay</span><strong>${eff.moveSpeed.toFixed(2)} m/s</strong></div>
            <div><span>Luc Bat Nhay</span><strong>${eff.jumpVelocity.toFixed(2)}</strong></div>
            <div><span>Do Chinh Xac</span><strong>${Math.round((1 - eff.dispersionMult) * 100 + 50)}%</strong></div>
            <div><span>Tam Voi</span><strong>${eff.reachRadiusXZ.toFixed(2)} m</strong></div>
            <div><span>Toc Do Tich Luc</span><strong>${Math.round(eff.chargeSpeedMult * 100)}%</strong></div>
          </div>
        </div>

        <div class="upgrade-list">
          ${UPGRADE_DEFINITIONS.map((def) => {
            const curLv = profile.upgrades[def.key];
            const isMax = curLv >= MAX_UPGRADE_LEVEL;
            const cost = getUpgradeCost(def.key, curLv);
            const canAfford = !isMax && profile.coins >= cost;
            const curPct = (curLv / MAX_UPGRADE_LEVEL) * 100;
            const nextPct = isMax ? 100 : ((curLv + 1) / MAX_UPGRADE_LEVEL) * 100;

            return `
              <div class="upgrade-row">
                <div class="upgrade-row-head">
                  <div>
                    <span class="upgrade-label">${def.label}</span>
                    <span class="upgrade-lv">CAP ${curLv} / ${MAX_UPGRADE_LEVEL}</span>
                  </div>
                  <button
                    type="button"
                    class="upgrade-btn ${isMax ? 'is-max' : ''}"
                    data-upgrade-key="${def.key}"
                    ${isMax || !canAfford ? 'disabled' : ''}
                  >
                    ${isMax ? 'TOI DA' : `${cost.toLocaleString('en-US')} XU`}
                  </button>
                </div>

                <p class="upgrade-desc">${def.shortDesc}</p>

                <div class="upgrade-bar-track">
                  <div class="upgrade-bar-next" style="width:${nextPct}%"></div>
                  <div class="upgrade-bar-current" style="width:${curPct}%"></div>
                </div>

                <div class="upgrade-compare">
                  <span>Hien tai: <strong>${def.formatValue(curLv)}</strong></span>
                  <span>${isMax ? 'Da dat muc cao nhat' : `Cap sau: <strong>${def.formatValue(curLv + 1)}</strong>`}</span>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;

    container.querySelectorAll<HTMLButtonElement>('[data-upgrade-key]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.upgradeKey as UpgradeStatKey;
        if (!key) return;
        const res = this.auth.upgradeStat(key);
        this.callbacks.onToast(res.message, res.ok ? 'good' : 'bad');
      });
    });
  }

  public renderGearShop(container: HTMLElement, profile: UserProfile): void {
    const slots: GearSlot[] = ['shirt', 'shorts', 'shoes', 'headband', 'wristband', 'grip'];
    const items = getGearBySlot(this.selectedGearSlot);
    const currentSlotEquippedId = profile.equippedGear[this.selectedGearSlot];
    const inspectedId =
      this.previewGearId && items.some((i) => i.id === this.previewGearId)
        ? this.previewGearId
        : currentSlotEquippedId;
    const inspected: GearItem = getGearItemById(inspectedId) ?? items[0];

    const owned = profile.ownedGear.includes(inspected.id);
    const equipped = currentSlotEquippedId === inspected.id;
    const canAfford = profile.coins >= inspected.price;

    container.innerHTML = `
      <div class="shop-section">
        <div class="filter-pills">
          ${slots
            .map(
              (s) => `
            <button type="button" class="filter-pill ${s === this.selectedGearSlot ? 'is-active' : ''}" data-gear-slot="${s}">
              ${GEAR_SLOT_LABELS[s]}
            </button>
          `
            )
            .join('')}
        </div>

        <div class="shop-inspect-card shop-inspect-card--compact">
          <div class="shop-inspect-top">
            <div>
              <div class="shop-inspect-series">${GEAR_SLOT_LABELS[inspected.slot]}</div>
              <h3 class="shop-inspect-name">${inspected.name}</h3>
            </div>
            <div class="shop-swatch-stack" aria-hidden="true">
              <span class="swatch-dot" style="background:${inspected.primaryColor}"></span>
              <span class="swatch-dot" style="background:${inspected.accentColor}"></span>
              ${inspected.soleColor ? `<span class="swatch-dot" style="background:${inspected.soleColor}"></span>` : ''}
            </div>
          </div>
          <p class="shop-inspect-desc">${inspected.description}</p>
          <div class="shop-inspect-footer">
            <div class="shop-price-tag">${inspected.price === 0 ? 'MIEN PHI' : `${inspected.price.toLocaleString('en-US')} XU`}</div>
            <button
              type="button"
              class="lobby-btn ${equipped ? 'lobby-btn--equipped' : owned ? 'lobby-btn--secondary' : 'lobby-btn--primary'}"
              data-gear-action="${equipped ? 'equipped' : owned ? 'equip' : 'buy'}"
              data-gear-id="${inspected.id}"
              ${!owned && !canAfford ? 'disabled' : ''}
            >
              ${equipped ? 'DANG MAC' : owned ? 'MAC NGAY' : `MUA ${inspected.price.toLocaleString('en-US')} XU`}
            </button>
          </div>
        </div>

        <div class="shop-grid">
          ${items
            .map((item) => {
              const isOwned = profile.ownedGear.includes(item.id);
              const isEquipped = currentSlotEquippedId === item.id;
              const isSelected = inspected.id === item.id;
              const statusLabel = isEquipped
                ? 'DANG MAC'
                : isOwned
                  ? 'DA SO HUU'
                  : `${item.price.toLocaleString('en-US')} XU`;
              return `
                <button
                  type="button"
                  class="shop-card ${isSelected ? 'is-selected' : ''} ${isEquipped ? 'is-equipped' : ''}"
                  data-select-gear="${item.id}"
                >
                  <div class="shop-card-stripe" style="background:linear-gradient(90deg, ${item.primaryColor}, ${item.accentColor})"></div>
                  <div class="shop-card-title">${item.name}</div>
                  <div class="shop-card-sub">${item.hidden ? 'An phu kien' : GEAR_SLOT_LABELS[item.slot]}</div>
                  <div class="shop-card-badge ${isEquipped ? 'is-gold' : isOwned ? 'is-green' : ''}">${statusLabel}</div>
                </button>
              `;
            })
            .join('')}
        </div>
      </div>
    `;

    container.querySelectorAll<HTMLButtonElement>('[data-gear-slot]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const slot = btn.dataset.gearSlot as GearSlot;
        this.selectedGearSlot = slot;
        this.previewGearId = null;
        this.callbacks.onResetPreview();
        this.renderGearShop(container, this.auth.getCurrentProfile());
      });
    });

    container.querySelectorAll<HTMLButtonElement>('[data-select-gear]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.selectGear;
        if (!id) return;
        const item = getGearItemById(id);
        if (!item) return;
        this.previewGearId = id;
        const curProfile = this.auth.getCurrentProfile();
        const previewGear: EquippedGear = {
          ...curProfile.equippedGear,
          [item.slot]: item.id,
        };
        const racket = getRacketById(curProfile.equippedRacketId);
        this.callbacks.onPreviewLoadout(racket, previewGear, item.name);
        this.renderGearShop(container, curProfile);
      });
    });

    const actionBtn = container.querySelector<HTMLButtonElement>('[data-gear-action]');
    actionBtn?.addEventListener('click', () => {
      const action = actionBtn.dataset.gearAction;
      const id = actionBtn.dataset.gearId;
      if (!id) return;

      if (action === 'buy') {
        const res = this.auth.buyGear(id);
        this.callbacks.onToast(res.message, res.ok ? 'good' : 'bad');
        if (res.ok) {
          this.previewGearId = id;
        }
      } else if (action === 'equip') {
        const res = this.auth.equipGear(id);
        this.callbacks.onToast(res.message, res.ok ? 'good' : 'warn');
        if (res.ok) {
          this.previewGearId = id;
        }
      }
    });
  }

  public renderConsumablesShop(container: HTMLElement, profile: UserProfile): void {
    const eff = computeEffectiveStats(profile);
    const maxTL = Math.round(eff.maxStamina);
    const curTL = Math.min(maxTL, Math.round(profile.currentStamina));
    const pct = Math.round((curTL / Math.max(1, maxTL)) * 100);
    const isFull = curTL >= maxTL;
    const toneClass = pct < 30 ? 'is-critical' : pct < 60 ? 'is-low' : '';

    container.innerHTML = `
      <div class="shop-section">
        <div class="effective-summary-card">
          <div class="consumable-stamina-head">
            <span class="effective-summary-title">THE LUC HIEN TAI (GIU NGUYEN GIUA CAC TRAN)</span>
            <strong class="consumable-tl-val">${curTL} / ${maxTL} TL (${pct}%)</strong>
          </div>
          <div class="stamina-track consumable-track">
            <div class="stamina-fill ${toneClass}" style="width:${pct}%"></div>
          </div>
          <p class="shop-inspect-desc">
            Moi cu Smash va thoi gian thi dau keo dai se hao mon the luc ben bi. Mua do an hoac nuoc uong de nap lai truoc khi danh tiep cac tran lien tiep.
          </p>
        </div>

        <div class="shop-grid">
          ${CONSUMABLE_CATALOG.map((item) => {
            const canBuy = !isFull && profile.coins >= item.price;
            const restoreLabel = item.fullRestore ? 'HOI 100% TL' : `+${item.staminaRestore} TL`;
            const catLabel = item.category === 'drink' ? 'NUOC UONG' : 'DO AN';
            return `
              <div class="shop-card consumable-card">
                <div class="shop-card-stripe" style="background:${item.accentColor}"></div>
                <div class="consumable-card-top">
                  <span class="shop-card-sub">${catLabel}</span>
                  <span class="consumable-restore-badge">${restoreLabel}</span>
                </div>
                <div class="shop-card-title">${item.name}</div>
                <p class="consumable-card-desc">${item.description}</p>
                <button
                  type="button"
                  class="lobby-btn ${canBuy ? 'lobby-btn--secondary' : 'lobby-btn--ghost'} consumable-buy-btn"
                  data-buy-consumable="${item.id}"
                  ${canBuy ? '' : 'disabled'}
                >
                  ${isFull ? 'THE LUC DA DAY' : `MUA ${item.price.toLocaleString('en-US')} XU`}
                </button>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;

    container.querySelectorAll<HTMLButtonElement>('[data-buy-consumable]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.buyConsumable;
        if (!id) return;
        const res = this.auth.buyConsumable(id);
        this.callbacks.onToast(res.message, res.ok ? 'good' : 'warn');
      });
    });
  }
}

function renderStatBar(label: string, val: number, max: number, color: string): string {
  const pct = Math.max(4, Math.min(100, Math.round((val / max) * 100)));
  return `
    <div class="stat-bar-row">
      <span class="stat-bar-label">${label}</span>
      <div class="stat-bar-track">
        <div class="stat-bar-fill" style="width:${pct}%;background:${color}"></div>
      </div>
      <span class="stat-bar-val">+${val}</span>
    </div>
  `;
}
