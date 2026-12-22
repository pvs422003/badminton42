import { MatchTier, PracticeConfig } from './types';

export const STARTING_COINS = 2500;
export const RELIEF_COINS_THRESHOLD = 200;
export const RELIEF_COINS_AMOUNT = 500;

export const MATCH_TIERS: MatchTier[] = [
  {
    id: 'tier-friendly',
    name: 'GIAO HUU',
    subtitle: 'Khoi dong nhe nhang - AI De',
    entryFee: 200,
    rewardCoins: 400,
    multiplierLabel: 'x2.0',
    difficulty: 'easy',
    pointsToWin: 7,
    aiSpeedBoost: 0.96,
    accentColor: '#4ade80',
  },
  {
    id: 'tier-club',
    name: 'PHONG TRAO',
    subtitle: 'Cau lac bo dia phuong - AI Vua',
    entryFee: 500,
    rewardCoins: 1050,
    multiplierLabel: 'x2.1',
    difficulty: 'medium',
    pointsToWin: 11,
    aiSpeedBoost: 1.0,
    accentColor: '#38bdf8',
  },
  {
    id: 'tier-city',
    name: 'THANH PHO',
    subtitle: 'Giai dau cap thanh pho - AI Vua+',
    entryFee: 1500,
    rewardCoins: 3300,
    multiplierLabel: 'x2.2',
    difficulty: 'medium',
    pointsToWin: 15,
    aiSpeedBoost: 1.06,
    accentColor: '#a78bfa',
  },
  {
    id: 'tier-national',
    name: 'QUOC GIA',
    subtitle: 'Dau truong chuyen nghiep - AI Kho',
    entryFee: 4000,
    rewardCoins: 9200,
    multiplierLabel: 'x2.3',
    difficulty: 'hard',
    pointsToWin: 21,
    aiSpeedBoost: 1.08,
    accentColor: '#f97316',
  },
  {
    id: 'tier-legend',
    name: 'HUYEN THOAI',
    subtitle: 'Dinh cao the gioi - AI Sieu Kho',
    entryFee: 10000,
    rewardCoins: 25000,
    multiplierLabel: 'x2.5',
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
