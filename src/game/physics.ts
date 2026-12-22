import { COURT, PHYSICS, Side } from './constants';

export type NetCollisionResult = 'none' | 'cord_over' | 'cord_back' | 'body_block';

export interface ShuttleState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  active: boolean;
  lastHitter: Side;
  netTouched: boolean;
  dirX: number;
  dirY: number;
  dirZ: number;
  dirVx: number;
  dirVy: number;
  dirVz: number;
}

export interface StepResult {
  hitFloor: boolean;
  netEvent: NetCollisionResult;
  netHitX: number;
  netHitY: number;
  crossedNet: boolean;
}

export interface LandingPoint3 {
  x: number;
  y: number;
  z: number;
}

export interface LandingPrediction {
  x: number;
  z: number;
  timeToLand: number;
  hitNet: boolean;
  netEvent: NetCollisionResult;
  netHitX: number;
  netHitY: number;
  apexY: number;
  crossedNet: boolean;
  yAtNet: number;
  xAtNet: number;
  path: LandingPoint3[];
}

export interface CourtBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export function createShuttleState(
  x = 0,
  y = 1.2,
  z = 2.6,
  lastHitter: Side = 'player'
): ShuttleState {
  return {
    x,
    y,
    z,
    vx: 0,
    vy: 0,
    vz: 0,
    active: false,
    lastHitter,
    netTouched: false,
    dirX: 0,
    dirY: 0,
    dirZ: lastHitter === 'player' ? -1 : 1,
    dirVx: 0,
    dirVy: 0,
    dirVz: 0,
  };
}

export function cloneShuttleState(s: ShuttleState): ShuttleState {
  return {
    x: s.x,
    y: s.y,
    z: s.z,
    vx: s.vx,
    vy: s.vy,
    vz: s.vz,
    active: s.active,
    lastHitter: s.lastHitter,
    netTouched: s.netTouched,
    dirX: s.dirX,
    dirY: s.dirY,
    dirZ: s.dirZ,
    dirVx: s.dirVx,
    dirVy: s.dirVy,
    dirVz: s.dirVz,
  };
}

export function getNetHeight(x: number): number {
  const ratio = Math.min(Math.abs(x) / COURT.DOUBLES_HALF_WIDTH, 1);
  return COURT.NET_CENTER_HEIGHT + (COURT.NET_POST_HEIGHT - COURT.NET_CENTER_HEIGHT) * ratio * ratio;
}

export function stepShuttle(
  state: ShuttleState,
  dt: number,
  checkNet = true
): StepResult {
  const result: StepResult = {
    hitFloor: false,
    netEvent: 'none',
    netHitX: 0,
    netHitY: 0,
    crossedNet: false,
  };

  if (!state.active) {
    return result;
  }

  const prevX = state.x;
  const prevY = state.y;
  const prevZ = state.z;

  const speed = Math.hypot(state.vx, state.vy, state.vz);
  const dragScale = PHYSICS.DRAG_COEFF * speed;

  const ax = -dragScale * state.vx;
  const ay = -PHYSICS.GRAVITY - dragScale * state.vy;
  const az = -dragScale * state.vz;

  state.vx += ax * dt;
  state.vy += ay * dt;
  state.vz += az * dt;

  state.x += state.vx * dt;
  state.y += state.vy * dt;
  state.z += state.vz * dt;

  if (speed > 0.25) {
    const invSpd = 1 / speed;
    const targetDx = state.vx * invSpd;
    const targetDy = state.vy * invSpd;
    const targetDz = state.vz * invSpd;
    const stiffness = 190;
    const damping = 16.5;

    state.dirVx += ((targetDx - state.dirX) * stiffness - state.dirVx * damping) * dt;
    state.dirVy += ((targetDy - state.dirY) * stiffness - state.dirVy * damping) * dt;
    state.dirVz += ((targetDz - state.dirZ) * stiffness - state.dirVz * damping) * dt;

    state.dirX += state.dirVx * dt;
    state.dirY += state.dirVy * dt;
    state.dirVz += state.dirVz * dt;

    const dLen = Math.hypot(state.dirX, state.dirY, state.dirZ);
    if (dLen > 0.0001) {
      state.dirX /= dLen;
      state.dirY /= dLen;
      state.dirZ /= dLen;
    }
  }

  const crossedPlane =
    (prevZ > 0 && state.z <= 0) ||
    (prevZ < 0 && state.z >= 0);

  if (crossedPlane) {
    const denom = state.z - prevZ;
    const t = Math.abs(denom) > 1e-8 ? -prevZ / denom : 0.5;
    const clampedT = Math.max(0, Math.min(1, t));
    const hitX = prevX + (state.x - prevX) * clampedT;
    const hitY = prevY + (state.y - prevY) * clampedT;
    result.netHitX = hitX;
    result.netHitY = hitY;

    const withinNetSpan = Math.abs(hitX) <= COURT.DOUBLES_HALF_WIDTH + 0.06;
    const netH = getNetHeight(hitX);

    if (checkNet && withinNetSpan && hitY <= netH + PHYSICS.NET_CORD_UPPER_MARGIN) {
      state.netTouched = true;
      const forwardSign = prevZ > 0 ? -1 : 1;

      if (hitY >= netH - PHYSICS.NET_CORD_LOWER_MARGIN) {
        const horizSpeed = Math.hypot(state.vx, state.vz);
        const clearanceRatio = (hitY - (netH - PHYSICS.NET_CORD_LOWER_MARGIN)) /
          (PHYSICS.NET_CORD_UPPER_MARGIN + PHYSICS.NET_CORD_LOWER_MARGIN);

        if (horizSpeed > 4.2 && clearanceRatio > 0.36) {
          result.netEvent = 'cord_over';
          result.crossedNet = true;
          state.x = hitX;
          state.y = netH + 0.045;
          state.z = forwardSign * 0.06;
          state.vx *= 0.42;
          state.vz = forwardSign * Math.min(Math.max(Math.abs(state.vz) * 0.34, 2.3), 4.6);
          state.vy = Math.max(state.vy * 0.25, 1.35);
        } else {
          result.netEvent = 'cord_back';
          state.x = hitX;
          state.y = Math.max(hitY, netH - 0.05);
          state.z = -forwardSign * 0.07;
          state.vx *= 0.25;
          state.vz = -forwardSign * Math.min(Math.max(Math.abs(state.vz) * 0.18, 0.9), 2.1);
          state.vy = 0.85;
        }
      } else {
        result.netEvent = 'body_block';
        state.x = hitX;
        state.y = Math.max(hitY, PHYSICS.SHUTTLE_FLOOR_Y + 0.05);
        state.z = -forwardSign * 0.08;
        state.vx *= 0.14;
        state.vz = -forwardSign * Math.min(Math.max(Math.abs(state.vz) * 0.12, 0.45), 1.35);
        state.vy = Math.min(state.vy * 0.15, 0.2);
      }
    } else {
      result.crossedNet = true;
    }
  }

  if (state.y <= PHYSICS.SHUTTLE_FLOOR_Y) {
    const dy = prevY - state.y;
    const tFloor = dy > 1e-6 ? (prevY - PHYSICS.SHUTTLE_FLOOR_Y) / dy : 1;
    const clampedT = Math.max(0, Math.min(1, tFloor));
    state.x = prevX + (state.x - prevX) * clampedT;
    state.z = prevZ + (state.z - prevZ) * clampedT;
    state.y = PHYSICS.SHUTTLE_FLOOR_Y;
    state.vx = 0;
    state.vy = 0;
    state.vz = 0;
    state.active = false;
    result.hitFloor = true;
  }

  return result;
}

export function predictLanding(
  initial: ShuttleState,
  collectPath = false,
  pathStride = 3,
  checkNet = true,
  maxSteps = PHYSICS.MAX_SIM_STEPS
): LandingPrediction {
  const sim = cloneShuttleState(initial);
  sim.active = true;

  const path: LandingPoint3[] = [];
  if (collectPath) {
    path.push({ x: sim.x, y: sim.y, z: sim.z });
  }

  let apexY = sim.y;
  let hitNet = false;
  let netEvent: NetCollisionResult = 'none';
  let netHitX = 0;
  let netHitY = 0;
  let crossedNet = false;
  let yAtNet = -1;
  let xAtNet = 0;
  let steps = 0;

  while (sim.active && steps < maxSteps) {
    const prevZ = sim.z;
    const prevY = sim.y;
    const prevX = sim.x;

    const stepRes = stepShuttle(sim, PHYSICS.FIXED_DT, checkNet);
    steps++;

    if (sim.y > apexY) {
      apexY = sim.y;
    }

    if (!crossedNet && ((prevZ > 0 && sim.z <= 0) || (prevZ < 0 && sim.z >= 0))) {
      const denom = sim.z - prevZ;
      const t = Math.abs(denom) > 1e-8 ? -prevZ / denom : 0.5;
      const clampedT = Math.max(0, Math.min(1, t));
      xAtNet = prevX + (sim.x - prevX) * clampedT;
      yAtNet = prevY + (sim.y - prevY) * clampedT;
    }

    if (stepRes.netEvent !== 'none' && !hitNet) {
      hitNet = true;
      netEvent = stepRes.netEvent;
      netHitX = stepRes.netHitX;
      netHitY = stepRes.netHitY;
      xAtNet = stepRes.netHitX;
      yAtNet = stepRes.netHitY;
    }

    if (stepRes.crossedNet) {
      crossedNet = true;
      if (yAtNet < 0) {
        xAtNet = stepRes.netHitX;
        yAtNet = stepRes.netHitY;
      }
    }

    if (collectPath && (steps % pathStride === 0 || stepRes.hitFloor)) {
      path.push({ x: sim.x, y: sim.y, z: sim.z });
    }

    if (stepRes.hitFloor) {
      break;
    }
  }

  return {
    x: sim.x,
    z: sim.z,
    timeToLand: steps * PHYSICS.FIXED_DT,
    hitNet,
    netEvent,
    netHitX,
    netHitY,
    apexY,
    crossedNet,
    yAtNet,
    xAtNet,
    path,
  };
}

export function isInSinglesCourt(x: number, z: number): boolean {
  return (
    Math.abs(x) <= COURT.SINGLES_HALF_WIDTH + 0.02 &&
    Math.abs(z) <= COURT.HALF_LENGTH + 0.02
  );
}

export function getServiceBoxBounds(server: Side, serverScore: number): CourtBounds {
  const isEven = serverScore % 2 === 0;
  const targetIsAiHalf = server === 'player';

  const minZ = targetIsAiHalf ? -COURT.HALF_LENGTH : COURT.SHORT_SERVICE_LINE;
  const maxZ = targetIsAiHalf ? -COURT.SHORT_SERVICE_LINE : COURT.HALF_LENGTH;

  let minX: number;
  let maxX: number;

  if (server === 'player') {
    if (isEven) {
      minX = -COURT.SINGLES_HALF_WIDTH;
      maxX = 0;
    } else {
      minX = 0;
      maxX = COURT.SINGLES_HALF_WIDTH;
    }
  } else {
    if (isEven) {
      minX = 0;
      maxX = COURT.SINGLES_HALF_WIDTH;
    } else {
      minX = -COURT.SINGLES_HALF_WIDTH;
      maxX = 0;
    }
  }

  return { minX, maxX, minZ, maxZ };
}

export function isValidServiceLanding(
  x: number,
  z: number,
  server: Side,
  serverScore: number
): boolean {
  const box = getServiceBoxBounds(server, serverScore);
  const tol = 0.03;
  return (
    x >= box.minX - tol &&
    x <= box.maxX + tol &&
    z >= box.minZ - tol &&
    z <= box.maxZ + tol
  );
}
