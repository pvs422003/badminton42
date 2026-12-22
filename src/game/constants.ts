export type Side = 'player' | 'ai';
export type ShotType = 'clear' | 'drop' | 'smash' | 'drive' | 'serve';
export type AIDifficulty = 'easy' | 'medium' | 'hard';
export type GameMode = 'match' | 'practice';
export type TimingGrade = 'early' | 'perfect' | 'late';

export const COURT = {
  LENGTH: 13.4,
  HALF_LENGTH: 6.7,
  DOUBLES_WIDTH: 6.1,
  DOUBLES_HALF_WIDTH: 3.05,
  SINGLES_WIDTH: 5.18,
  SINGLES_HALF_WIDTH: 2.59,
  SHORT_SERVICE_LINE: 1.98,
  DOUBLES_LONG_SERVICE_LINE: 5.94,
  LINE_WIDTH: 0.04,
  NET_POST_HEIGHT: 1.55,
  NET_CENTER_HEIGHT: 1.524,
  NET_TAPE_HEIGHT: 0.075,
  NET_MESH_HEIGHT: 0.76,
  POST_RADIUS: 0.025,
  OUT_MARGIN_X: 1.35,
  OUT_MARGIN_Z: 1.45,
} as const;

export const PHYSICS = {
  FIXED_DT: 1 / 120,
  MAX_FRAME_DT: 0.05,
  GRAVITY: 9.81,
  SHUTTLE_VT: 6.8,
  DRAG_COEFF: 9.81 / (6.8 * 6.8),
  SHUTTLE_FLOOR_Y: 0.04,
  SHUTTLE_RADIUS: 0.032,
  NET_CORD_UPPER_MARGIN: 0.038,
  NET_CORD_LOWER_MARGIN: 0.075,
  MAX_SIM_STEPS: 600,
} as const;

export const PLAYER_PARAMS = {
  HEIGHT: 1.75,
  BASE_MAX_SPEED: 5.75,
  LOW_STAMINA_SPEED_MULT: 0.78,
  ACCEL: 28.0,
  DECEL: 24.0,
  REACH_RADIUS_XZ: 1.48,
  REACH_MIN_Y: 0.16,
  REACH_MAX_Y: 2.85,
  JUMP_SMASH_MIN_SHUTTLE_Y: 1.75,
  JUMP_SMASH_APEX_BOOST: 0.68,
  JUMP_BASE_VELOCITY: 5.05,
  JUMP_GRAVITY: 13.8,
  JUMP_LAND_COOLDOWN: 0.22,
  JUMP_AIR_REACH_BONUS_Y: 0.95,
  INPUT_BUFFER_SEC: 0.155,
  HOME_Z_PLAYER: 3.55,
  HOME_Z_AI: -3.45,
} as const;

export const STAMINA = {
  MAX: 100,
  LOW_THRESHOLD: 25,
  JUMP_SMASH_LOCK: 18,
  JUMP_COST: 9.0,
  REGEN_IDLE_PER_SEC: 9.5,
  REGEN_WALK_PER_SEC: 4.2,
  REGEN_BETWEEN_POINTS: 28,
  SPRINT_DRAIN_PER_SEC: 7.2,
  LUNGE_COST: 6.5,
  CLEAR_BASE_COST: 4.5,
  CLEAR_POWER_COST: 6.5,
  DROP_COST: 3.2,
  DRIVE_COST: 7.5,
  SMASH_BASE_COST: 16.0,
  SMASH_POWER_COST: 11.5,
} as const;

export const MATCH_RULES = {
  POINTS_TO_WIN: 21,
  WIN_BY: 2,
  MAX_POINTS: 30,
  POINT_RESET_DELAY: 1.45,
} as const;

export interface AIPreset {
  label: string;
  reactionDelaySec: number;
  predictionErrorM: number;
  moveSpeedMult: number;
  aimErrorM: number;
  smashChance: number;
  dropChance: number;
  outLeaveAccuracy: number;
  recoverySpeedMult: number;
}

export const AI_PRESETS: Record<AIDifficulty, AIPreset> = {
  easy: {
    label: 'DE',
    reactionDelaySec: 0.24,
    predictionErrorM: 0.55,
    moveSpeedMult: 0.76,
    aimErrorM: 0.44,
    smashChance: 0.26,
    dropChance: 0.28,
    outLeaveAccuracy: 0.55,
    recoverySpeedMult: 0.72,
  },
  medium: {
    label: 'VUA',
    reactionDelaySec: 0.13,
    predictionErrorM: 0.26,
    moveSpeedMult: 0.91,
    aimErrorM: 0.24,
    smashChance: 0.52,
    dropChance: 0.36,
    outLeaveAccuracy: 0.8,
    recoverySpeedMult: 0.88,
  },
  hard: {
    label: 'KHO',
    reactionDelaySec: 0.055,
    predictionErrorM: 0.1,
    moveSpeedMult: 1.04,
    aimErrorM: 0.11,
    smashChance: 0.74,
    dropChance: 0.44,
    outLeaveAccuracy: 0.94,
    recoverySpeedMult: 1.0,
  },
};
