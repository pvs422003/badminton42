import { AIDifficulty, GameMode } from '../game/constants';

export type UpgradeStatKey = 'stamina' | 'speed' | 'power' | 'accuracy' | 'reflex';

export type UpgradeLevels = Record<UpgradeStatKey, number>;

export type RacketCategory = 'attack' | 'allround' | 'speed' | 'control' | 'legend';

export type RacketFrameShape = 'isometric' | 'oval' | 'compact' | 'aero' | 'box' | 'sword';

export type ShaftStiffness = 'mem' | 'trung_binh' | 'cung' | 'sieu_cung';

export interface RacketStatsBonus {
  power: number;
  swingSpeed: number;
  control: number;
  staminaEfficiency: number;
}

export interface RacketSpec {
  id: string;
  name: string;
  series: string;
  category: RacketCategory;
  frameShape: RacketFrameShape;
  stiffness: ShaftStiffness;
  balanceLabel: string;
  weightLabel: string;
  price: number;
  description: string;
  frameColor: string;
  frameAccent: string;
  shaftColor: string;
  stringColor: string;
  defaultGripColor: string;
  stats: RacketStatsBonus;
}

export type GearSlot = 'shirt' | 'shorts' | 'shoes' | 'headband' | 'wristband' | 'grip';

export type ShirtPattern =
  | 'diagonal'
  | 'vertical'
  | 'chevron'
  | 'honeycomb'
  | 'gradient'
  | 'lightning'
  | 'solid_trim';

export interface GearItem {
  id: string;
  slot: GearSlot;
  name: string;
  price: number;
  primaryColor: string;
  accentColor: string;
  soleColor?: string;
  pattern?: ShirtPattern;
  hidden?: boolean;
  description: string;
}

export interface EquippedGear {
  shirt: string;
  shorts: string;
  shoes: string;
  headband: string;
  wristband: string;
  grip: string;
}

export interface ConsumableItem {
  id: string;
  category: 'drink' | 'food';
  name: string;
  price: number;
  staminaRestore: number;
  fullRestore?: boolean;
  accentColor: string;
  description: string;
}

export interface PlayerRecord {
  wins: number;
  losses: number;
  winStreak: number;
  bestStreak: number;
  totalMatches: number;
}

export interface UserProfile {
  id: string;
  username: string;
  displayName: string;
  isGuest: boolean;
  coins: number;
  currentStamina: number;
  record: PlayerRecord;
  ownedRackets: string[];
  equippedRacketId: string;
  ownedGear: string[];
  equippedGear: EquippedGear;
  upgrades: UpgradeLevels;
  createdAt: number;
  updatedAt: number;
}

export interface EffectivePlayerStats {
  maxStamina: number;
  staminaRegenMult: number;
  staminaCostMult: number;
  moveSpeed: number;
  moveAccel: number;
  moveDecel: number;
  powerRangeBonus: number;
  jumpVelocity: number;
  dispersionMult: number;
  perfectWindowBonus: number;
  reachRadiusXZ: number;
  inputBufferSec: number;
  chargeSpeedMult: number;
}

export interface MatchTier {
  id: string;
  name: string;
  subtitle: string;
  entryFee: number;
  rewardCoins: number;
  multiplierLabel: string;
  difficulty: AIDifficulty;
  pointsToWin: number;
  aiSpeedBoost: number;
  accentColor: string;
}

export interface PracticeConfig {
  aiReturnEnabled: boolean;
  difficulty: AIDifficulty;
  fastStaminaRegen: boolean;
}

export type MultiplayerRole = 'host' | 'guest';

export interface MatchStartConfig {
  mode: GameMode;
  difficulty: AIDifficulty;
  pointsToWin: number;
  aiSpeedBoost: number;
  tierId?: string;
  tierName?: string;
  entryFee: number;
  rewardCoins: number;
  practiceAiReturn: boolean;
  practiceFastStamina: boolean;
  isMultiplayer?: boolean;
  multiplayerRole?: MultiplayerRole;
  roomCode?: string;
  opponentName?: string;
}

export interface MatchResultSummary {
  mode: GameMode;
  playerWon: boolean;
  playerScore: number;
  aiScore: number;
  tierId?: string;
  tierName?: string;
  entryFee: number;
  rewardCoins: number;
  netCoins: number;
  endingStamina: number;
  isMultiplayer?: boolean;
  opponentName?: string;
}
