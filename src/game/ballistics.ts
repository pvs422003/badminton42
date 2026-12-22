import { COURT, PHYSICS, STAMINA, ShotType, Side, TimingGrade } from './constants';
import {
  LandingPoint3,
  ShuttleState,
  createShuttleState,
  getNetHeight,
  predictLanding,
} from './physics';

export interface ShotSolveInput {
  originX: number;
  originY: number;
  originZ: number;
  targetX: number;
  targetZ: number;
  shotType: ShotType;
  hitter: Side;
  powerRatio: number;
  stamina: number;
  collectPath?: boolean;
}

export interface ShotSolveResult {
  vx: number;
  vy: number;
  vz: number;
  speed: number;
  speedKmh: number;
  launchAngle: number;
  actualTargetX: number;
  actualTargetZ: number;
  landTime: number;
  netBlocked: boolean;
  netHitX: number;
  netHitY: number;
  netClearance: number;
  dispersionRadius: number;
  path: LandingPoint3[];
}

interface LaunchEval {
  landX: number;
  landZ: number;
  horizDist: number;
  timeToLand: number;
  yAtNet: number;
  xAtNet: number;
  crossedNet: boolean;
}

const MIN_SPEED = 2.5;
const MAX_SPEED = 118.0;

export function computeStaminaReachFactor(stamina: number): number {
  if (stamina >= STAMINA.LOW_THRESHOLD) {
    return 1.0;
  }
  const t = Math.max(0, stamina / STAMINA.LOW_THRESHOLD);
  return 0.72 + 0.28 * t;
}

export function computeDispersionRadius(
  stamina: number,
  shotType: ShotType,
  reachStretchRatio: number,
  dispersionMult = 1.0,
  maxStamina: number = STAMINA.MAX
): number {
  const base =
    shotType === 'serve'
      ? 0.08
      : shotType === 'drop'
        ? 0.14
        : shotType === 'smash'
          ? 0.2
          : 0.16;

  const lowThreshold = STAMINA.LOW_THRESHOLD * (maxStamina / STAMINA.MAX);
  const staminaPenalty =
    stamina < lowThreshold
      ? (1 - Math.max(0, stamina) / Math.max(1, lowThreshold)) * 0.34
      : 0;

  const stretchPenalty = Math.max(0, reachStretchRatio - 0.55) * 0.32;
  return Math.max(0.05, (base + staminaPenalty + stretchPenalty) * dispersionMult);
}

export function applyDispersionToTarget(
  targetX: number,
  targetZ: number,
  dispersionRadius: number,
  timingGrade: TimingGrade,
  rngSeed?: number
): { x: number; z: number } {
  if (timingGrade === 'perfect') {
    return { x: targetX, z: targetZ };
  }

  const r = rngSeed !== undefined ? rngSeed : Math.random();
  const angle = r * Math.PI * 2;
  const mag = dispersionRadius * (timingGrade === 'early' ? 0.82 : 0.92);

  return {
    x: targetX + Math.cos(angle) * mag,
    z: targetZ + Math.sin(angle) * mag,
  };
}

function evaluateNoNetLaunch(
  originX: number,
  originY: number,
  originZ: number,
  speed: number,
  pitchRad: number,
  dirX: number,
  dirZ: number,
  hitter: Side
): LaunchEval {
  const state: ShuttleState = createShuttleState(originX, originY, originZ, hitter);
  const cosP = Math.cos(pitchRad);
  state.vx = speed * cosP * dirX;
  state.vy = speed * Math.sin(pitchRad);
  state.vz = speed * cosP * dirZ;
  state.active = true;

  const pred = predictLanding(state, false, 4, false, PHYSICS.MAX_SIM_STEPS);
  const horizDist = Math.hypot(pred.x - originX, pred.z - originZ);

  return {
    landX: pred.x,
    landZ: pred.z,
    horizDist,
    timeToLand: pred.timeToLand,
    yAtNet: pred.yAtNet,
    xAtNet: pred.xAtNet,
    crossedNet: pred.crossedNet,
  };
}

function solveSpeedForPitch(
  originX: number,
  originY: number,
  originZ: number,
  desiredDist: number,
  pitchRad: number,
  dirX: number,
  dirZ: number,
  hitter: Side,
  iterations = 15
): { speed: number; evalRes: LaunchEval } {
  let lo = MIN_SPEED;
  let hi = MAX_SPEED;
  let bestSpeed = 24;
  let bestEval = evaluateNoNetLaunch(originX, originY, originZ, bestSpeed, pitchRad, dirX, dirZ, hitter);

  for (let i = 0; i < iterations; i++) {
    const mid = 0.5 * (lo + hi);
    const ev = evaluateNoNetLaunch(originX, originY, originZ, mid, pitchRad, dirX, dirZ, hitter);
    bestSpeed = mid;
    bestEval = ev;

    if (ev.horizDist < desiredDist) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  return { speed: bestSpeed, evalRes: bestEval };
}

function solveMinimumClearingPitch(
  originX: number,
  originY: number,
  originZ: number,
  desiredDist: number,
  dirX: number,
  dirZ: number,
  hitter: Side,
  minPitch: number,
  maxPitch: number,
  requiredClearance: number
): { pitch: number; speed: number; evalRes: LaunchEval; cleared: boolean } {
  const lowCheck = solveSpeedForPitch(originX, originY, originZ, desiredDist, minPitch, dirX, dirZ, hitter, 13);
  const netHLow = getNetHeight(lowCheck.evalRes.xAtNet);
  if (lowCheck.evalRes.crossedNet && lowCheck.evalRes.yAtNet >= netHLow + requiredClearance) {
    return { pitch: minPitch, speed: lowCheck.speed, evalRes: lowCheck.evalRes, cleared: true };
  }

  const highCheck = solveSpeedForPitch(originX, originY, originZ, desiredDist, maxPitch, dirX, dirZ, hitter, 13);
  const netHHigh = getNetHeight(highCheck.evalRes.xAtNet);
  if (!highCheck.evalRes.crossedNet || highCheck.evalRes.yAtNet < netHHigh + requiredClearance) {
    return { pitch: maxPitch, speed: highCheck.speed, evalRes: highCheck.evalRes, cleared: false };
  }

  let lo = minPitch;
  let hi = maxPitch;
  let bestPitch = maxPitch;

  for (let i = 0; i < 10; i++) {
    const mid = 0.5 * (lo + hi);
    const sol = solveSpeedForPitch(originX, originY, originZ, desiredDist, mid, dirX, dirZ, hitter, 12);
    const netH = getNetHeight(sol.evalRes.xAtNet);
    if (sol.evalRes.crossedNet && sol.evalRes.yAtNet >= netH + requiredClearance) {
      bestPitch = mid;
      hi = mid;
    } else {
      lo = mid;
    }
  }

  const refined = solveSpeedForPitch(originX, originY, originZ, desiredDist, bestPitch, dirX, dirZ, hitter, 15);
  return { pitch: bestPitch, speed: refined.speed, evalRes: refined.evalRes, cleared: true };
}

function finalizeShot(
  input: ShotSolveInput,
  speed: number,
  pitch: number,
  dirX: number,
  dirZ: number,
  netBlocked: boolean,
  blockedHitX: number,
  blockedHitY: number
): ShotSolveResult {
  const cosP = Math.cos(pitch);
  const vx = speed * cosP * dirX;
  const vy = speed * Math.sin(pitch);
  const vz = speed * cosP * dirZ;

  const verifyState = createShuttleState(input.originX, input.originY, input.originZ, input.hitter);
  verifyState.vx = vx;
  verifyState.vy = vy;
  verifyState.vz = vz;
  verifyState.active = true;

  const pred = predictLanding(verifyState, Boolean(input.collectPath), 3, true, PHYSICS.MAX_SIM_STEPS);
  const netH = getNetHeight(pred.xAtNet);
  const clearance = pred.yAtNet >= 0 ? pred.yAtNet - netH : -1;

  return {
    vx,
    vy,
    vz,
    speed,
    speedKmh: Math.round(speed * 3.6),
    launchAngle: pitch,
    actualTargetX: pred.x,
    actualTargetZ: pred.z,
    landTime: pred.timeToLand,
    netBlocked: netBlocked || (pred.hitNet && pred.netEvent !== 'cord_over'),
    netHitX: netBlocked ? blockedHitX : pred.netHitX,
    netHitY: netBlocked ? blockedHitY : pred.netHitY,
    netClearance: clearance,
    dispersionRadius: computeDispersionRadius(input.stamina, input.shotType, 0.35),
    path: pred.path,
  };
}

export function solveShotVelocity(input: ShotSolveInput): ShotSolveResult {
  const { originX, originY, originZ, targetX, targetZ, shotType, hitter, powerRatio } = input;
  const dx = targetX - originX;
  const dz = targetZ - originZ;
  const horizDist = Math.max(0.35, Math.hypot(dx, dz));
  const dirX = dx / horizDist;
  const dirZ = dz / horizDist;

  if (shotType === 'clear') {
    const lowOriginBoost = originY < 1.35 ? 0.16 : 0;
    const basePitch = Math.min(1.06, 0.62 + powerRatio * 0.24 + lowOriginBoost);
    const solved = solveMinimumClearingPitch(
      originX,
      originY,
      originZ,
      horizDist,
      dirX,
      dirZ,
      hitter,
      basePitch,
      1.18,
      0.42
    );
    return finalizeShot(input, solved.speed, solved.pitch, dirX, dirZ, false, 0, 0);
  }

  if (shotType === 'serve') {
    const isDeepServe = Math.abs(targetZ) > 4.2;
    const minPitch = isDeepServe ? 0.66 : 0.28;
    const maxPitch = isDeepServe ? 1.12 : 0.88;
    const requiredClearance = isDeepServe ? 0.95 : 0.16;
    const solved = solveMinimumClearingPitch(
      originX,
      originY,
      originZ,
      horizDist,
      dirX,
      dirZ,
      hitter,
      minPitch,
      maxPitch,
      requiredClearance
    );
    return finalizeShot(input, solved.speed, solved.pitch, dirX, dirZ, false, 0, 0);
  }

  if (shotType === 'drop') {
    const minPitch = originY > 1.85 ? -0.14 : 0.08;
    const maxPitch = 0.92;
    const solved = solveMinimumClearingPitch(
      originX,
      originY,
      originZ,
      horizDist,
      dirX,
      dirZ,
      hitter,
      minPitch,
      maxPitch,
      0.12
    );
    return finalizeShot(input, solved.speed, solved.pitch, dirX, dirZ, false, 0, 0);
  }

  if (shotType === 'drive') {
    const minPitch = -0.08;
    const maxPitch = 0.45;
    const solved = solveMinimumClearingPitch(
      originX,
      originY,
      originZ,
      horizDist,
      dirX,
      dirZ,
      hitter,
      minPitch,
      maxPitch,
      0.11
    );
    return finalizeShot(input, solved.speed, solved.pitch, dirX, dirZ, false, 0, 0);
  }

  const maxSteepPitch = originY >= 2.55 ? -0.46 : originY >= 2.25 ? -0.38 : -0.34;
  const maxSmashPitch = originY >= 2.45 ? 0.01 : originY >= 1.9 ? 0.04 : 0.14;
  const smashAttempt = solveMinimumClearingPitch(
    originX,
    originY,
    originZ,
    horizDist,
    dirX,
    dirZ,
    hitter,
    maxSteepPitch,
    maxSmashPitch,
    0.075
  );

  if (smashAttempt.cleared) {
    return finalizeShot(input, smashAttempt.speed, smashAttempt.pitch, dirX, dirZ, false, 0, 0);
  }

  const blockedHitX = smashAttempt.evalRes.xAtNet;
  const blockedHitY = Math.max(0.25, Math.min(getNetHeight(blockedHitX), smashAttempt.evalRes.yAtNet));
  const oppSign = hitter === 'player' ? -1 : 1;

  let safeZ = targetZ;
  let chosenPitch = maxSmashPitch;
  let chosenSpeed = smashAttempt.speed;
  let chosenDirX = dirX;
  let chosenDirZ = dirZ;

  for (let step = 1; step <= 14; step++) {
    const candidateZ = targetZ + oppSign * step * 0.32;
    if (Math.abs(candidateZ) > COURT.HALF_LENGTH - 0.15) {
      break;
    }
    const cdx = targetX - originX;
    const cdz = candidateZ - originZ;
    const cDist = Math.max(0.4, Math.hypot(cdx, cdz));
    const cDirX = cdx / cDist;
    const cDirZ = cdz / cDist;

    const retry = solveMinimumClearingPitch(
      originX,
      originY,
      originZ,
      cDist,
      cDirX,
      cDirZ,
      hitter,
      maxSteepPitch,
      maxSmashPitch,
      0.075
    );
    if (retry.cleared) {
      safeZ = candidateZ;
      chosenPitch = retry.pitch;
      chosenSpeed = retry.speed;
      chosenDirX = cDirX;
      chosenDirZ = cDirZ;
      break;
    }
  }

  const adjustedInput: ShotSolveInput = {
    ...input,
    targetZ: safeZ,
  };

  return finalizeShot(
    adjustedInput,
    chosenSpeed,
    chosenPitch,
    chosenDirX,
    chosenDirZ,
    true,
    blockedHitX,
    blockedHitY
  );
}
