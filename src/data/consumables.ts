import { ConsumableItem } from './types';

export const CONSUMABLE_CATALOG: ConsumableItem[] = [
  {
    id: 'cons-water-cold',
    category: 'drink',
    name: 'Nuoc Loc Lanh',
    price: 60,
    staminaRestore: 18,
    accentColor: '#38bdf8',
    description: 'Bu nuoc nhanh giua cac tran dau, hoi +18 TL.',
  },
  {
    id: 'cons-banana',
    category: 'food',
    name: 'Chuoi Chin Tuoi',
    price: 95,
    staminaRestore: 28,
    accentColor: '#facc15',
    description: 'Bo sung kali chong chuot rut, hoi +28 TL.',
  },
  {
    id: 'cons-electrolyte',
    category: 'drink',
    name: 'Nuoc Dien Giai Iso',
    price: 145,
    staminaRestore: 42,
    accentColor: '#22d3ee',
    description: 'Bu khoang chat cho chuoi tran keo dai, hoi +42 TL.',
  },
  {
    id: 'cons-energy-bar',
    category: 'food',
    name: 'Thanh Yen Mach Nang Luong',
    price: 210,
    staminaRestore: 58,
    accentColor: '#f97316',
    description: 'Tinh bot hap thu nhanh cho cac pha Jump Smash, hoi +58 TL.',
  },
  {
    id: 'cons-athlete-meal',
    category: 'food',
    name: 'Bua An Van Dong Vien',
    price: 320,
    staminaRestore: 85,
    accentColor: '#4ade80',
    description: 'Uc ga, com gao lut va rau xanh phuc hoi sau, hoi +85 TL.',
  },
  {
    id: 'cons-pro-combo',
    category: 'drink',
    name: 'Combo Phuc Hoi Pro',
    price: 420,
    staminaRestore: 200,
    fullRestore: true,
    accentColor: '#a78bfa',
    description: 'Thuc don hoi phuc chuyen nghiep, nap day 100% the luc.',
  },
];

export function getConsumableById(id: string): ConsumableItem | undefined {
  return CONSUMABLE_CATALOG.find((c) => c.id === id);
}
