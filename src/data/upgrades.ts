import { PLAYER_PARAMS, STAMINA } from '../game/constants';
import { getRacketById } from './rackets';
import { EffectivePlayerStats, UpgradeLevels, UpgradeStatKey, UserProfile } from './types';

export const MAX_UPGRADE_LEVEL = 10;

export interface UpgradeStatDefinition {
  key: UpgradeStatKey;
  label: string;
  shortDesc: string;
  unitLabel: string;
  baseCost: number;
  formatValue: (level: number) => string;
}

export const DEFAULT_UPGRADES: UpgradeLevels = {
  stamina: 1,
  speed: 1,
  power: 1,
  accuracy: 1,
  reflex: 1,
};

export const UPGRADE_DEFINITIONS: UpgradeStatDefinition[] = [
  {
    key: 'stamina',
    label: 'SUC BEN',
    shortDesc: 'Tang gioi han TL toi da va toc do hoi TL.',
    unitLabel: 'TL',
    baseCost: 350,
    formatValue: (lv) => `${Math.round(STAMINA.MAX + (lv - 1) * 6)} TL (+${(lv - 1) * 6}% hoi)`,
  },
  {
    key: 'speed',
    label: 'TOC DO',
    shortDesc: 'Tang toc do chay va gia toc doi huong.',
    unitLabel: 'm/s',
    baseCost: 400,
    formatValue: (lv) => `${(PLAYER_PARAMS.BASE_MAX_SPEED + (lv - 1) * 0.16).toFixed(2)} m/s`,
  },
  {
    key: 'power',
    label: 'SUC MANH',
    shortDesc: 'Mo rong tam sau PHONG/SMASH va luc bat nhay.',
    unitLabel: 'Luc',
    baseCost: 450,
    formatValue: (lv) => `+${((lv - 1) * 0.08).toFixed(2)}m sau | Nhay ${(PLAYER_PARAMS.JUMP_BASE_VELOCITY + (lv - 1) * 0.11).toFixed(2)}`,
  },
  {
    key: 'accuracy',
    label: 'CHINH XAC',
    shortDesc: 'Giam vung sai so vong nham va noi vung diem ngot CHUAN.',
    unitLabel: 'Sai so',
    baseCost: 400,
    formatValue: (lv) => `-${Math.round((lv - 1) * 4.2)}% sai so`,
  },
  {
    key: 'reflex',
    label: 'PHAN XA',
    shortDesc: 'Tang tam voi vot va thoi gian dem nut danh.',
    unitLabel: 'Tam voi',
    baseCost: 380,
    formatValue: (lv) => `${(PLAYER_PARAMS.REACH_RADIUS_XZ + (lv - 1) * 0.028).toFixed(2)}m | Dem ${Math.round((PLAYER_PARAMS.INPUT_BUFFER_SEC + (lv - 1) * 0.009) * 1000)}ms`,
  },
];

export function getUpgradeCost(key: UpgradeStatKey, currentLevel: number): number {
  if (currentLevel >= MAX_UPGRADE_LEVEL) {
    return 0;
  }
  const def = UPGRADE_DEFINITIONS.find((d) => d.key === key);
  const base = def ? def.baseCost : 400;
  return Math.round((base * Math.pow(1.48, currentLevel - 1)) / 50) * 50;
}

export function computeEffectiveStats(profile: Pick<UserProfile, 'upgrades' | 'equippedRacketId'>): EffectivePlayerStats {
  const racket = getRacketById(profile.equippedRacketId);
  const u = profile.upgrades;

  const lvStamina = Math.max(1, Math.min(MAX_UPGRADE_LEVEL, u.stamina ?? 1)) - 1;
  const lvSpeed = Math.max(1, Math.min(MAX_UPGRADE_LEVEL, u.speed ?? 1)) - 1;
  const lvPower = Math.max(1, Math.min(MAX_UPGRADE_LEVEL, u.power ?? 1)) - 1;
  const lvAccuracy = Math.max(1, Math.min(MAX_UPGRADE_LEVEL, u.accuracy ?? 1)) - 1;
  const lvReflex = Math.max(1, Math.min(MAX_UPGRADE_LEVEL, u.reflex ?? 1)) - 1;

  const rPower = racket.stats.power / 50;
  const rSwing = racket.stats.swingSpeed / 50;
  const rControl = racket.stats.control / 50;
  const rStamina = racket.stats.staminaEfficiency / 50;

  const maxStamina = STAMINA.MAX + lvStamina * 6;
  const staminaRegenMult = 1 + lvStamina * 0.06 + rStamina * 0.14;
  const staminaCostMult = Math.max(0.72, 1 - lvStamina * 0.015 - rStamina * 0.14);

  const moveSpeed = PLAYER_PARAMS.BASE_MAX_SPEED + lvSpeed * 0.16;
  const moveAccel = PLAYER_PARAMS.ACCEL + lvSpeed * 1.15;
  const moveDecel = PLAYER_PARAMS.DECEL + lvSpeed * 0.9;

  const powerRangeBonus = lvPower * 0.08 + rPower * 0.34;
  const jumpVelocity = PLAYER_PARAMS.JUMP_BASE_VELOCITY + lvPower * 0.11 + rPower * 0.14;

  const dispersionMult = Math.max(0.46, 1 - lvAccuracy * 0.042 - rControl * 0.16);
  const perfectWindowBonus = lvAccuracy * 0.014 + rControl * 0.035;

  const reachRadiusXZ = PLAYER_PARAMS.REACH_RADIUS_XZ + lvReflex * 0.028;
  const inputBufferSec = PLAYER_PARAMS.INPUT_BUFFER_SEC + lvReflex * 0.009 + rSwing * 0.018;
  const chargeSpeedMult = 1 + lvReflex * 0.02 + rSwing * 0.28;

  return {
    maxStamina,
    staminaRegenMult,
    staminaCostMult,
    moveSpeed,
    moveAccel,
    moveDecel,
    powerRangeBonus,
    jumpVelocity,
    dispersionMult,
    perfectWindowBonus,
    reachRadiusXZ,
    inputBufferSec,
    chargeSpeedMult,
  };
}
