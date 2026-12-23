import { DEFAULT_EQUIPPED_GEAR, GEAR_CATALOG, STARTER_OWNED_GEAR } from '../data/gear';
import { RACKET_CATALOG, STARTER_RACKET_ID } from '../data/rackets';
import { STARTING_COINS } from '../data/matches';
import { DEFAULT_UPGRADES, MAX_UPGRADE_LEVEL, computeEffectiveStats } from '../data/upgrades';
import { EquippedGear, PlayerRecord, UpgradeLevels, UserProfile } from '../data/types';

export const STORAGE_SCHEMA_VERSION = 1;
const STORAGE_KEY = 'pro_badminton_3d_db_v1';

export interface StoredAccountRecord {
  id: string;
  username: string;
  passwordHash: string;
  salt: string;
  profile: UserProfile;
}

export interface PersistedDatabase {
  schemaVersion: number;
  activeSessionUserId: string | null;
  accounts: Record<string, StoredAccountRecord>;
  guestProfile: UserProfile | null;
}

export interface StoragePort {
  loadDatabase(): PersistedDatabase;
  saveDatabase(db: PersistedDatabase): void;
  clearDatabase(): void;
}

function createEmptyDatabase(): PersistedDatabase {
  return {
    schemaVersion: STORAGE_SCHEMA_VERSION,
    activeSessionUserId: null,
    accounts: {},
    guestProfile: null,
  };
}

function clampLevel(val: unknown): number {
  const n = typeof val === 'number' && Number.isFinite(val) ? Math.floor(val) : 1;
  return Math.max(1, Math.min(MAX_UPGRADE_LEVEL, n));
}

function sanitizeUpgrades(raw: unknown): UpgradeLevels {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Partial<UpgradeLevels>;
  return {
    stamina: clampLevel(src.stamina ?? DEFAULT_UPGRADES.stamina),
    speed: clampLevel(src.speed ?? DEFAULT_UPGRADES.speed),
    power: clampLevel(src.power ?? DEFAULT_UPGRADES.power),
    accuracy: clampLevel(src.accuracy ?? DEFAULT_UPGRADES.accuracy),
    reflex: clampLevel(src.reflex ?? DEFAULT_UPGRADES.reflex),
  };
}

function sanitizeRecord(raw: unknown): PlayerRecord {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Partial<PlayerRecord>;
  const safeInt = (v: unknown): number =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0;
  return {
    wins: safeInt(src.wins),
    losses: safeInt(src.losses),
    winStreak: safeInt(src.winStreak),
    bestStreak: safeInt(src.bestStreak),
    totalMatches: safeInt(src.totalMatches),
  };
}

function sanitizeGear(raw: unknown, ownedGear: string[]): EquippedGear {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Partial<EquippedGear>;
  const validGearIds = new Set(GEAR_CATALOG.map((g) => g.id));
  const ownedSet = new Set(ownedGear);

  const pick = (candidate: unknown, fallback: string): string => {
    if (typeof candidate === 'string' && validGearIds.has(candidate) && ownedSet.has(candidate)) {
      return candidate;
    }
    return fallback;
  };

  return {
    shirt: pick(src.shirt, DEFAULT_EQUIPPED_GEAR.shirt),
    shorts: pick(src.shorts, DEFAULT_EQUIPPED_GEAR.shorts),
    shoes: pick(src.shoes, DEFAULT_EQUIPPED_GEAR.shoes),
    headband: pick(src.headband, DEFAULT_EQUIPPED_GEAR.headband),
    wristband: pick(src.wristband, DEFAULT_EQUIPPED_GEAR.wristband),
    grip: pick(src.grip, DEFAULT_EQUIPPED_GEAR.grip),
  };
}

export function sanitizeUserProfile(raw: unknown, fallbackId: string, isGuest: boolean): UserProfile {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Partial<UserProfile>;
  const validRackets = new Set(RACKET_CATALOG.map((r) => r.id));
  const validGear = new Set(GEAR_CATALOG.map((g) => g.id));

  const ownedRacketsSet = new Set<string>([STARTER_RACKET_ID]);
  if (Array.isArray(src.ownedRackets)) {
    for (const id of src.ownedRackets) {
      if (typeof id === 'string' && validRackets.has(id)) {
        ownedRacketsSet.add(id);
      }
    }
  }
  const ownedRackets = Array.from(ownedRacketsSet);
  const equippedRacketId =
    typeof src.equippedRacketId === 'string' && ownedRacketsSet.has(src.equippedRacketId)
      ? src.equippedRacketId
      : STARTER_RACKET_ID;

  const ownedGearSet = new Set<string>(STARTER_OWNED_GEAR);
  if (Array.isArray(src.ownedGear)) {
    for (const id of src.ownedGear) {
      if (typeof id === 'string' && validGear.has(id)) {
        ownedGearSet.add(id);
      }
    }
  }
  const ownedGear = Array.from(ownedGearSet);

  const coins =
    typeof src.coins === 'number' && Number.isFinite(src.coins)
      ? Math.max(0, Math.floor(src.coins))
      : STARTING_COINS;

  const upgrades = sanitizeUpgrades(src.upgrades);
  const maxStamina = computeEffectiveStats({ upgrades, equippedRacketId }).maxStamina;
  const currentStamina =
    typeof src.currentStamina === 'number' && Number.isFinite(src.currentStamina)
      ? Math.max(8, Math.min(maxStamina, Math.round(src.currentStamina)))
      : maxStamina;

  const now = Date.now();
  return {
    id: typeof src.id === 'string' && src.id.length > 0 ? src.id : fallbackId,
    username: typeof src.username === 'string' && src.username.length > 0 ? src.username : isGuest ? 'khach' : 'player',
    displayName:
      typeof src.displayName === 'string' && src.displayName.trim().length > 0
        ? src.displayName.trim().slice(0, 20)
        : isGuest
          ? 'Khach'
          : 'Tay Vot',
    isGuest,
    coins,
    currentStamina,
    record: sanitizeRecord(src.record),
    ownedRackets,
    equippedRacketId,
    ownedGear,
    equippedGear: sanitizeGear(src.equippedGear, ownedGear),
    upgrades,
    createdAt: typeof src.createdAt === 'number' && Number.isFinite(src.createdAt) ? src.createdAt : now,
    updatedAt: typeof src.updatedAt === 'number' && Number.isFinite(src.updatedAt) ? src.updatedAt : now,
  };
}

function migrateAndValidateDatabase(raw: unknown): PersistedDatabase {
  if (!raw || typeof raw !== 'object') {
    return createEmptyDatabase();
  }

  const parsed = raw as Partial<PersistedDatabase>;
  const db = createEmptyDatabase();

  if (parsed.accounts && typeof parsed.accounts === 'object') {
    for (const [key, acc] of Object.entries(parsed.accounts)) {
      if (!acc || typeof acc !== 'object') continue;
      const a = acc as Partial<StoredAccountRecord>;
      if (
        typeof a.id !== 'string' ||
        typeof a.username !== 'string' ||
        typeof a.passwordHash !== 'string' ||
        typeof a.salt !== 'string'
      ) {
        continue;
      }
      db.accounts[key] = {
        id: a.id,
        username: a.username,
        passwordHash: a.passwordHash,
        salt: a.salt,
        profile: sanitizeUserProfile(a.profile, a.id, false),
      };
    }
  }

  if (parsed.guestProfile && typeof parsed.guestProfile === 'object') {
    db.guestProfile = sanitizeUserProfile(parsed.guestProfile, 'guest-local', true);
  }

  if (typeof parsed.activeSessionUserId === 'string') {
    const validSession =
      parsed.activeSessionUserId === 'guest-local'
        ? db.guestProfile !== null
        : Object.values(db.accounts).some((acc) => acc.id === parsed.activeSessionUserId);
    db.activeSessionUserId = validSession ? parsed.activeSessionUserId : null;
  }

  db.schemaVersion = STORAGE_SCHEMA_VERSION;
  return db;
}

export class LocalStorageService implements StoragePort {
  private memoryFallback: string | null = null;

  public loadDatabase(): PersistedDatabase {
    let rawStr: string | null = null;
    try {
      rawStr = window.localStorage.getItem(STORAGE_KEY);
    } catch {
      rawStr = this.memoryFallback;
    }

    if (!rawStr) {
      return createEmptyDatabase();
    }

    try {
      const parsed: unknown = JSON.parse(rawStr);
      return migrateAndValidateDatabase(parsed);
    } catch {
      return createEmptyDatabase();
    }
  }

  public saveDatabase(db: PersistedDatabase): void {
    const serialized = JSON.stringify({
      ...db,
      schemaVersion: STORAGE_SCHEMA_VERSION,
    });
    this.memoryFallback = serialized;
    try {
      window.localStorage.setItem(STORAGE_KEY, serialized);
    } catch {
      // Fallback already updated in memory
    }
  }

  public clearDatabase(): void {
    this.memoryFallback = null;
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }
}
