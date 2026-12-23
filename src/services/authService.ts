import { getConsumableById } from '../data/consumables';
import { DEFAULT_EQUIPPED_GEAR, GEAR_CATALOG, STARTER_OWNED_GEAR } from '../data/gear';
import { RELIEF_COINS_AMOUNT, RELIEF_COINS_THRESHOLD, STARTING_COINS } from '../data/matches';
import { RACKET_CATALOG, STARTER_RACKET_ID } from '../data/rackets';
import { GearSlot, MatchResultSummary, UpgradeStatKey, UserProfile } from '../data/types';
import { DEFAULT_UPGRADES, MAX_UPGRADE_LEVEL, computeEffectiveStats, getUpgradeCost } from '../data/upgrades';
import { STAMINA } from '../game/constants';
import { LocalStorageService, PersistedDatabase, StoragePort } from './storageService';

export interface AuthActionResult {
  ok: boolean;
  message: string;
  profile?: UserProfile;
}

export interface AuthServicePort {
  getCurrentProfile(): UserProfile;
  isLoggedInAccount(): boolean;
  register(displayName: string, username: string, password: string, carryGuestProgress?: boolean): Promise<AuthActionResult>;
  login(username: string, password: string): Promise<AuthActionResult>;
  logoutToGuest(): UserProfile;
  continueAsGuest(): UserProfile;
  buyRacket(racketId: string): AuthActionResult;
  equipRacket(racketId: string): AuthActionResult;
  buyGear(gearId: string): AuthActionResult;
  equipGear(gearId: string): AuthActionResult;
  buyConsumable(itemId: string): AuthActionResult;
  saveStamina(stamina: number): void;
  upgradeStat(stat: UpgradeStatKey): AuthActionResult;
  placeMatchBet(entryFee: number): AuthActionResult;
  settleMatchResult(result: Omit<MatchResultSummary, 'netCoins'>): MatchResultSummary;
  claimReliefCoins(): AuthActionResult;
  subscribe(listener: (profile: UserProfile) => void): () => void;
}

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function sha256FallbackHex(message: string): string {
  const bytes = new TextEncoder().encode(message);
  const bitLen = bytes.length * 8;
  const withOne = bytes.length + 1;
  const padZero = (64 - ((withOne + 8) % 64)) % 64;
  const totalLen = withOne + padZero + 8;
  const buf = new Uint8Array(totalLen);
  buf.set(bytes);
  buf[bytes.length] = 0x80;

  const view = new DataView(buf.buffer);
  view.setUint32(totalLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(totalLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  const rotr = (x: number, n: number): number => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < totalLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((x) => x.toString(16).padStart(8, '0'))
    .join('');
}

async function sha256Hex(text: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle && typeof crypto.subtle.digest === 'function') {
    try {
      const encoded = new TextEncoder().encode(text);
      const digest = await crypto.subtle.digest('SHA-256', encoded);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    } catch {
      return sha256FallbackHex(text);
    }
  }
  return sha256FallbackHex(text);
}

function generateSalt(): string {
  const arr = new Uint8Array(12);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < arr.length; i++) {
      arr[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(arr)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function createFreshProfile(
  id: string,
  username: string,
  displayName: string,
  isGuest: boolean
): UserProfile {
  const now = Date.now();
  return {
    id,
    username,
    displayName,
    isGuest,
    coins: STARTING_COINS,
    currentStamina: STAMINA.MAX,
    record: {
      wins: 0,
      losses: 0,
      winStreak: 0,
      bestStreak: 0,
      totalMatches: 0,
    },
    ownedRackets: [STARTER_RACKET_ID],
    equippedRacketId: STARTER_RACKET_ID,
    ownedGear: [...STARTER_OWNED_GEAR],
    equippedGear: { ...DEFAULT_EQUIPPED_GEAR },
    upgrades: { ...DEFAULT_UPGRADES },
    createdAt: now,
    updatedAt: now,
  };
}

function cloneProfile(profile: UserProfile): UserProfile {
  return {
    ...profile,
    record: { ...profile.record },
    ownedRackets: [...profile.ownedRackets],
    ownedGear: [...profile.ownedGear],
    equippedGear: { ...profile.equippedGear },
    upgrades: { ...profile.upgrades },
  };
}

export class LocalAuthService implements AuthServicePort {
  private readonly storage: StoragePort;
  private db: PersistedDatabase;
  private listeners = new Set<(profile: UserProfile) => void>();

  constructor(storage: StoragePort = new LocalStorageService()) {
    this.storage = storage;
    this.db = this.storage.loadDatabase();

    if (!this.db.activeSessionUserId) {
      if (!this.db.guestProfile) {
        this.db.guestProfile = createFreshProfile('guest-local', 'khach', 'Khach', true);
      }
      this.db.activeSessionUserId = 'guest-local';
      this.storage.saveDatabase(this.db);
    }
  }

  private getMutableActiveProfile(): UserProfile {
    const activeId = this.db.activeSessionUserId;
    if (activeId && activeId !== 'guest-local') {
      const account = Object.values(this.db.accounts).find((a) => a.id === activeId);
      if (account) {
        return account.profile;
      }
    }

    if (!this.db.guestProfile) {
      this.db.guestProfile = createFreshProfile('guest-local', 'khach', 'Khach', true);
      this.db.activeSessionUserId = 'guest-local';
      this.storage.saveDatabase(this.db);
    }
    return this.db.guestProfile;
  }

  private commitAndNotify(): UserProfile {
    const active = this.getMutableActiveProfile();
    active.updatedAt = Date.now();
    this.storage.saveDatabase(this.db);
    const snap = cloneProfile(active);
    for (const cb of this.listeners) {
      cb(snap);
    }
    return snap;
  }

  public getCurrentProfile(): UserProfile {
    return cloneProfile(this.getMutableActiveProfile());
  }

  public isLoggedInAccount(): boolean {
    return !this.getMutableActiveProfile().isGuest;
  }

  public subscribe(listener: (profile: UserProfile) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public async register(
    displayNameRaw: string,
    usernameRaw: string,
    password: string,
    carryGuestProgress = false
  ): Promise<AuthActionResult> {
    const displayName = displayNameRaw.trim();
    const username = usernameRaw.trim().toLowerCase();

    if (displayName.length < 2 || displayName.length > 20) {
      return { ok: false, message: 'Ten hien thi can tu 2 den 20 ky tu.' };
    }
    if (!/^[a-z0-9_]{3,18}$/.test(username)) {
      return { ok: false, message: 'Ten dang nhap gom 3-18 ky tu chu thuong, so hoac _.' };
    }
    if (password.length < 4) {
      return { ok: false, message: 'Mat khau can it nhat 4 ky tu.' };
    }
    if (this.db.accounts[username]) {
      return { ok: false, message: 'Ten dang nhap da ton tai.' };
    }

    const salt = generateSalt();
    const passwordHash = await sha256Hex(`${salt}:${password}`);
    const id = `usr-${Date.now().toString(36)}-${salt.slice(0, 6)}`;

    let profile: UserProfile;
    if (carryGuestProgress && this.db.guestProfile && this.getMutableActiveProfile().isGuest) {
      profile = cloneProfile(this.db.guestProfile);
      profile.id = id;
      profile.username = username;
      profile.displayName = displayName;
      profile.isGuest = false;
      profile.updatedAt = Date.now();
    } else {
      profile = createFreshProfile(id, username, displayName, false);
    }

    this.db.accounts[username] = {
      id,
      username,
      passwordHash,
      salt,
      profile,
    };
    this.db.activeSessionUserId = id;
    const saved = this.commitAndNotify();

    return {
      ok: true,
      message: 'Dang ky thanh cong. Tai khoan da duoc dang nhap.',
      profile: saved,
    };
  }

  public async login(usernameRaw: string, password: string): Promise<AuthActionResult> {
    const username = usernameRaw.trim().toLowerCase();
    const account = this.db.accounts[username];
    if (!account) {
      return { ok: false, message: 'Tai khoan khong ton tai.' };
    }

    const candidateHash = await sha256Hex(`${account.salt}:${password}`);
    if (candidateHash !== account.passwordHash) {
      return { ok: false, message: 'Mat khau khong chinh xac.' };
    }

    this.db.activeSessionUserId = account.id;
    const saved = this.commitAndNotify();
    return {
      ok: true,
      message: `Chao mung tro lai, ${saved.displayName}.`,
      profile: saved,
    };
  }

  public logoutToGuest(): UserProfile {
    if (!this.db.guestProfile) {
      this.db.guestProfile = createFreshProfile('guest-local', 'khach', 'Khach', true);
    }
    this.db.activeSessionUserId = 'guest-local';
    return this.commitAndNotify();
  }

  public continueAsGuest(): UserProfile {
    if (!this.db.guestProfile) {
      this.db.guestProfile = createFreshProfile('guest-local', 'khach', 'Khach', true);
    }
    this.db.activeSessionUserId = 'guest-local';
    return this.commitAndNotify();
  }

  public buyRacket(racketId: string): AuthActionResult {
    const spec = RACKET_CATALOG.find((r) => r.id === racketId);
    if (!spec) {
      return { ok: false, message: 'Khong tim thay mau vot.' };
    }
    const profile = this.getMutableActiveProfile();
    if (profile.ownedRackets.includes(racketId)) {
      return { ok: false, message: 'Ban da so huu cay vot nay.' };
    }
    if (profile.coins < spec.price) {
      return { ok: false, message: 'Khong du tien de mua vot nay.' };
    }

    profile.coins = Math.max(0, profile.coins - spec.price);
    profile.ownedRackets.push(racketId);
    profile.equippedRacketId = racketId;
    const saved = this.commitAndNotify();
    return { ok: true, message: `Da mua va trang bi ${spec.name}.`, profile: saved };
  }

  public equipRacket(racketId: string): AuthActionResult {
    const profile = this.getMutableActiveProfile();
    if (!profile.ownedRackets.includes(racketId)) {
      return { ok: false, message: 'Ban chua so huu cay vot nay.' };
    }
    profile.equippedRacketId = racketId;
    const saved = this.commitAndNotify();
    return { ok: true, message: 'Da trang bi vot moi.', profile: saved };
  }

  public buyGear(gearId: string): AuthActionResult {
    const item = GEAR_CATALOG.find((g) => g.id === gearId);
    if (!item) {
      return { ok: false, message: 'Khong tim thay trang bi.' };
    }
    const profile = this.getMutableActiveProfile();
    if (profile.ownedGear.includes(gearId)) {
      return { ok: false, message: 'Ban da so huu trang bi nay.' };
    }
    if (profile.coins < item.price) {
      return { ok: false, message: 'Khong du tien de mua trang bi nay.' };
    }

    profile.coins = Math.max(0, profile.coins - item.price);
    profile.ownedGear.push(gearId);
    profile.equippedGear[item.slot as GearSlot] = gearId;
    const saved = this.commitAndNotify();
    return { ok: true, message: `Da mua va mac ${item.name}.`, profile: saved };
  }

  public equipGear(gearId: string): AuthActionResult {
    const item = GEAR_CATALOG.find((g) => g.id === gearId);
    if (!item) {
      return { ok: false, message: 'Khong tim thay trang bi.' };
    }
    const profile = this.getMutableActiveProfile();
    if (!profile.ownedGear.includes(gearId)) {
      return { ok: false, message: 'Ban chua so huu trang bi nay.' };
    }
    profile.equippedGear[item.slot] = gearId;
    const saved = this.commitAndNotify();
    return { ok: true, message: `Da trang bi ${item.name}.`, profile: saved };
  }

  public buyConsumable(itemId: string): AuthActionResult {
    const item = getConsumableById(itemId);
    if (!item) {
      return { ok: false, message: 'Khong tim thay do an / nuoc uong.' };
    }
    const profile = this.getMutableActiveProfile();
    const maxStamina = computeEffectiveStats(profile).maxStamina;
    if (profile.currentStamina >= maxStamina) {
      return { ok: false, message: 'The luc cua ban dang day 100%.' };
    }
    if (profile.coins < item.price) {
      return { ok: false, message: 'Khong du xu de mua vat pham hoi luc.' };
    }

    profile.coins = Math.max(0, profile.coins - item.price);
    const before = profile.currentStamina;
    profile.currentStamina = item.fullRestore
      ? maxStamina
      : Math.min(maxStamina, Math.round(profile.currentStamina + item.staminaRestore));
    const gained = profile.currentStamina - before;
    const saved = this.commitAndNotify();
    return {
      ok: true,
      message: `Da dung ${item.name}: +${gained} TL (${profile.currentStamina}/${maxStamina}).`,
      profile: saved,
    };
  }

  public saveStamina(stamina: number): void {
    const profile = this.getMutableActiveProfile();
    const maxStamina = computeEffectiveStats(profile).maxStamina;
    profile.currentStamina = Math.max(8, Math.min(maxStamina, Math.round(stamina)));
    this.commitAndNotify();
  }

  public upgradeStat(stat: UpgradeStatKey): AuthActionResult {
    const profile = this.getMutableActiveProfile();
    const curLv = profile.upgrades[stat];
    if (curLv >= MAX_UPGRADE_LEVEL) {
      return { ok: false, message: 'Chi so da dat cap toi da.' };
    }
    const cost = getUpgradeCost(stat, curLv);
    if (profile.coins < cost) {
      return { ok: false, message: 'Khong du tien de nang cap.' };
    }

    profile.coins = Math.max(0, profile.coins - cost);
    profile.upgrades[stat] = curLv + 1;
    if (stat === 'stamina') {
      const nextMax = computeEffectiveStats(profile).maxStamina;
      profile.currentStamina = Math.min(nextMax, profile.currentStamina + 6);
    }
    const saved = this.commitAndNotify();
    return { ok: true, message: `Da nang cap len Cap ${curLv + 1}.`, profile: saved };
  }

  public placeMatchBet(entryFee: number): AuthActionResult {
    if (entryFee <= 0) {
      return { ok: true, message: 'Tran mien phi.', profile: this.getCurrentProfile() };
    }
    const profile = this.getMutableActiveProfile();
    if (profile.coins < entryFee) {
      return { ok: false, message: 'Khong du tien dat cuoc cho hang phong nay.' };
    }
    profile.coins = Math.max(0, profile.coins - entryFee);
    const saved = this.commitAndNotify();
    return { ok: true, message: `Da dat cuoc ${entryFee}.`, profile: saved };
  }

  public settleMatchResult(result: Omit<MatchResultSummary, 'netCoins'>): MatchResultSummary {
    const profile = this.getMutableActiveProfile();
    const maxStamina = computeEffectiveStats(profile).maxStamina;
    let netCoins = 0;

    if (result.mode === 'match') {
      profile.currentStamina = Math.max(8, Math.min(maxStamina, Math.round(result.endingStamina)));
      profile.record.totalMatches += 1;
      if (result.playerWon) {
        profile.record.wins += 1;
        profile.record.winStreak += 1;
        if (profile.record.winStreak > profile.record.bestStreak) {
          profile.record.bestStreak = profile.record.winStreak;
        }
        profile.coins += Math.max(0, result.rewardCoins);
        netCoins = result.rewardCoins - result.entryFee;
      } else {
        profile.record.losses += 1;
        profile.record.winStreak = 0;
        netCoins = -result.entryFee;
      }
      this.commitAndNotify();
    }

    return {
      ...result,
      netCoins,
    };
  }

  public claimReliefCoins(): AuthActionResult {
    const profile = this.getMutableActiveProfile();
    if (profile.coins >= RELIEF_COINS_THRESHOLD) {
      return { ok: false, message: `Chi nhan tro cap khi so du duoi ${RELIEF_COINS_THRESHOLD}.` };
    }
    profile.coins += RELIEF_COINS_AMOUNT;
    const saved = this.commitAndNotify();
    return {
      ok: true,
      message: `Da nhan tro cap tap luyen +${RELIEF_COINS_AMOUNT} xu.`,
      profile: saved,
    };
  }
}
