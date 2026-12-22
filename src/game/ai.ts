import {
    AIDifficulty,
    AI_PRESETS,
    COURT,
    PLAYER_PARAMS,
    STAMINA,
    ShotType,
  } from './constants';
  import { ShuttleState, isInSinglesCourt, predictLanding } from './physics';
  
  export interface AIDecision {
    moveX: number;
    moveZ: number;
    shouldHit: boolean;
    shotType: ShotType;
    targetX: number;
    targetZ: number;
    powerRatio: number;
    wantsJumpSmash: boolean;
  }
  
  export class BadmintonAI {
    private difficulty: AIDifficulty = 'medium';
    private reactionTimer = 0;
    private trackedTargetX = 0;
    private trackedTargetZ: number = PLAYER_PARAMS.HOME_Z_AI;
  
    private decidedLeaveOut = false;
    private hasReadIncoming = false;
    private lastShotId = -1;
  
    public setDifficulty(diff: AIDifficulty): void {
      this.difficulty = diff;
    }
  
    public getDifficulty(): AIDifficulty {
      return this.difficulty;
    }
  
    public resetForPoint(): void {
      this.reactionTimer = 0;
      this.trackedTargetX = 0;
      this.trackedTargetZ = PLAYER_PARAMS.HOME_Z_AI;
      this.decidedLeaveOut = false;
      this.hasReadIncoming = false;
      this.lastShotId = -1;
    }
  
    public update(
      dt: number,
      shuttle: ShuttleState,
      shotSequenceId: number,
      aiX: number,
      aiZ: number,
      aiStamina: number,
      playerX: number,
      playerZ: number,
      isPracticeMode: boolean,
      returnEnabled = true
    ): AIDecision {
      if (!returnEnabled) {
        const dxHome = 0 - aiX;
        const dzHome = PLAYER_PARAMS.HOME_Z_AI - aiZ;
        const distHome = Math.hypot(dxHome, dzHome);
        return {
          moveX: distHome > 0.18 ? (dxHome / distHome) * 0.6 : 0,
          moveZ: distHome > 0.18 ? (dzHome / distHome) * 0.6 : 0,
          shouldHit: false,
          shotType: 'clear',
          targetX: 0,
          targetZ: 4.2,
          powerRatio: 0.7,
          wantsJumpSmash: false,
        };
      }

      const preset = AI_PRESETS[this.difficulty];
      const headingToAi = shuttle.active && shuttle.lastHitter === 'player';
  
      if (headingToAi && shotSequenceId !== this.lastShotId) {
        this.lastShotId = shotSequenceId;
        this.reactionTimer = preset.reactionDelaySec;
        this.hasReadIncoming = false;
        this.decidedLeaveOut = false;
      }
  
      if (!headingToAi) {
        this.hasReadIncoming = false;
        this.trackedTargetX = playerX * -0.18;
        this.trackedTargetZ = PLAYER_PARAMS.HOME_Z_AI;
      } else if (this.reactionTimer > 0) {
        this.reactionTimer -= dt;
      } else if (!this.hasReadIncoming) {
        this.hasReadIncoming = true;
        const pred = predictLanding(shuttle, false, 4, true);
  
        if (pred.z < 0 && !isInSinglesCourt(pred.x, pred.z)) {
          const marginOut = Math.max(
            Math.abs(pred.x) - COURT.SINGLES_HALF_WIDTH,
            Math.abs(pred.z) - COURT.HALF_LENGTH
          );
          if (marginOut > 0.14 && Math.random() < preset.outLeaveAccuracy) {
            this.decidedLeaveOut = true;
          }
        }
  
        if (!this.decidedLeaveOut && pred.z < -0.15) {
          const errX = (Math.random() * 2 - 1) * preset.predictionErrorM;
          const errZ = (Math.random() * 2 - 1) * preset.predictionErrorM;
          this.trackedTargetX = Math.max(
            -COURT.SINGLES_HALF_WIDTH - 0.6,
            Math.min(COURT.SINGLES_HALF_WIDTH + 0.6, pred.x + errX)
          );
          this.trackedTargetZ = Math.max(
            -COURT.HALF_LENGTH - 0.55,
            Math.min(-0.65, pred.z + errZ)
          );
        } else {
          this.trackedTargetX = 0;
          this.trackedTargetZ = PLAYER_PARAMS.HOME_Z_AI;
        }
      }
  
      const dx = this.trackedTargetX - aiX;
      const dz = this.trackedTargetZ - aiZ;
      const dist = Math.hypot(dx, dz);
  
      let moveX = 0;
      let moveZ = 0;
      if (dist > 0.14) {
        const speedScale = headingToAi ? preset.moveSpeedMult : preset.recoverySpeedMult;
        const throttle = Math.min(1, dist / 0.55) * speedScale;
        moveX = (dx / dist) * throttle;
        moveZ = (dz / dist) * throttle;
      }
  
      const distToShuttleXZ = Math.hypot(shuttle.x - aiX, shuttle.z - aiZ);
      const canReach =
        headingToAi &&
        !this.decidedLeaveOut &&
        shuttle.z < -0.18 &&
        distToShuttleXZ <= PLAYER_PARAMS.REACH_RADIUS_XZ * 1.02 &&
        shuttle.y >= PLAYER_PARAMS.REACH_MIN_Y &&
        shuttle.y <= PLAYER_PARAMS.REACH_MAX_Y;
  
      const optimalStrikeWindow =
        shuttle.vy <= 1.2 || (shuttle.y >= 1.65 && shuttle.z < -1.1);
  
      if (canReach && optimalStrikeWindow) {
        const plan = this.chooseReturnShot(
          shuttle.x,
          shuttle.y,
          shuttle.z,
          aiStamina,
          playerX,
          playerZ,
          isPracticeMode
        );
  
        return {
          moveX,
          moveZ,
          shouldHit: true,
          shotType: plan.shotType,
          targetX: plan.targetX,
          targetZ: plan.targetZ,
          powerRatio: plan.powerRatio,
          wantsJumpSmash: plan.wantsJumpSmash,
        };
      }
  
      return {
        moveX,
        moveZ,
        shouldHit: false,
        shotType: 'clear',
        targetX: 0,
        targetZ: 4.5,
        powerRatio: 0.7,
        wantsJumpSmash: false,
      };
    }
  
    private chooseReturnShot(
      shuttleX: number,
      shuttleY: number,
      shuttleZ: number,
      aiStamina: number,
      playerX: number,
      playerZ: number,
      isPracticeMode: boolean
    ): {
      shotType: ShotType;
      targetX: number;
      targetZ: number;
      powerRatio: number;
      wantsJumpSmash: boolean;
    } {
      const preset = AI_PRESETS[this.difficulty];
      const openSideX = playerX >= 0 ? -1 : 1;
  
      if (isPracticeMode) {
        const tx = (Math.random() * 2 - 1) * 1.65;
        const tz = 3.2 + Math.random() * 2.1;
        return {
          shotType: 'clear',
          targetX: tx,
          targetZ: tz,
          powerRatio: 0.72,
          wantsJumpSmash: false,
        };
      }
  
      let shotType: ShotType = 'clear';
      let targetX = openSideX * (1.55 + Math.random() * 0.75);
      let targetZ = 5.2 + Math.random() * 1.05;
      let powerRatio = 0.78;
      let wantsJumpSmash = false;
  
      const canSmash =
        shuttleY >= 1.85 &&
        shuttleZ > -5.5 &&
        aiStamina >= STAMINA.JUMP_SMASH_LOCK + 6;
  
      const roll = Math.random();
  
      if (canSmash && roll < preset.smashChance) {
        shotType = 'smash';
        wantsJumpSmash = shuttleY >= PLAYER_PARAMS.JUMP_SMASH_MIN_SHUTTLE_Y && aiStamina >= 32;
        targetX = openSideX * (1.45 + Math.random() * 0.85);
        targetZ = 3.6 + Math.random() * 1.5;
        powerRatio = 0.82 + Math.random() * 0.18;
      } else if (playerZ > 4.1 && roll < preset.dropChance + 0.28) {
        shotType = 'drop';
        targetX = openSideX * (1.2 + Math.random() * 0.95);
        targetZ = 1.05 + Math.random() * 0.95;
        powerRatio = 0.35;
      } else if (shuttleY >= 1.25 && shuttleY <= 1.78 && Math.abs(shuttleZ) < 3.6 && roll < 0.45) {
        shotType = 'drive';
        targetX = openSideX * (1.4 + Math.random() * 0.8);
        targetZ = 4.2 + Math.random() * 1.3;
        powerRatio = 0.7;
      } else {
        shotType = 'clear';
        targetX = openSideX * (1.35 + Math.random() * 0.95);
        targetZ = 5.35 + Math.random() * 1.0;
        powerRatio = 0.75 + Math.random() * 0.2;
      }
  
      if (aiStamina < STAMINA.LOW_THRESHOLD) {
        targetZ = Math.min(targetZ, 5.4);
      }
  
      targetX += (Math.random() * 2 - 1) * preset.aimErrorM;
      targetZ += (Math.random() * 2 - 1) * preset.aimErrorM;
  
      targetX = Math.max(-COURT.SINGLES_HALF_WIDTH + 0.18, Math.min(COURT.SINGLES_HALF_WIDTH - 0.18, targetX));
      targetZ = Math.max(0.85, Math.min(COURT.HALF_LENGTH - 0.2, targetZ));
  
      if (Math.abs(shuttleX) > 2.4 && shotType === 'smash') {
        shotType = 'drop';
        targetZ = 1.4;
      }
  
      return { shotType, targetX, targetZ, powerRatio, wantsJumpSmash };
    }
  }
  