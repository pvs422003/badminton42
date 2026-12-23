import { MatchTier, PracticeConfig } from './types';

export const STARTING_COINS = 600;
export const RELIEF_COINS_THRESHOLD = 50;
export const RELIEF_COINS_AMOUNT = 120;

export const MATCH_TIERS: MatchTier[] = [
  {
    id: 'tier-friendly',
    name: 'GIAO HUU',
    subtitle: 'Khoi dong nhe nhang - AI De',
    entryFee: 50,
    rewardCoins: 95,
    multiplierLabel: 'x1.9',
    difficulty: 'easy',
    pointsToWin: 7,
    aiSpeedBoost: 0.96,
    accentColor: '#4ade80',
  },
  {
    id: 'tier-club',
    name: 'PHONG TRAO',
    subtitle: 'Cau lac bo dia phuong - AI Vua',
    entryFee: 120,
    rewardCoins: 230,
    multiplierLabel: 'x1.92',
    difficulty: 'medium',
    pointsToWin: 11,
    aiSpeedBoost: 1.0,
    accentColor: '#38bdf8',
  },
  {
    id: 'tier-city',
    name: 'THANH PHO',
    subtitle: 'Giai dau cap thanh pho - AI Vua+',
    entryFee: 300,
    rewardCoins: 585,
    multiplierLabel: 'x1.95',
    difficulty: 'medium',
    pointsToWin: 15,
    aiSpeedBoost: 1.06,
    accentColor: '#a78bfa',
  },
  {
    id: 'tier-national',
    name: 'QUOC GIA',
    subtitle: 'Dau truong chuyen nghiep - AI Kho',
    entryFee: 750,
    rewardCoins: 1500,
    multiplierLabel: 'x2.0',
    difficulty: 'hard',
    pointsToWin: 21,
    aiSpeedBoost: 1.08,
    accentColor: '#f97316',
  },
  {
    id: 'tier-legend',
    name: 'HUYEN THOAI',
    subtitle: 'Dinh cao the gioi - AI Sieu Kho',
    entryFee: 1800,
    rewardCoins: 3780,
    multiplierLabel: 'x2.1',
    difficulty: 'hard',
    pointsToWin: 21,
    aiSpeedBoost: 1.16,
    accentColor: '#facc15',
  },
];

export const DEFAULT_PRACTICE_CONFIG: PracticeConfig = {
  aiReturnEnabled: true,
  difficulty: 'easy',
  fastStaminaRegen: true,
};

export function getMatchTierById(id: string): MatchTier | undefined {
  return MATCH_TIERS.find((t) => t.id === id);
}
