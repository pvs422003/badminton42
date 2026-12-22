(() => {
    "use strict";
  
    const canvas = document.getElementById("gameCanvas");
    const ctx = canvas.getContext("2d");
    const courtStage = document.getElementById("courtStage");
  
    const p1ScoreEl = document.getElementById("p1Score");
    const p2ScoreEl = document.getElementById("p2Score");
    const p1ServeTag = document.getElementById("p1ServeTag");
    const p2ServeTag = document.getElementById("p2ServeTag");
    const p1StaminaBar = document.getElementById("p1StaminaBar");
    const p2StaminaBar = document.getElementById("p2StaminaBar");
    const p1StaminaVal = document.getElementById("p1StaminaVal");
    const p2StaminaVal = document.getElementById("p2StaminaVal");
  
    const shotBadge = document.getElementById("shotBadge");
    const speedReadout = document.getElementById("speedReadout");
    const rallyCountEl = document.getElementById("rallyCount");
    const statusToast = document.getElementById("statusToast");
  
    const modeSelect = document.getElementById("modeSelect");
    const difficultySelect = document.getElementById("difficultySelect");
    const soundBtn = document.getElementById("soundBtn");
    const pauseBtn = document.getElementById("pauseBtn");
    const restartBtn = document.getElementById("restartBtn");
  
    const overlayModal = document.getElementById("overlayModal");
    const modalTitle = document.getElementById("modalTitle");
    const modalDesc = document.getElementById("modalDesc");
    const modalPrimaryBtn = document.getElementById("modalPrimaryBtn");
    const modalRestartBtn = document.getElementById("modalRestartBtn");
  
    const joystickBase = document.getElementById("joystickBase");
    const joystickKnob = document.getElementById("joystickKnob");
    const chargeBarFill = document.getElementById("chargeBarFill");
    const chargePctLabel = document.getElementById("chargePctLabel");
  
    const btnSmash = document.getElementById("btnSmash");
    const btnDrop = document.getElementById("btnDrop");
    const btnClear = document.getElementById("btnClear");
  
    // Official BWF court dimensions (meters)
    // X: court width (-3.05 to +3.05), Y: court length (-6.70 AI to +6.70 Player), Z: height
    const DOUBLES_HALF_W = 3.05;
    const SINGLES_HALF_W = 2.59;
    const HALF_COURT_L = 6.70;
    const SHORT_SERVICE_L = 1.98;
    const DOUBLES_LONG_SERVE_L = 5.94;
    const NET_POST_H = 1.55;
    const NET_CENTER_H = 1.524;
  
    // Real-world badminton 3D aerodynamic physics constants
    const GRAVITY = 9.81;
    const TERMINAL_VELOCITY = 6.8;
    const K_DRAG = GRAVITY / (TERMINAL_VELOCITY * TERMINAL_VELOCITY);
    const PHYSICS_SUBSTEPS = 4;
  
    // Stamina balancing constants
    const MAX_STAMINA = 100;
    const SMASH_MIN_STAMINA = 18;
    const SMASH_BASE_COST = 16;
    const SMASH_CHARGE_COST = 12;
  
    // 2.5D perspective camera behind player looking across full vertical court
    const CAM_Y = 14.3;
    const CAM_Z = 12.8;
    const TARGET_Y = -0.35;
    const CAM_LEN = Math.hypot(TARGET_Y - CAM_Y, -CAM_Z);
    const CAM_FY = (TARGET_Y - CAM_Y) / CAM_LEN;
    const CAM_FZ = -CAM_Z / CAM_LEN;
    const CAM_UY = CAM_FZ;
    const CAM_UZ = -CAM_FY;
  
    const view = {
      w: 390,
      h: 500,
      focal: 600,
      centerX: 195,
      centerY: 260
    };
  
    const AI_PRESETS = {
      easy: {
        maxSpeed: 3.9,
        accel: 16,
        reactionDelay: 0.25,
        errorRadius: 0.65,
        smashChance: 0.42,
        dropChance: 0.35
      },
      medium: {
        maxSpeed: 4.8,
        accel: 22,
        reactionDelay: 0.14,
        errorRadius: 0.34,
        smashChance: 0.68,
        dropChance: 0.48
      },
      hard: {
        maxSpeed: 5.5,
        accel: 27,
        reactionDelay: 0.06,
        errorRadius: 0.16,
        smashChance: 0.84,
        dropChance: 0.56
      }
    };
  
    class SoundEngine {
      constructor() {
        this.ctx = null;
        this.enabled = true;
      }
  
      unlock() {
        if (!this.ctx) {
          const AudioCtx = window.AudioContext || window.webkitAudioContext;
          if (AudioCtx) this.ctx = new AudioCtx();
        }
        if (this.ctx && this.ctx.state === "suspended") {
          this.ctx.resume();
        }
      }
  
      playHit(intensity, isSmash, sweetSpot) {
        if (!this.enabled) return;
        this.unlock();
        if (!this.ctx) return;
  
        const now = this.ctx.currentTime;
        const gainLevel = Math.min(0.58, 0.14 + intensity * 0.36);
  
        const dur = isSmash ? 0.095 : 0.058;
        const bufSize = Math.floor(this.ctx.sampleRate * dur);
        const buffer = this.ctx.createBuffer(1, bufSize, this.ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < bufSize; i++) {
          data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufSize * 0.24));
        }
  
        const noise = this.ctx.createBufferSource();
        noise.buffer = buffer;
  
        const filter = this.ctx.createBiquadFilter();
        filter.type = "bandpass";
        filter.frequency.setValueAtTime(isSmash ? 1420 : 1920, now);
        filter.Q.setValueAtTime(sweetSpot ? 2.3 : 1.1, now);
  
        const nGain = this.ctx.createGain();
        nGain.gain.setValueAtTime(gainLevel, now);
        nGain.gain.exponentialRampToValueAtTime(0.001, now + dur);
  
        noise.connect(filter);
        filter.connect(nGain);
        nGain.connect(this.ctx.destination);
        noise.start(now);
  
        const osc = this.ctx.createOscillator();
        osc.type = "triangle";
        osc.frequency.setValueAtTime((isSmash ? 330 : 470) + (sweetSpot ? 110 : 0), now);
        osc.frequency.exponentialRampToValueAtTime(isSmash ? 92 : 155, now + 0.075);
  
        const oGain = this.ctx.createGain();
        oGain.gain.setValueAtTime(gainLevel * (isSmash ? 0.85 : 0.45), now);
        oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
  
        osc.connect(oGain);
        oGain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.085);
      }
  
      playNet() {
        if (!this.enabled) return;
        this.unlock();
        if (!this.ctx) return;
  
        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        osc.type = "sine";
        osc.frequency.setValueAtTime(155, now);
        osc.frequency.exponentialRampToValueAtTime(56, now + 0.11);
  
        const gain = this.ctx.createGain();
        gain.gain.setValueAtTime(0.22, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
  
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.125);
      }
  
      playFloor() {
        if (!this.enabled) return;
        this.unlock();
        if (!this.ctx) return;
  
        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(210, now);
        osc.frequency.exponentialRampToValueAtTime(72, now + 0.05);
  
        const gain = this.ctx.createGain();
        gain.gain.setValueAtTime(0.16, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
  
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.06);
      }
  
      playPoint(playerWon) {
        if (!this.enabled) return;
        this.unlock();
        if (!this.ctx) return;
  
        const now = this.ctx.currentTime;
        const notes = playerWon ? [523.25, 659.25] : [349.23, 293.66];
        notes.forEach((freq, idx) => {
          const osc = this.ctx.createOscillator();
          osc.type = "sine";
          osc.frequency.setValueAtTime(freq, now + idx * 0.09);
          const gain = this.ctx.createGain();
          gain.gain.setValueAtTime(0.12, now + idx * 0.09);
          gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.09 + 0.16);
          osc.connect(gain);
          gain.connect(this.ctx.destination);
          osc.start(now + idx * 0.09);
          osc.stop(now + idx * 0.09 + 0.17);
        });
      }
    }
  
    const sound = new SoundEngine();
  
    function clamp(v, lo, hi) {
      return Math.max(lo, Math.min(hi, v));
    }
  
    function getNetHeightAt(x) {
      const ratio = clamp(x / DOUBLES_HALF_W, -1, 1);
      return NET_CENTER_H + (NET_POST_H - NET_CENTER_H) * ratio * ratio;
    }
  
    function projectRaw(x, y, z) {
      const dy = y - CAM_Y;
      const dz = z - CAM_Z;
      const depth = dy * CAM_FY + dz * CAM_FZ;
      const camUp = dy * CAM_UY + dz * CAM_UZ;
      return {
        nx: x / depth,
        ny: camUp / depth,
        depth
      };
    }
  
    function project(x, y, z) {
      const p = projectRaw(x, y, z);
      return {
        sx: view.centerX + p.nx * view.focal,
        sy: view.centerY - p.ny * view.focal,
        scale: view.focal / p.depth,
        depth: p.depth
      };
    }
  
    function resizeCanvas() {
      const rect = courtStage.getBoundingClientRect();
      view.w = Math.max(260, rect.width);
      view.h = Math.max(260, rect.height);
  
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(view.w * dpr);
      canvas.height = Math.round(view.h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  
      // Calibrate focal length so full court + margins fit vertically and horizontally
      const nearEdge = projectRaw(3.65, 7.65, 0);
      const farTop = projectRaw(0, -7.85, 2.15);
      const focalX = (view.w * 0.95) / (2 * nearEdge.nx);
      const focalY = (view.h * 0.95) / (farTop.ny - nearEdge.ny);
      view.focal = Math.min(focalX, focalY);
      view.centerX = view.w * 0.5;
      const midNy = (farTop.ny + nearEdge.ny) * 0.5;
      view.centerY = view.h * 0.51 + midNy * view.focal;
    }
  
    function createPlayer(id) {
      const isP1 = id === 1;
      return {
        id,
        side: isP1 ? 1 : -1,
        x: 0,
        y: isP1 ? 3.55 : -3.55,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        onGround: true,
        maxSpeed: 5.15,
        accel: 24,
        friction: 20,
        stamina: MAX_STAMINA,
        exhaustWarnTimer: 0,
        stridePhase: 0,
        swingType: null,
        swingTimer: 0,
        swingDuration: 0.28,
        swingHitDone: false,
        swingCharge: 0.5,
        swingAimX: 0,
        swingAimY: 0,
        swingHand: 1,
        jerseyColor: isP1 ? "#0284c7" : "#ea580c",
        trimColor: isP1 ? "#7dd3fc" : "#fdba74",
        racketColor: isP1 ? "#38bdf8" : "#fb923c"
      };
    }
  
    function createShuttle() {
      return {
        x: 0.25,
        y: 2.8,
        z: 1.05,
        vx: 0,
        vy: 0,
        vz: 0,
        lastHitter: 0,
        hitCooldown: 0,
        netCooldown: 0,
        inPlay: false,
        trail: [],
        predLandX: 0,
        predLandY: 0,
        hasPred: false
      };
    }
  
    const input = {
      joyPointerId: null,
      moveX: 0,
      moveY: 0,
      keyLeft: false,
      keyRight: false,
      keyUp: false,
      keyDown: false,
      charging: false,
      chargeShot: null,
      chargePointerId: null,
      chargeStartX: 0,
      chargeStartY: 0,
      chargeLevel: 0,
      aimX: 0,
      aimY: 0,
      activePadEl: null
    };
  
    const state = {
      mode: "match",
      difficulty: "medium",
      paused: false,
      phase: "SERVE", // SERVE, PLAY, POINT_END, MATCH_OVER
      server: 1,
      scores: { 1: 0, 2: 0 },
      rallyCount: 0,
      pointPauseTimer: 0,
      aiServeTimer: 0.85,
      hitStopTimer: 0,
      shakeMag: 0,
      netWave: 0,
      netWaveVel: 0,
      netWaveX: 0,
      toastTimer: 0,
      players: {
        1: createPlayer(1),
        2: createPlayer(2)
      },
      shuttle: createShuttle(),
      particles: [],
      rings: [],
      callouts: [],
      floorMarks: [],
      aiPlan: {
        targetX: 0,
        targetY: -3.4,
        shotType: "clear",
        charge: 0.65,
        aimX: 0,
        aimY: 0,
        reactionTimer: 0,
        plannedForRally: -1
      }
    };
  
    function showToast(msg, duration = 1.2) {
      statusToast.textContent = msg;
      statusToast.classList.remove("hidden");
      state.toastTimer = duration;
    }
  
    function addCallout(text, x, y, z, color, size = 18, life = 1.1) {
      state.callouts.push({ text, x, y, z, color, size, life, maxLife: life });
    }
  
    function spawnParticles(x, y, z, count, color, speedScale = 1) {
      for (let i = 0; i < count; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = (0.6 + Math.random() * 2.2) * speedScale;
        state.particles.push({
          x,
          y,
          z,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd,
          vz: (0.4 + Math.random() * 2.0) * speedScale,
          size: 2 + Math.random() * 2.6,
          color,
          life: 0.25 + Math.random() * 0.3,
          maxLife: 0.55
        });
      }
    }
  
    function spawnRing(x, y, z, color, maxRadius = 0.7) {
      state.rings.push({
        x,
        y,
        z,
        color,
        radius: 0.12,
        maxRadius,
        life: 0.24,
        maxLife: 0.24
      });
    }
  
    function updateStaminaBar(barEl, valEl, value) {
      const pct = Math.round(clamp(value, 0, MAX_STAMINA));
      barEl.style.width = pct + "%";
      valEl.textContent = String(pct);
      barEl.classList.toggle("low", pct < 25);
      barEl.classList.toggle("mid", pct >= 25 && pct < 55);
    }
  
    function updateHud() {
      p1ScoreEl.textContent = String(state.scores[1]);
      p2ScoreEl.textContent = String(state.scores[2]);
      rallyCountEl.textContent = String(state.rallyCount);
      p1ServeTag.classList.toggle("visible", state.phase === "SERVE" && state.server === 1);
      p2ServeTag.classList.toggle("visible", state.phase === "SERVE" && state.server === 2);
  
      const p1 = state.players[1];
      const p2 = state.players[2];
      updateStaminaBar(p1StaminaBar, p1StaminaVal, p1.stamina);
      updateStaminaBar(p2StaminaBar, p2StaminaVal, p2.stamina);
  
      btnSmash.classList.toggle("exhausted", p1.stamina < SMASH_MIN_STAMINA);
    }
  
    function updateChargeUI() {
      const pct = input.charging ? Math.round(input.chargeLevel * 100) : 0;
      chargeBarFill.style.height = pct + "%";
      chargePctLabel.textContent = pct + "%";
  
      [btnSmash, btnDrop, btnClear].forEach((btn) => {
        const isActive = input.charging && input.activePadEl === btn;
        btn.classList.toggle("charging", isActive);
        const deg = isActive ? Math.round(input.chargeLevel * 360) + "deg" : "0deg";
        btn.style.setProperty("--charge-deg", deg);
        const dot = btn.querySelector(".pad-aim-dot");
        if (dot) {
          if (isActive) {
            dot.style.transform = "translate(" + (input.aimX * 22).toFixed(1) + "px, " + (input.aimY * 18).toFixed(1) + "px)";
          } else {
            dot.style.transform = "translate(0px, 0px)";
          }
        }
      });
    }
  
    function resetPositionsForServe() {
      const p1 = state.players[1];
      const p2 = state.players[2];
  
      const serveSideX = ((state.scores[state.server] % 2 === 0) ? 1 : -1) * 0.95;
  
      p1.x = state.server === 1 ? serveSideX : -serveSideX * 0.8;
      p1.y = state.server === 1 ? 2.65 : 3.65;
      p1.z = 0;
      p1.vx = 0;
      p1.vy = 0;
      p1.vz = 0;
      p1.onGround = true;
      p1.swingType = null;
      p1.swingTimer = 0;
      p1.stamina = clamp(p1.stamina + 18, 0, MAX_STAMINA);
  
      p2.x = state.server === 2 ? -serveSideX : serveSideX * 0.8;
      p2.y = state.server === 2 ? -2.65 : -3.65;
      p2.z = 0;
      p2.vx = 0;
      p2.vy = 0;
      p2.vz = 0;
      p2.onGround = true;
      p2.swingType = null;
      p2.swingTimer = 0;
      p2.stamina = clamp(p2.stamina + 18, 0, MAX_STAMINA);
  
      const srv = state.players[state.server];
      const s = state.shuttle;
      s.x = srv.x + (srv.id === 1 ? 0.25 : -0.25);
      s.y = srv.y - srv.side * 0.35;
      s.z = 1.05;
      s.vx = 0;
      s.vy = 0;
      s.vz = 0;
      s.lastHitter = 0;
      s.hitCooldown = 0;
      s.netCooldown = 0;
      s.inPlay = false;
      s.trail = [];
      s.hasPred = false;
  
      state.rallyCount = 0;
      state.phase = "SERVE";
      state.aiServeTimer = 0.8 + Math.random() * 0.35;
      state.aiPlan.plannedForRally = -1;
  
      shotBadge.textContent = state.server === 1 ? "GIAO CAU" : "AI GIAO CAU";
      speedReadout.textContent = "0 km/h";
      if (state.server === 1) {
        showToast("Giu va keo nut PHONG / BO NHO / SMASH de giao cau", 1.8);
      }
      updateHud();
    }
  
    function resetMatch() {
      state.scores[1] = 0;
      state.scores[2] = 0;
      state.players[1].stamina = MAX_STAMINA;
      state.players[2].stamina = MAX_STAMINA;
      state.server = 1;
      state.paused = false;
      state.floorMarks = [];
      state.callouts = [];
      state.particles = [];
      state.rings = [];
      overlayModal.classList.add("hidden");
      pauseBtn.textContent = "Dung";
      resetPositionsForServe();
    }
  
    // 3D aerodynamic forward flight simulation
    function simulateFlight3D(x0, y0, z0, vx0, vy0, vz0, maxTime = 2.8, dt = 0.025) {
      let x = x0;
      let y = y0;
      let z = z0;
      let vx = vx0;
      let vy = vy0;
      let vz = vz0;
      let zAtNet = null;
      let maxZ = z;
      let prevY = y;
  
      for (let t = 0; t < maxTime; t += dt) {
        const spd = Math.hypot(vx, vy, vz);
        const drag = K_DRAG * spd;
        vx += -drag * vx * dt;
        vy += -drag * vy * dt;
        vz += (-GRAVITY - drag * vz) * dt;
  
        prevY = y;
        x += vx * dt;
        y += vy * dt;
        z += vz * dt;
        if (z > maxZ) maxZ = z;
  
        if (zAtNet === null && ((prevY > 0 && y <= 0) || (prevY < 0 && y >= 0))) {
          const frac = Math.abs(prevY) / Math.max(0.0001, Math.abs(y - prevY));
          zAtNet = z - vz * dt * (1 - frac);
        }
  
        if (z <= 0.04) {
          return { landX: x, landY: y, zAtNet, time: t, maxZ };
        }
      }
      return { landX: x, landY: y, zAtNet, time: maxTime, maxZ };
    }
  
    // Planar 2D solver along vertical plane of the 3D shot
    function simulatePlanar(z0, speed, elevRad, netDist, maxTime = 2.8, dt = 0.022) {
      let d = 0;
      let z = z0;
      let vd = Math.cos(elevRad) * speed;
      let vz = Math.sin(elevRad) * speed;
      let zAtNet = null;
      let prevD = 0;
  
      for (let t = 0; t < maxTime; t += dt) {
        const spd = Math.hypot(vd, vz);
        const drag = K_DRAG * spd;
        vd += -drag * vd * dt;
        vz += (-GRAVITY - drag * vz) * dt;
        prevD = d;
        d += vd * dt;
        z += vz * dt;
  
        if (zAtNet === null && prevD < netDist && d >= netDist) {
          const frac = (netDist - prevD) / Math.max(0.0001, d - prevD);
          zAtNet = z - vz * dt * (1 - frac);
        }
  
        if (z <= 0.04) {
          return { dist: d, zAtNet, time: t };
        }
      }
      return { dist: d, zAtNet, time: maxTime };
    }
  
    function solveSpeedForDistance(z0, elevRad, targetDist, netDist, minSpd, maxSpd) {
      let lo = minSpd;
      let hi = maxSpd;
      let best = (lo + hi) * 0.5;
      for (let i = 0; i < 9; i++) {
        const mid = (lo + hi) * 0.5;
        const sim = simulatePlanar(z0, mid, elevRad, netDist, 2.8, 0.025);
        if (sim.dist < targetDist) lo = mid;
        else hi = mid;
        best = mid;
      }
      return best;
    }
  
    function solveAngleForNetHeight(z0, speed, netDist, desiredNetZ, minDeg, maxDeg) {
      let lo = (minDeg * Math.PI) / 180;
      let hi = (maxDeg * Math.PI) / 180;
      let best = (lo + hi) * 0.5;
      for (let i = 0; i < 9; i++) {
        const mid = (lo + hi) * 0.5;
        const sim = simulatePlanar(z0, speed, mid, netDist, 1.6, 0.016);
        const nz = sim.zAtNet === null ? -1 : sim.zAtNet;
        if (nz < desiredNetZ) lo = mid;
        else hi = mid;
        best = mid;
      }
      return best;
    }
  
    // Compute intended 3D court target from shot type, charge power, and button drag aim
    function computeAimTarget(player, shotType, charge, aimX, aimY) {
      const oppSign = -player.side; // -1 for Player targeting AI half, +1 for AI targeting Player half
      const lateralSpan = SINGLES_HALF_W - 0.16;
      let tx = clamp(aimX * lateralSpan, -SINGLES_HALF_W + 0.12, SINGLES_HALF_W - 0.12);
      let ty = 0;
  
      if (shotType === "drop") {
        // Auto tight to net, drag aims left/right and subtle net depth
        const baseDepth = 0.72 + (1 - charge) * 0.55 + (-aimY) * 0.42;
        ty = oppSign * clamp(baseDepth, 0.46, 1.85);
      } else if (shotType === "smash") {
        // Higher charge + higher contact drives deeper/sharper smash
        const baseDepth = 2.65 + charge * 2.55 + (-aimY) * 1.15;
        ty = oppSign * clamp(baseDepth, 1.95, HALF_COURT_L - 0.25);
      } else {
        // Clear / drive: hold charge controls depth up to back boundary line
        const baseDepth = 2.65 + charge * 3.85 + (-aimY) * 0.95;
        ty = oppSign * clamp(baseDepth, 2.0, HALF_COURT_L + 0.12);
      }
  
      return { tx, ty };
    }
  
    function updateShuttlePrediction() {
      const s = state.shuttle;
      if (!s.inPlay) {
        s.hasPred = false;
        return;
      }
      const sim = simulateFlight3D(s.x, s.y, s.z, s.vx, s.vy, s.vz, 2.8, 0.025);
      s.predLandX = sim.landX;
      s.predLandY = sim.landY;
      s.hasPred = true;
    }
  
    function applyShot3D(player, shotType, charge, aimX, aimY, quality) {
      const s = state.shuttle;
      const oppSign = -player.side;
      const isPlayer = player.id === 1;
  
      let effectiveType = shotType;
      let isSmash = false;
      let isJumpSmash = false;
      let label = "PHONG CAU";
  
      // Stamina checks and consumption
      if (shotType === "smash") {
        const staminaCost = SMASH_BASE_COST + charge * SMASH_CHARGE_COST;
        if (player.stamina < SMASH_MIN_STAMINA) {
          effectiveType = "clear";
          charge = Math.min(charge, 0.48);
          if (isPlayer) {
            showToast("THIEU THE LUC - KHONG THE SMASH", 1.15);
          }
        } else {
          player.stamina = Math.max(0, player.stamina - staminaCost);
        }
      } else if (shotType === "clear") {
        const clearCost = 2.5 + charge * 6.0;
        player.stamina = Math.max(0, player.stamina - clearCost);
      } else {
        player.stamina = Math.max(0, player.stamina - 2.0);
      }
  
      const staminaFactor = player.stamina < 25 ? 0.82 + (player.stamina / 25) * 0.18 : 1.0;
      const target = computeAimTarget(player, effectiveType, charge, aimX, aimY);
  
      // Slight natural dispersion if off sweet spot
      const spread = (1 - quality) * 0.48;
      const tx = target.tx + (Math.random() - 0.5) * spread;
      const ty = target.ty + (Math.random() - 0.5) * spread * 0.9;
  
      const dx = tx - s.x;
      const dy = ty - s.y;
      const horizDist = Math.max(0.4, Math.hypot(dx, dy));
      const ux = dx / horizDist;
      const uy = dy / horizDist;
  
      // Distance along horizontal ray from shuttle to net plane (y = 0)
      const netT = Math.abs(s.y) / Math.max(0.05, Math.abs(dy));
      const netDist = horizDist * clamp(netT, 0.05, 0.95);
      const netCrossX = s.x + dx * clamp(netT, 0.05, 0.95);
      const localNetH = getNetHeightAt(netCrossX);
  
      let speed = 32;
      let elevRad = 0.5;
  
      if (effectiveType === "smash") {
        if (s.z >= 1.58) {
          isSmash = true;
          if (player.onGround && charge >= 0.35 && player.stamina >= 6) {
            player.vz = 3.25 + charge * 0.75;
            player.onGround = false;
            isJumpSmash = true;
          }
          const contactZ = isJumpSmash ? Math.max(s.z, 2.22) : s.z;
          s.z = Math.min(contactZ, 2.85);
  
          label = isJumpSmash ? "JUMP SMASH" : "SMASH";
          speed = (54 + charge * 32 + clamp((s.z - 1.6) * 10, 0, 10)) * (0.82 + quality * 0.2) * staminaFactor;
  
          const clearance = (isJumpSmash ? 0.10 : 0.16) + (1 - quality) * 0.16;
          elevRad = solveAngleForNetHeight(s.z, speed, netDist, localNetH + clearance, -26, 14);
        } else {
          label = "PHAN TAT / DRIVE";
          speed = (40 + charge * 22) * (0.85 + quality * 0.17) * staminaFactor;
          elevRad = solveAngleForNetHeight(s.z, speed, netDist, localNetH + 0.22, -4, 24);
        }
      } else if (effectiveType === "drop") {
        const closeToNet = Math.abs(s.y) < 2.35;
        label = closeToNet ? "BO NHO SAT LUOI" : "CAT CAU / DROP";
        const baseDeg = closeToNet && s.z < 1.6 ? 50 : (s.z > 1.85 ? 12 : 34);
        elevRad = (baseDeg * Math.PI) / 180;
        speed = solveSpeedForDistance(s.z, elevRad, horizDist, netDist, 6, 48);
  
        // Ensure drop skims tightly above net tape
        const checkSim = simulatePlanar(s.z, speed, elevRad, netDist, 2.0, 0.02);
        const tightMargin = 0.10 + (1 - quality) * 0.14;
        if (checkSim.zAtNet !== null && checkSim.zAtNet < localNetH + tightMargin) {
          elevRad = solveAngleForNetHeight(s.z, speed, netDist, localNetH + tightMargin, 4, 62);
          speed = solveSpeedForDistance(s.z, elevRad, horizDist, netDist, 6, 48);
        }
      } else {
        const isLift = s.z < 1.32;
        label = isLift ? "BUNG CAU / LIFT" : "PHONG CAU";
        const baseDeg = isLift ? (46 + charge * 8) : (34 + charge * 11);
        elevRad = (baseDeg * Math.PI) / 180;
        speed = solveSpeedForDistance(s.z, elevRad, horizDist, netDist, 12, 76);
        speed *= (0.94 + quality * 0.07) * (0.92 + staminaFactor * 0.08);
      }
  
      const vHoriz = Math.cos(elevRad) * speed;
      s.vx = ux * vHoriz;
      s.vy = uy * vHoriz;
      s.vz = Math.sin(elevRad) * speed;
      s.lastHitter = player.id;
      s.hitCooldown = 0.16;
      s.netCooldown = 0;
      s.inPlay = true;
  
      const kmh = Math.round(speed * 3.6);
      state.rallyCount += 1;
      updateShuttlePrediction();
  
      const sweetSpot = quality >= 0.84;
      sound.playHit(clamp(speed / 88, 0.2, 1), isSmash, sweetSpot);
  
      shotBadge.textContent = label;
      speedReadout.textContent = kmh + " km/h";
      updateHud();
  
      const fxColor = isSmash ? "#facc15" : (effectiveType === "drop" ? "#4ade80" : "#38bdf8");
      spawnParticles(s.x, s.y, s.z, isSmash ? 18 : 8, fxColor, isSmash ? 1.5 : 0.8);
      if (isSmash || sweetSpot) {
        spawnRing(s.x, s.y, s.z, fxColor, isSmash ? 0.95 : 0.55);
      }
      if (isSmash) {
        state.hitStopTimer = isJumpSmash ? 0.04 : 0.026;
        state.shakeMag = isJumpSmash ? 8.5 : 5.0;
        addCallout(label + " " + kmh + " km/h", s.x, s.y, s.z + 0.5, "#fde047", 17, 0.9);
      }
    }
  
    function executeServe(player, shotType, charge, aimX, aimY) {
      const s = state.shuttle;
      const oppSign = -player.side;
  
      s.x = player.x + (player.id === 1 ? 0.22 : -0.22);
      s.y = player.y - player.side * 0.32;
      s.z = 1.04;
  
      let tx = clamp(aimX * (SINGLES_HALF_W - 0.25), -SINGLES_HALF_W + 0.25, SINGLES_HALF_W - 0.25);
      if (Math.abs(aimX) < 0.08) {
        // Natural cross-court default serve
        tx = player.x >= 0 ? -0.95 : 0.95;
      }
  
      let ty = oppSign * 5.6;
      let elevDeg = 48;
      let label = "GIAO CAO";
  
      if (shotType === "drop") {
        ty = oppSign * clamp(2.26 + (-aimY) * 0.45, 2.08, 2.85);
        elevDeg = 32;
        label = "GIAO NGAN";
      } else if (shotType === "smash") {
        ty = oppSign * clamp(5.3 + charge * 0.95, 4.7, 6.35);
        elevDeg = 27;
        label = "GIAO NHANH";
      } else {
        ty = oppSign * clamp(4.8 + charge * 1.45, 4.4, 6.4);
        elevDeg = 50;
        label = "GIAO CAO";
      }
  
      const dx = tx - s.x;
      const dy = ty - s.y;
      const horizDist = Math.max(1.5, Math.hypot(dx, dy));
      const netDist = horizDist * (Math.abs(s.y) / Math.abs(dy));
      const elevRad = (elevDeg * Math.PI) / 180;
      const speed = solveSpeedForDistance(s.z, elevRad, horizDist, netDist, 10, 62);
  
      const vHoriz = Math.cos(elevRad) * speed;
      s.vx = (dx / horizDist) * vHoriz;
      s.vy = (dy / horizDist) * vHoriz;
      s.vz = Math.sin(elevRad) * speed;
      s.lastHitter = player.id;
      s.hitCooldown = 0.2;
      s.netCooldown = 0;
      s.inPlay = true;
      s.trail = [];
  
      player.swingType = shotType;
      player.swingTimer = player.swingDuration;
      player.swingHitDone = true;
      player.swingHand = 1;
  
      state.phase = "PLAY";
      state.rallyCount = 1;
      updateShuttlePrediction();
  
      const kmh = Math.round(speed * 3.6);
      sound.playHit(0.42, false, true);
      spawnParticles(s.x, s.y, s.z, 7, "#e2e8f0", 0.7);
      shotBadge.textContent = label;
      speedReadout.textContent = kmh + " km/h";
      updateHud();
    }
  
    function startSwing(player, shotType, charge, aimX, aimY) {
      if (state.phase === "SERVE") {
        if (state.server === player.id) {
          executeServe(player, shotType, charge, aimX, aimY);
        }
        return;
      }
      if (state.phase !== "PLAY") return;
  
      player.swingType = shotType;
      player.swingTimer = player.swingDuration;
      player.swingHitDone = false;
      player.swingCharge = charge;
      player.swingAimX = aimX;
      player.swingAimY = aimY;
      player.swingHand = state.shuttle.x >= player.x ? 1 : -1;
  
      // Slight athletic lunge toward incoming shuttle on swing release
      if (state.shuttle.inPlay && state.shuttle.lastHitter !== player.id) {
        const dx = state.shuttle.x - player.x;
        const dy = state.shuttle.y - player.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 0.25 && dist < 2.2) {
          player.vx += (dx / dist) * 1.4;
          player.vy += (dy / dist) * 1.4;
        }
      }
  
      tryConnectSwing(player);
    }
  
    function tryConnectSwing(player) {
      if (player.swingHitDone || !player.swingType) return false;
      const s = state.shuttle;
      if (!s.inPlay || s.hitCooldown > 0 || s.lastHitter === player.id) return false;
  
      // Prevent hitting shuttle far over the opponent's net side
      if (player.id === 1 && s.y < -0.18) return false;
      if (player.id === 2 && s.y > 0.18) return false;
  
      const progress = 1 - player.swingTimer / player.swingDuration;
      if (progress > 0.82) return false;
  
      const horizDist = Math.hypot(s.x - player.x, s.y - player.y);
      const maxReach = player.swingType === "drop" ? 1.55 : 1.62;
      const maxZ = player.z + 2.75;
  
      if (horizDist > maxReach || s.z > maxZ) return false;
  
      const spatialQuality = clamp(1 - horizDist / (maxReach * 1.18), 0.42, 1);
      const timingQuality = clamp(1 - Math.abs(progress - 0.22) * 1.2, 0.55, 1);
      const quality = clamp(spatialQuality * 0.65 + timingQuality * 0.35, 0.45, 1);
  
      player.swingHitDone = true;
      applyShot3D(
        player,
        player.swingType,
        player.swingCharge,
        player.swingAimX,
        player.swingAimY,
        quality
      );
      return true;
    }
  
    function updatePlayerPhysics(player, moveX, moveY, dt) {
      const moveMag = Math.hypot(moveX, moveY);
      const nx = moveMag > 1 ? moveX / moveMag : moveX;
      const ny = moveMag > 1 ? moveY / moveMag : moveY;
  
      // Fatigue slows movement smoothly when stamina drops low
      const fatigueFactor = player.stamina < 25 ? 0.78 + (player.stamina / 25) * 0.22 : 1.0;
      const chargeSlow = player.id === 1 && input.charging ? 0.86 : 1.0;
      const effMaxSpeed = player.maxSpeed * fatigueFactor * chargeSlow;
  
      if (moveMag > 0.08) {
        player.vx += nx * player.accel * dt;
        player.vy += ny * player.accel * dt;
        const spd = Math.hypot(player.vx, player.vy);
        if (spd > effMaxSpeed) {
          player.vx = (player.vx / spd) * effMaxSpeed;
          player.vy = (player.vy / spd) * effMaxSpeed;
        }
  
        // Light sprint drain during play, mild recovery while moving slowly
        if (state.phase === "PLAY" && spd > effMaxSpeed * 0.82) {
          player.stamina = Math.max(0, player.stamina - 3.6 * dt);
        } else {
          player.stamina = Math.min(MAX_STAMINA, player.stamina + 4.5 * dt);
        }
      } else {
        const spd = Math.hypot(player.vx, player.vy);
        const decel = player.friction * dt;
        if (spd <= decel) {
          player.vx = 0;
          player.vy = 0;
        } else {
          player.vx -= (player.vx / spd) * decel;
          player.vy -= (player.vy / spd) * decel;
        }
  
        const regenRate = state.phase === "PLAY" ? 11.5 : 26.0;
        player.stamina = Math.min(MAX_STAMINA, player.stamina + regenRate * dt);
      }
  
      if (!player.onGround) {
        player.vz -= GRAVITY * dt;
        player.z += player.vz * dt;
        if (player.z <= 0) {
          player.z = 0;
          player.vz = 0;
          player.onGround = true;
        }
      }
  
      player.x += player.vx * dt;
      player.y += player.vy * dt;
  
      // Court boundaries per side
      player.x = clamp(player.x, -3.45, 3.45);
      if (player.id === 1) {
        const minY = state.phase === "SERVE" && state.server === 1 ? SHORT_SERVICE_L + 0.25 : 0.45;
        player.y = clamp(player.y, minY, HALF_COURT_L + 0.85);
      } else {
        const maxY = state.phase === "SERVE" && state.server === 2 ? -SHORT_SERVICE_L - 0.25 : -0.45;
        player.y = clamp(player.y, -HALF_COURT_L - 0.85, maxY);
      }
  
      const curSpeed = Math.hypot(player.vx, player.vy);
      if (player.onGround && curSpeed > 0.2) {
        player.stridePhase += curSpeed * dt * 3.4;
      }
  
      if (player.swingTimer > 0) {
        player.swingTimer = Math.max(0, player.swingTimer - dt);
        tryConnectSwing(player);
        if (player.swingTimer === 0) {
          player.swingType = null;
        }
      }
    }
  
    function updateAI(dt) {
      const ai = state.players[2];
      const p1 = state.players[1];
      const s = state.shuttle;
      const cfg = AI_PRESETS[state.difficulty];
  
      ai.maxSpeed = cfg.maxSpeed;
      ai.accel = cfg.accel;
  
      if (state.phase === "SERVE") {
        updatePlayerPhysics(ai, 0, 0, dt);
        if (state.server === 2) {
          state.aiServeTimer -= dt;
          if (state.aiServeTimer <= 0) {
            const r = Math.random();
            const serveType = r < 0.45 ? "drop" : (r < 0.78 ? "clear" : "smash");
            const aimX = (Math.random() - 0.5) * 1.4;
            executeServe(ai, serveType, 0.55 + Math.random() * 0.35, aimX, 0);
          }
        }
        return;
      }
  
      if (state.phase !== "PLAY") {
        updatePlayerPhysics(ai, 0, 0, dt);
        return;
      }
  
      if (s.lastHitter === 1 && state.aiPlan.plannedForRally !== state.rallyCount) {
        const sim = simulateFlight3D(s.x, s.y, s.z, s.vx, s.vy, s.vz, 2.8, 0.025);
        const errX = (Math.random() - 0.5) * 2 * cfg.errorRadius;
        const errY = (Math.random() - 0.5) * 2 * cfg.errorRadius;
  
        const clearlyOut =
          Math.abs(sim.landX) > SINGLES_HALF_W + 0.32 ||
          sim.landY < -HALF_COURT_L - 0.35;
  
        if (clearlyOut && Math.random() < (state.difficulty === "hard" ? 0.85 : 0.42)) {
          state.aiPlan.targetX = 0;
          state.aiPlan.targetY = -3.3;
          state.aiPlan.shotType = "leave";
        } else {
          state.aiPlan.targetX = clamp(sim.landX + errX, -3.15, 3.15);
          state.aiPlan.targetY = clamp(sim.landY + errY, -HALF_COURT_L - 0.3, -0.65);
  
          // Aim away from player's current X position
          const openSide = p1.x >= 0 ? -1 : 1;
          state.aiPlan.aimX = clamp(openSide * (0.45 + Math.random() * 0.45), -0.95, 0.95);
          state.aiPlan.aimY = (Math.random() - 0.5) * 0.7;
  
          const highMidCourt = sim.maxZ > 2.4 && state.aiPlan.targetY > -5.1;
          if (highMidCourt && ai.stamina >= SMASH_MIN_STAMINA + 6 && Math.random() < cfg.smashChance) {
            state.aiPlan.shotType = "smash";
            state.aiPlan.charge = 0.55 + Math.random() * 0.4;
          } else if ((state.aiPlan.targetY > -2.4 || p1.y > 4.6) && Math.random() < cfg.dropChance) {
            state.aiPlan.shotType = "drop";
            state.aiPlan.charge = 0.35 + Math.random() * 0.4;
          } else {
            state.aiPlan.shotType = "clear";
            state.aiPlan.charge = 0.55 + Math.random() * 0.38;
          }
        }
  
        state.aiPlan.reactionTimer = cfg.reactionDelay;
        state.aiPlan.plannedForRally = state.rallyCount;
      }
  
      let desX = 0;
      let desY = -3.35;
      if (s.lastHitter === 1) {
        if (state.aiPlan.reactionTimer > 0) {
          state.aiPlan.reactionTimer -= dt;
          desX = ai.x;
          desY = ai.y;
        } else {
          desX = state.aiPlan.targetX;
          desY = state.aiPlan.targetY;
        }
      }
  
      const dx = desX - ai.x;
      const dy = desY - ai.y;
      const dist = Math.hypot(dx, dy);
      let mx = 0;
      let my = 0;
      if (dist > 0.14) {
        mx = dx / dist;
        my = dy / dist;
      }
  
      updatePlayerPhysics(ai, mx, my, dt);
  
      if (s.lastHitter === 1 && state.aiPlan.shotType !== "leave" && s.y < 0.08 && ai.swingTimer <= 0) {
        const hDist = Math.hypot(s.x - ai.x, s.y - ai.y);
        if (hDist < 1.38 && s.z < 2.55) {
          const chosen = s.z < 1.4 && state.aiPlan.shotType === "smash" ? "clear" : state.aiPlan.shotType;
          startSwing(ai, chosen, state.aiPlan.charge, state.aiPlan.aimX, state.aiPlan.aimY);
        }
      }
    }
  
    function awardPoint(winnerId, reasonText) {
      state.phase = "POINT_END";
      state.pointPauseTimer = state.mode === "practice" ? 1.0 : 1.45;
      state.shuttle.inPlay = false;
      state.shuttle.hasPred = false;
  
      if (state.mode === "match") {
        state.scores[winnerId] += 1;
        state.server = winnerId;
      } else {
        state.server = 1;
      }
  
      const color = winnerId === 1 ? "#38bdf8" : "#fb923c";
      addCallout(
        reasonText,
        clamp(state.shuttle.x, -2.2, 2.2),
        clamp(state.shuttle.y, -4.5, 4.5),
        1.6,
        color,
        19,
        1.35
      );
      sound.playPoint(winnerId === 1);
      updateHud();
  
      if (state.mode === "match") {
        const s1 = state.scores[1];
        const s2 = state.scores[2];
        const maxS = Math.max(s1, s2);
        const diff = Math.abs(s1 - s2);
        if ((maxS >= 21 && diff >= 2) || maxS >= 30) {
          state.phase = "MATCH_OVER";
          const won = s1 > s2;
          modalTitle.textContent = won ? "BAN CHIEN THANG" : "BOT AI CHIEN THANG";
          modalDesc.textContent = "Ty so chung cuoc: " + s1 + " - " + s2 + ".";
          modalPrimaryBtn.textContent = "Choi van moi";
          overlayModal.classList.remove("hidden");
        }
      }
    }
  
    function updateShuttlePhysics(dt) {
      const s = state.shuttle;
  
      if (state.phase === "SERVE") {
        const srv = state.players[state.server];
        s.x = srv.x + (srv.id === 1 ? 0.24 : -0.24);
        s.y = srv.y - srv.side * 0.34;
        s.z = 1.04 + Math.sin(performance.now() * 0.005) * 0.025;
        return;
      }
  
      if (s.hitCooldown > 0) s.hitCooldown = Math.max(0, s.hitCooldown - dt);
      if (s.netCooldown > 0) s.netCooldown = Math.max(0, s.netCooldown - dt);
  
      if (!s.inPlay) {
        if (s.z > 0.04) {
          s.vz -= GRAVITY * dt;
          s.z = Math.max(0.04, s.z + s.vz * dt);
          s.x += s.vx * dt;
          s.y += s.vy * dt;
          s.vx *= Math.max(0, 1 - 6 * dt);
          s.vy *= Math.max(0, 1 - 6 * dt);
        }
        return;
      }
  
      const subDt = dt / PHYSICS_SUBSTEPS;
      for (let step = 0; step < PHYSICS_SUBSTEPS; step++) {
        const prevY = s.y;
        const spd = Math.hypot(s.vx, s.vy, s.vz);
        const drag = K_DRAG * spd;
  
        s.vx += -drag * s.vx * subDt;
        s.vy += -drag * s.vy * subDt;
        s.vz += (-GRAVITY - drag * s.vz) * subDt;
  
        s.x += s.vx * subDt;
        s.y += s.vy * subDt;
        s.z += s.vz * subDt;
  
        // 3D Net collision check at y = 0
        const crossedNet = (prevY > 0 && s.y <= 0) || (prevY < 0 && s.y >= 0);
        if (crossedNet && Math.abs(s.x) <= DOUBLES_HALF_W + 0.05 && s.netCooldown <= 0) {
          const netH = getNetHeightAt(s.x);
          if (s.z <= netH + 0.055) {
            s.netCooldown = 0.09;
            state.netWaveVel = clamp(s.vy * 0.4, -10, 10);
            state.netWaveX = s.x;
            sound.playNet();
  
            if (s.z >= netH - 0.07) {
              // Top tape net cord deflection
              const retain = 0.25 + Math.random() * 0.3;
              s.vx *= 0.5;
              s.vy *= retain;
              s.vz = Math.max(1.25 + Math.random() * 0.85, s.vz * 0.28);
              s.z = netH + 0.065;
              spawnParticles(s.x, 0, netH, 7, "#ffffff", 0.5);
              addCallout("AN MEP LUOI", s.x, 0, netH + 0.45, "#fde047", 15, 0.85);
              updateShuttlePrediction();
            } else {
              // Mesh stop & drop
              s.vx *= 0.15;
              s.vy = -s.vy * 0.16;
              s.vz = Math.min(s.vz * 0.2, 0.2);
              s.y = prevY > 0 ? 0.08 : -0.08;
              spawnParticles(s.x, 0, s.z, 6, "#cbd5e1", 0.4);
              updateShuttlePrediction();
            }
          }
        }
  
        // Floor landing & BWF singles IN/OUT check
        if (s.z <= 0.04) {
          s.z = 0.04;
          s.vz = 0;
          s.vx *= 0.25;
          s.vy *= 0.25;
          sound.playFloor();
  
          const insideX = Math.abs(s.x) <= SINGLES_HALF_W;
          const insideY = Math.abs(s.y) <= HALF_COURT_L;
          const isInside = insideX && insideY;
          const onAISide = s.y < 0;
          const onP1Side = s.y > 0;
  
          state.floorMarks.push({
            x: s.x,
            y: s.y,
            isInside,
            life: 2.3,
            maxLife: 2.3
          });
          spawnParticles(s.x, s.y, 0.05, 10, isInside ? "#4ade80" : "#f87171", 0.65);
  
          let winner = 1;
          let reason = "TRONG SAN";
          if (s.lastHitter === 1) {
            if (onAISide && isInside) {
              winner = 1;
              reason = "DIEM BAN";
            } else if (onP1Side) {
              winner = 2;
              reason = "KHONG QUA LUOI";
            } else {
              winner = 2;
              reason = "NGOAI SAN (OUT)";
            }
          } else {
            if (onP1Side && isInside) {
              winner = 2;
              reason = "DIEM AI";
            } else if (onAISide) {
              winner = 1;
              reason = "AI LOI LUOI";
            } else {
              winner = 1;
              reason = "AI DANH NGOAI";
            }
          }
  
          awardPoint(winner, reason);
          break;
        }
      }
  
      const curSpeed = Math.hypot(s.vx, s.vy, s.vz);
      s.trail.push({ x: s.x, y: s.y, z: s.z, speed: curSpeed });
      if (s.trail.length > 18) s.trail.shift();
    }
  
    function updateEffects(dt) {
      // Spring net vibration
      const acc = -190 * state.netWave - 9 * state.netWaveVel;
      state.netWaveVel += acc * dt;
      state.netWave += state.netWaveVel * dt;
  
      if (state.shakeMag > 0) {
        state.shakeMag = Math.max(0, state.shakeMag - dt * 26);
      }
  
      if (state.toastTimer > 0) {
        state.toastTimer -= dt;
        if (state.toastTimer <= 0) {
          statusToast.classList.add("hidden");
        }
      }
  
      for (let i = state.particles.length - 1; i >= 0; i--) {
        const p = state.particles[i];
        p.vz -= GRAVITY * 0.45 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z = Math.max(0.02, p.z + p.vz * dt);
        p.life -= dt;
        if (p.life <= 0) state.particles.splice(i, 1);
      }
  
      for (let i = state.rings.length - 1; i >= 0; i--) {
        const r = state.rings[i];
        r.life -= dt;
        const t = 1 - r.life / r.maxLife;
        r.radius = 0.12 + (r.maxRadius - 0.12) * t;
        if (r.life <= 0) state.rings.splice(i, 1);
      }
  
      for (let i = state.callouts.length - 1; i >= 0; i--) {
        const c = state.callouts[i];
        c.z += 0.42 * dt;
        c.life -= dt;
        if (c.life <= 0) state.callouts.splice(i, 1);
      }
  
      for (let i = state.floorMarks.length - 1; i >= 0; i--) {
        const m = state.floorMarks[i];
        m.life -= dt;
        if (m.life <= 0) state.floorMarks.splice(i, 1);
      }
    }
  
    function drawCourtLine(x1, y1, x2, y2, width = 2) {
      const a = project(x1, y1, 0);
      const b = project(x2, y2, 0);
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(a.sx, a.sy);
      ctx.lineTo(b.sx, b.sy);
      ctx.stroke();
    }
  
    function drawCourtQuad(x1, y1, x2, y2, fillStyle) {
      const p1 = project(x1, y1, 0);
      const p2 = project(x2, y1, 0);
      const p3 = project(x2, y2, 0);
      const p4 = project(x1, y2, 0);
      ctx.fillStyle = fillStyle;
      ctx.beginPath();
      ctx.moveTo(p1.sx, p1.sy);
      ctx.lineTo(p2.sx, p2.sy);
      ctx.lineTo(p3.sx, p3.sy);
      ctx.lineTo(p4.sx, p4.sy);
      ctx.closePath();
      ctx.fill();
    }
  
    function drawCourt() {
      // Dark stadium surround
      const bgGrad = ctx.createLinearGradient(0, 0, 0, view.h);
      bgGrad.addColorStop(0, "#0b1424");
      bgGrad.addColorStop(0.5, "#111e33");
      bgGrad.addColorStop(1, "#0c1524");
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, view.w, view.h);
  
      // Outer tournament rubber border
      drawCourtQuad(-3.95, -7.8, 3.95, 7.8, "#143a2e");
  
      // Main BWF court surface
      const topC = project(0, -HALF_COURT_L, 0);
      const botC = project(0, HALF_COURT_L, 0);
      const matGrad = ctx.createLinearGradient(0, topC.sy, 0, botC.sy);
      matGrad.addColorStop(0, "#15803d");
      matGrad.addColorStop(0.5, "#166534");
      matGrad.addColorStop(1, "#15803d");
      drawCourtQuad(-DOUBLES_HALF_W, -HALF_COURT_L, DOUBLES_HALF_W, HALF_COURT_L, matGrad);
  
      // Subtle highlight for singles play area
      drawCourtQuad(-SINGLES_HALF_W, -HALF_COURT_L, SINGLES_HALF_W, HALF_COURT_L, "rgba(255, 255, 255, 0.035)");
  
      // All official BWF court lines
      ctx.strokeStyle = "#f8fafc";
      ctx.lineCap = "square";
  
      // Doubles outer sidelines
      drawCourtLine(-DOUBLES_HALF_W, -HALF_COURT_L, -DOUBLES_HALF_W, HALF_COURT_L, 2.2);
      drawCourtLine(DOUBLES_HALF_W, -HALF_COURT_L, DOUBLES_HALF_W, HALF_COURT_L, 2.2);
  
      // Singles inner sidelines
      drawCourtLine(-SINGLES_HALF_W, -HALF_COURT_L, -SINGLES_HALF_W, HALF_COURT_L, 1.8);
      drawCourtLine(SINGLES_HALF_W, -HALF_COURT_L, SINGLES_HALF_W, HALF_COURT_L, 1.8);
  
      // Back boundary lines
      drawCourtLine(-DOUBLES_HALF_W, -HALF_COURT_L, DOUBLES_HALF_W, -HALF_COURT_L, 2.2);
      drawCourtLine(-DOUBLES_HALF_W, HALF_COURT_L, DOUBLES_HALF_W, HALF_COURT_L, 2.4);
  
      // Doubles long service lines (0.76m inside back boundary)
      drawCourtLine(-DOUBLES_HALF_W, -DOUBLES_LONG_SERVE_L, DOUBLES_HALF_W, -DOUBLES_LONG_SERVE_L, 1.6);
      drawCourtLine(-DOUBLES_HALF_W, DOUBLES_LONG_SERVE_L, DOUBLES_HALF_W, DOUBLES_LONG_SERVE_L, 1.8);
  
      // Short service lines (1.98m from net)
      drawCourtLine(-DOUBLES_HALF_W, -SHORT_SERVICE_L, DOUBLES_HALF_W, -SHORT_SERVICE_L, 1.9);
      drawCourtLine(-DOUBLES_HALF_W, SHORT_SERVICE_L, DOUBLES_HALF_W, SHORT_SERVICE_L, 2.0);
  
      // Center service lines (between short service line and back boundary)
      drawCourtLine(0, -HALF_COURT_L, 0, -SHORT_SERVICE_L, 1.7);
      drawCourtLine(0, SHORT_SERVICE_L, 0, HALF_COURT_L, 1.8);
  
      // Subtle net ground shadow line
      ctx.strokeStyle = "rgba(0, 0, 0, 0.38)";
      drawCourtLine(-DOUBLES_HALF_W, 0, DOUBLES_HALF_W, 0, 4);
  
      // Floor impact marks
      state.floorMarks.forEach((m) => {
        const alpha = clamp(m.life / m.maxLife, 0, 1);
        const pt = project(m.x, m.y, 0);
        ctx.fillStyle = m.isInside
          ? "rgba(74, 222, 128, " + (alpha * 0.85) + ")"
          : "rgba(248, 113, 113, " + (alpha * 0.85) + ")";
        ctx.beginPath();
        ctx.ellipse(pt.sx, pt.sy, pt.scale * 0.24, pt.scale * 0.12, 0, 0, Math.PI * 2);
        ctx.fill();
      });
    }
  
    function drawAimReticleAndLandingGuide() {
      const s = state.shuttle;
  
      // Show landing zone ring on player's side when incoming shuttle is descending
      if (s.inPlay && s.hasPred && s.lastHitter === 2 && s.predLandY > 0) {
        const lp = project(s.predLandX, s.predLandY, 0);
        const inside = Math.abs(s.predLandX) <= SINGLES_HALF_W && Math.abs(s.predLandY) <= HALF_COURT_L;
        ctx.save();
        ctx.strokeStyle = inside ? "rgba(56, 189, 248, 0.72)" : "rgba(248, 113, 113, 0.72)";
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.ellipse(lp.sx, lp.sy, lp.scale * 0.42, lp.scale * 0.22, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
  
      // Live aim target on AI's court while holding a shot button
      if (input.charging && input.chargeShot && (state.phase === "PLAY" || (state.phase === "SERVE" && state.server === 1))) {
        const p1 = state.players[1];
        const tgt = computeAimTarget(p1, input.chargeShot, input.chargeLevel, input.aimX, input.aimY);
        const tp = project(tgt.tx, tgt.ty, 0);
        const startP = project(p1.x, p1.y, 0);
  
        let color = "#38bdf8";
        if (input.chargeShot === "drop") color = "#4ade80";
        if (input.chargeShot === "smash") {
          color = p1.stamina < SMASH_MIN_STAMINA ? "#ef4444" : "#facc15";
        }
  
        ctx.save();
        // Dashed directional aim guide line
        ctx.strokeStyle = color;
        ctx.globalAlpha = 0.42;
        ctx.lineWidth = 1.8;
        ctx.setLineDash([6, 6]);
        ctx.beginPath();
        ctx.moveTo(startP.sx, startP.sy);
        ctx.lineTo(tp.sx, tp.sy);
        ctx.stroke();
        ctx.setLineDash([]);
  
        // Target landing ring
        ctx.globalAlpha = 0.92;
        ctx.lineWidth = 2.4;
        const radX = tp.scale * (0.34 + input.chargeLevel * 0.16);
        const radY = radX * 0.52;
        ctx.beginPath();
        ctx.ellipse(tp.sx, tp.sy, radX, radY, 0, 0, Math.PI * 2);
        ctx.stroke();
  
        ctx.fillStyle = color;
        ctx.globalAlpha = 0.22;
        ctx.fill();
  
        // Crosshair tick marks
        ctx.globalAlpha = 0.95;
        ctx.beginPath();
        ctx.moveTo(tp.sx - radX * 0.55, tp.sy);
        ctx.lineTo(tp.sx + radX * 0.55, tp.sy);
        ctx.moveTo(tp.sx, tp.sy - radY * 0.65);
        ctx.lineTo(tp.sx, tp.sy + radY * 0.65);
        ctx.stroke();
        ctx.restore();
      }
    }
  
    function drawNet() {
      const leftBase = project(-DOUBLES_HALF_W, 0, 0);
      const rightBase = project(DOUBLES_HALF_W, 0, 0);
      const leftTop = project(-DOUBLES_HALF_W, 0, NET_POST_H);
      const rightTop = project(DOUBLES_HALF_W, 0, NET_POST_H);
  
      // Posts
      ctx.strokeStyle = "#cbd5e1";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(leftBase.sx, leftBase.sy);
      ctx.lineTo(leftTop.sx, leftTop.sy);
      ctx.moveTo(rightBase.sx, rightBase.sy);
      ctx.lineTo(rightTop.sx, rightTop.sy);
      ctx.stroke();
  
      // Semi-transparent net body mesh
      const cols = 20;
      const rows = 5;
      const netBottomZ = 0.76;
  
      ctx.save();
      ctx.fillStyle = "rgba(15, 23, 42, 0.34)";
      ctx.beginPath();
      for (let i = 0; i <= cols; i++) {
        const x = -DOUBLES_HALF_W + (i / cols) * (DOUBLES_HALF_W * 2);
        const distWave = Math.exp(-Math.pow((x - state.netWaveX) * 0.9, 2));
        const yOff = state.netWave * 0.08 * distWave;
        const p = project(x, yOff, getNetHeightAt(x));
        if (i === 0) ctx.moveTo(p.sx, p.sy);
        else ctx.lineTo(p.sx, p.sy);
      }
      for (let i = cols; i >= 0; i--) {
        const x = -DOUBLES_HALF_W + (i / cols) * (DOUBLES_HALF_W * 2);
        const p = project(x, 0, netBottomZ);
        ctx.lineTo(p.sx, p.sy);
      }
      ctx.closePath();
      ctx.fill();
  
      // Horizontal mesh strings
      ctx.strokeStyle = "rgba(226, 232, 240, 0.36)";
      ctx.lineWidth = 1;
      for (let r = 0; r <= rows; r++) {
        const t = r / rows;
        ctx.beginPath();
        for (let i = 0; i <= cols; i++) {
          const x = -DOUBLES_HALF_W + (i / cols) * (DOUBLES_HALF_W * 2);
          const h = netBottomZ + t * (getNetHeightAt(x) - netBottomZ);
          const distWave = Math.exp(-Math.pow((x - state.netWaveX) * 0.9, 2));
          const yOff = state.netWave * 0.08 * distWave * Math.sin(t * Math.PI);
          const p = project(x, yOff, h);
          if (i === 0) ctx.moveTo(p.sx, p.sy);
          else ctx.lineTo(p.sx, p.sy);
        }
        ctx.stroke();
      }
  
      // Vertical mesh strings
      for (let i = 1; i < cols; i++) {
        const x = -DOUBLES_HALF_W + (i / cols) * (DOUBLES_HALF_W * 2);
        const pBot = project(x, 0, netBottomZ);
        const pTop = project(x, 0, getNetHeightAt(x));
        ctx.beginPath();
        ctx.moveTo(pBot.sx, pBot.sy);
        ctx.lineTo(pTop.sx, pTop.sy);
        ctx.stroke();
      }
  
      // White top net tape
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      for (let i = 0; i <= cols; i++) {
        const x = -DOUBLES_HALF_W + (i / cols) * (DOUBLES_HALF_W * 2);
        const distWave = Math.exp(-Math.pow((x - state.netWaveX) * 0.9, 2));
        const yOff = state.netWave * 0.07 * distWave;
        const p = project(x, yOff, getNetHeightAt(x));
        if (i === 0) ctx.moveTo(p.sx, p.sy);
        else ctx.lineTo(p.sx, p.sy);
      }
      ctx.stroke();
      ctx.restore();
    }
  
    function drawPlayer(p) {
      const footP = project(p.x, p.y, 0);
      const bodyBase = project(p.x, p.y, p.z);
      const sc = bodyBase.scale;
  
      // Ground shadow
      const shadowFade = clamp(1 - p.z * 0.35, 0.4, 1);
      ctx.fillStyle = "rgba(0, 0, 0, " + (0.38 * shadowFade) + ")";
      ctx.beginPath();
      ctx.ellipse(footP.sx, footP.sy, footP.scale * 0.36 * shadowFade, footP.scale * 0.17 * shadowFade, 0, 0, Math.PI * 2);
      ctx.fill();
  
      // Subtle underfoot charge / stamina ring for Player 1
      if (p.id === 1 && (input.charging || p.stamina < 30)) {
        ctx.save();
        const ringR = footP.scale * 0.54;
        ctx.strokeStyle = input.charging
          ? (input.chargeShot === "smash" ? "#facc15" : (input.chargeShot === "drop" ? "#4ade80" : "#38bdf8"))
          : "#ef4444";
        ctx.lineWidth = 2.6;
        const arcEnd = input.charging ? Math.PI * 2 * Math.max(0.08, input.chargeLevel) : Math.PI * 2 * (p.stamina / MAX_STAMINA);
        ctx.beginPath();
        ctx.ellipse(footP.sx, footP.sy, ringR, ringR * 0.48, 0, -Math.PI / 2, -Math.PI / 2 + arcEnd);
        ctx.stroke();
        ctx.restore();
      }
  
      const hipP = project(p.x, p.y, p.z + 0.88);
      const shP = project(p.x, p.y, p.z + 1.42);
      const headP = project(p.x, p.y, p.z + 1.66);
  
      const stride = p.onGround ? Math.sin(p.stridePhase) * clamp(Math.hypot(p.vx, p.vy) / 3.5, 0, 1) : 0.35;
      const legSpread = sc * 0.15;
      const stepShift = stride * sc * 0.14;
  
      ctx.save();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
  
      // Legs
      ctx.strokeStyle = "#e2e8f0";
      ctx.lineWidth = Math.max(3, sc * 0.11);
      ctx.beginPath();
      ctx.moveTo(hipP.sx - legSpread * 0.6, hipP.sy);
      ctx.lineTo(bodyBase.sx - legSpread, bodyBase.sy - stepShift);
      ctx.moveTo(hipP.sx + legSpread * 0.6, hipP.sy);
      ctx.lineTo(bodyBase.sx + legSpread, bodyBase.sy + stepShift);
      ctx.stroke();
  
      // Shoes
      ctx.fillStyle = p.racketColor;
      ctx.fillRect(bodyBase.sx - legSpread - sc * 0.08, bodyBase.sy - stepShift - sc * 0.04, sc * 0.16, sc * 0.08);
      ctx.fillRect(bodyBase.sx + legSpread - sc * 0.08, bodyBase.sy + stepShift - sc * 0.04, sc * 0.16, sc * 0.08);
  
      // Shorts
      ctx.fillStyle = "#1e293b";
      ctx.beginPath();
      ctx.moveTo(hipP.sx - sc * 0.19, hipP.sy - sc * 0.04);
      ctx.lineTo(hipP.sx + sc * 0.19, hipP.sy - sc * 0.04);
      ctx.lineTo(hipP.sx + sc * 0.22, hipP.sy + sc * 0.22);
      ctx.lineTo(hipP.sx - sc * 0.22, hipP.sy + sc * 0.22);
      ctx.closePath();
      ctx.fill();
  
      // Torso Jersey
      ctx.fillStyle = p.jerseyColor;
      ctx.beginPath();
      ctx.moveTo(hipP.sx - sc * 0.18, hipP.sy);
      ctx.lineTo(hipP.sx + sc * 0.18, hipP.sy);
      ctx.lineTo(shP.sx + sc * 0.24, shP.sy);
      ctx.lineTo(shP.sx - sc * 0.24, shP.sy);
      ctx.closePath();
      ctx.fill();
  
      // Jersey accent trim
      ctx.strokeStyle = p.trimColor;
      ctx.lineWidth = Math.max(1.5, sc * 0.05);
      ctx.beginPath();
      ctx.moveTo(shP.sx - sc * 0.16, shP.sy + sc * 0.08);
      ctx.lineTo(shP.sx + sc * 0.16, shP.sy + sc * 0.08);
      ctx.stroke();
  
      // Head
      ctx.fillStyle = "#f1c29b";
      ctx.beginPath();
      ctx.arc(headP.sx, headP.sy, sc * 0.17, 0, Math.PI * 2);
      ctx.fill();
  
      // Hair / Headband
      ctx.fillStyle = p.id === 1 ? "#0f172a" : "#1e293b";
      ctx.beginPath();
      ctx.arc(headP.sx, headP.sy - sc * 0.03, sc * 0.165, Math.PI, Math.PI * 2);
      ctx.fill();
  
      // Racket arm & dynamic swing arc
      const handSide = p.swingTimer > 0 ? p.swingHand : (p.id === 1 ? 1 : -1);
      const shX = shP.sx + handSide * sc * 0.22;
      const shY = shP.sy + sc * 0.06;
  
      let armAngle = handSide === 1 ? -0.4 : Math.PI + 0.4;
      if (p.id === 1 && input.charging) {
        // Wind-up ready pose while holding charge
        armAngle = handSide === 1 ? -1.1 - input.chargeLevel * 0.65 : Math.PI + 1.1 + input.chargeLevel * 0.65;
      } else if (p.swingTimer > 0) {
        const prog = 1 - p.swingTimer / p.swingDuration;
        const startA = handSide === 1 ? -1.95 : -1.18;
        const endA = handSide === 1 ? 0.95 : Math.PI - 0.95;
        armAngle = startA + (endA - startA) * clamp(prog / 0.42, 0, 1);
      }
  
      const armLen = sc * 0.42;
      const handX = shX + Math.cos(armAngle) * armLen;
      const handY = shY + Math.sin(armAngle) * armLen;
  
      ctx.strokeStyle = "#f1c29b";
      ctx.lineWidth = Math.max(2.5, sc * 0.085);
      ctx.beginPath();
      ctx.moveTo(shX, shY);
      ctx.lineTo(handX, handY);
      ctx.stroke();
  
      // Racket shaft and oval head
      const shaftLen = sc * 0.46;
      const headCx = handX + Math.cos(armAngle) * (shaftLen + sc * 0.18);
      const headCy = handY + Math.sin(armAngle) * (shaftLen + sc * 0.18);
  
      ctx.strokeStyle = "#e2e8f0";
      ctx.lineWidth = Math.max(1.5, sc * 0.035);
      ctx.beginPath();
      ctx.moveTo(handX, handY);
      ctx.lineTo(handX + Math.cos(armAngle) * shaftLen, handY + Math.sin(armAngle) * shaftLen);
      ctx.stroke();
  
      ctx.save();
      ctx.translate(headCx, headCy);
      ctx.rotate(armAngle);
      ctx.fillStyle = "rgba(255, 255, 255, 0.16)";
      ctx.strokeStyle = p.racketColor;
      ctx.lineWidth = Math.max(1.8, sc * 0.045);
      ctx.beginPath();
      ctx.ellipse(0, 0, sc * 0.19, sc * 0.13, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
  
      // Smash trail blur on racket
      if (p.swingTimer > p.swingDuration * 0.45 && p.swingType === "smash") {
        ctx.strokeStyle = "rgba(250, 204, 21, 0.45)";
        ctx.lineWidth = Math.max(3, sc * 0.1);
        ctx.beginPath();
        ctx.arc(shX, shY, sc * 0.85, armAngle - handSide * 0.85, armAngle, handSide < 0);
        ctx.stroke();
      }
  
      ctx.restore();
    }
  
    function drawShuttle() {
      const s = state.shuttle;
  
      // Ground shadow directly beneath shuttle
      const groundP = project(s.x, s.y, 0);
      const shadowAlpha = clamp(0.45 - s.z * 0.055, 0.1, 0.45);
      const shadowRad = clamp(0.18 - s.z * 0.015, 0.07, 0.18) * groundP.scale;
      ctx.fillStyle = "rgba(0, 0, 0, " + shadowAlpha + ")";
      ctx.beginPath();
      ctx.ellipse(groundP.sx, groundP.sy, shadowRad, shadowRad * 0.55, 0, 0, Math.PI * 2);
      ctx.fill();
  
      // Ribbon trail
      if (s.inPlay && s.trail.length > 2) {
        for (let i = 1; i < s.trail.length; i++) {
          const a = project(s.trail[i - 1].x, s.trail[i - 1].y, s.trail[i - 1].z);
          const b = project(s.trail[i].x, s.trail[i].y, s.trail[i].z);
          const ratio = i / s.trail.length;
          const fast = s.trail[i].speed > 42;
          ctx.strokeStyle = fast
            ? "rgba(250, 204, 21, " + (ratio * 0.78) + ")"
            : "rgba(241, 245, 249, " + (ratio * 0.48) + ")";
          ctx.lineWidth = Math.max(1.2, ratio * (fast ? 6.2 : 3.4));
          ctx.beginPath();
          ctx.moveTo(a.sx, a.sy);
          ctx.lineTo(b.sx, b.sy);
          ctx.stroke();
        }
      }
  
      const sp = project(s.x, s.y, s.z);
      const sc = clamp(sp.scale * 0.022, 0.7, 1.35);
  
      // Off-top ceiling arrow for super high clears
      if (sp.sy < 14) {
        ctx.save();
        ctx.fillStyle = "#fde047";
        ctx.beginPath();
        ctx.moveTo(sp.sx, 5);
        ctx.lineTo(sp.sx - 6, 15);
        ctx.lineTo(sp.sx + 6, 15);
        ctx.closePath();
        ctx.fill();
        ctx.font = "800 10px Segoe UI, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(s.z.toFixed(1) + "m", sp.sx, 26);
        ctx.restore();
        return;
      }
  
      // Orient shuttlecock along projected 2D travel direction
      let screenAngle = Math.PI / 2;
      if (s.inPlay) {
        const nextP = project(s.x + s.vx * 0.02, s.y + s.vy * 0.02, s.z + s.vz * 0.02);
        screenAngle = Math.atan2(nextP.sy - sp.sy, nextP.sx - sp.sx);
      }
  
      ctx.save();
      ctx.translate(sp.sx, sp.sy);
      ctx.rotate(screenAngle);
      ctx.scale(sc, sc);
  
      // Feathered skirt
      ctx.fillStyle = "#f8fafc";
      ctx.strokeStyle = "#cbd5e1";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(2, -3);
      ctx.lineTo(-12, -7);
      ctx.lineTo(-10.5, 0);
      ctx.lineTo(-12, 7);
      ctx.lineTo(2, 3);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
  
      // Red collar band
      ctx.fillStyle = "#ef4444";
      ctx.fillRect(0.5, -3.2, 2.2, 6.4);
  
      // Cork nose
      ctx.fillStyle = "#fffbeb";
      ctx.beginPath();
      ctx.arc(3.5, 0, 3.6, -Math.PI / 2, Math.PI / 2);
      ctx.fill();
  
      ctx.restore();
    }
  
    function drawEffects() {
      state.rings.forEach((r) => {
        const p = project(r.x, r.y, r.z);
        const alpha = clamp(r.life / r.maxLife, 0, 1);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = r.color;
        ctx.lineWidth = 2.8 * alpha;
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, r.radius * p.scale, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      });
  
      state.particles.forEach((pt) => {
        const p = project(pt.x, pt.y, pt.z);
        const alpha = clamp(pt.life / pt.maxLife, 0, 1);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = pt.color;
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, pt.size, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      });
  
      state.callouts.forEach((c) => {
        const p = project(c.x, c.y, c.z);
        const alpha = clamp(c.life / c.maxLife, 0, 1);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.font = "900 " + c.size + "px Segoe UI, sans-serif";
        ctx.textAlign = "center";
        ctx.lineWidth = 4;
        ctx.strokeStyle = "rgba(7, 12, 20, 0.9)";
        ctx.strokeText(c.text, p.sx, p.sy);
        ctx.fillStyle = c.color;
        ctx.fillText(c.text, p.sx, p.sy);
        ctx.restore();
      });
    }
  
    function render() {
      ctx.save();
      if (state.shakeMag > 0.2) {
        ctx.translate((Math.random() - 0.5) * state.shakeMag, (Math.random() - 0.5) * state.shakeMag);
      }
  
      drawCourt();
      drawAimReticleAndLandingGuide();
  
      // Depth-ordered rendering: AI -> far shuttle -> Net -> near shuttle -> Player
      drawPlayer(state.players[2]);
      if (state.shuttle.y < 0) drawShuttle();
      drawNet();
      if (state.shuttle.y >= 0) drawShuttle();
      drawPlayer(state.players[1]);
  
      drawEffects();
      ctx.restore();
    }
  
    let lastTime = performance.now();
  
    function tick(now) {
      const dt = Math.min((now - lastTime) / 1000, 0.04);
      lastTime = now;
  
      if (!state.paused && state.phase !== "MATCH_OVER") {
        // Charge ramp while holding shot button
        if (input.charging) {
          const chargeSpeed = input.chargeShot === "drop" ? 1.55 : 1.35;
          input.chargeLevel = clamp(input.chargeLevel + chargeSpeed * dt, 0.15, 1.0);
          updateChargeUI();
        }
  
        if (state.hitStopTimer > 0) {
          state.hitStopTimer -= dt;
        } else {
          let mx = input.moveX;
          let my = input.moveY;
          if (input.keyLeft) mx -= 1;
          if (input.keyRight) mx += 1;
          if (input.keyUp) my -= 1;
          if (input.keyDown) my += 1;
  
          updatePlayerPhysics(state.players[1], mx, my, dt);
          updateAI(dt);
          updateShuttlePhysics(dt);
          updateEffects(dt);
          updateHud();
  
          if (state.phase === "POINT_END") {
            state.pointPauseTimer -= dt;
            if (state.pointPauseTimer <= 0) {
              resetPositionsForServe();
            }
          }
        }
      }
  
      render();
      requestAnimationFrame(tick);
    }
  
    // Virtual Analog Joystick (Multi-touch safe via Pointer Events)
    const JOY_MAX_RADIUS = 38;
  
    function updateJoystickFromPointer(clientX, clientY) {
      const rect = joystickBase.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      const dx = clientX - cx;
      const dy = clientY - cy;
      const dist = Math.hypot(dx, dy);
      const clamped = Math.min(dist, JOY_MAX_RADIUS);
      const angle = Math.atan2(dy, dx);
  
      const kx = dist > 0.01 ? Math.cos(angle) * clamped : 0;
      const ky = dist > 0.01 ? Math.sin(angle) * clamped : 0;
      joystickKnob.style.transform = "translate(" + kx.toFixed(1) + "px, " + ky.toFixed(1) + "px)";
  
      const norm = clamped / JOY_MAX_RADIUS;
      if (norm < 0.12) {
        input.moveX = 0;
        input.moveY = 0;
      } else {
        input.moveX = (kx / JOY_MAX_RADIUS);
        input.moveY = (ky / JOY_MAX_RADIUS);
      }
    }
  
    joystickBase.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      sound.unlock();
      if (input.joyPointerId !== null) return;
      input.joyPointerId = e.pointerId;
      joystickBase.setPointerCapture(e.pointerId);
      updateJoystickFromPointer(e.clientX, e.clientY);
    });
  
    joystickBase.addEventListener("pointermove", (e) => {
      if (e.pointerId !== input.joyPointerId) return;
      e.preventDefault();
      updateJoystickFromPointer(e.clientX, e.clientY);
    });
  
    function releaseJoystick(e) {
      if (e.pointerId !== input.joyPointerId) return;
      input.joyPointerId = null;
      input.moveX = 0;
      input.moveY = 0;
      joystickKnob.style.transform = "translate(0px, 0px)";
    }
  
    joystickBase.addEventListener("pointerup", releaseJoystick);
    joystickBase.addEventListener("pointercancel", releaseJoystick);
  
    // Hold-to-charge + Drag-to-aim Shot Pads
    const AIM_DRAG_MAX = 36;
  
    function bindShotPad(btnEl) {
      const shotType = btnEl.dataset.shot;
  
      btnEl.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        sound.unlock();
        if (state.paused || state.phase === "MATCH_OVER") return;
        if (input.charging) return;
  
        input.charging = true;
        input.chargeShot = shotType;
        input.chargePointerId = e.pointerId;
        input.chargeStartX = e.clientX;
        input.chargeStartY = e.clientY;
        input.chargeLevel = 0.22;
        input.aimX = 0;
        input.aimY = 0;
        input.activePadEl = btnEl;
  
        btnEl.setPointerCapture(e.pointerId);
        updateChargeUI();
      });
  
      btnEl.addEventListener("pointermove", (e) => {
        if (!input.charging || e.pointerId !== input.chargePointerId) return;
        e.preventDefault();
        const dx = e.clientX - input.chargeStartX;
        const dy = e.clientY - input.chargeStartY;
        input.aimX = clamp(dx / AIM_DRAG_MAX, -1, 1);
        input.aimY = clamp(dy / AIM_DRAG_MAX, -1, 1);
        updateChargeUI();
      });
  
      function finishShot(e) {
        if (!input.charging || e.pointerId !== input.chargePointerId) return;
        const finalType = input.chargeShot;
        const finalCharge = input.chargeLevel;
        const finalAimX = input.aimX;
        const finalAimY = input.aimY;
  
        input.charging = false;
        input.chargeShot = null;
        input.chargePointerId = null;
        input.chargeLevel = 0;
        input.aimX = 0;
        input.aimY = 0;
        input.activePadEl = null;
        updateChargeUI();
  
        startSwing(state.players[1], finalType, finalCharge, finalAimX, finalAimY);
      }
  
      btnEl.addEventListener("pointerup", finishShot);
      btnEl.addEventListener("pointercancel", finishShot);
    }
  
    bindShotPad(btnSmash);
    bindShotPad(btnDrop);
    bindShotPad(btnClear);
  
    // Keyboard fallback for desktop testing
    window.addEventListener("keydown", (e) => {
      if (e.code === "KeyA" || e.code === "ArrowLeft") input.keyLeft = true;
      if (e.code === "KeyD" || e.code === "ArrowRight") input.keyRight = true;
      if (e.code === "KeyW" || e.code === "ArrowUp") input.keyUp = true;
      if (e.code === "KeyS" || e.code === "ArrowDown") input.keyDown = true;
  
      if (!e.repeat && !state.paused && state.phase !== "MATCH_OVER") {
        if (e.code === "KeyJ") {
          input.charging = true;
          input.chargeShot = "clear";
          input.chargeLevel = 0.25;
          input.activePadEl = btnClear;
          updateChargeUI();
        } else if (e.code === "KeyK") {
          input.charging = true;
          input.chargeShot = "smash";
          input.chargeLevel = 0.25;
          input.activePadEl = btnSmash;
          updateChargeUI();
        } else if (e.code === "KeyL") {
          input.charging = true;
          input.chargeShot = "drop";
          input.chargeLevel = 0.25;
          input.activePadEl = btnDrop;
          updateChargeUI();
        }
      }
    });
  
    window.addEventListener("keyup", (e) => {
      if (e.code === "KeyA" || e.code === "ArrowLeft") input.keyLeft = false;
      if (e.code === "KeyD" || e.code === "ArrowRight") input.keyRight = false;
      if (e.code === "KeyW" || e.code === "ArrowUp") input.keyUp = false;
      if (e.code === "KeyS" || e.code === "ArrowDown") input.keyDown = false;
  
      if (input.charging && input.chargePointerId === null) {
        if (
          (e.code === "KeyJ" && input.chargeShot === "clear") ||
          (e.code === "KeyK" && input.chargeShot === "smash") ||
          (e.code === "KeyL" && input.chargeShot === "drop")
        ) {
          const t = input.chargeShot;
          const c = input.chargeLevel;
          const ax = (input.keyRight ? 0.75 : 0) - (input.keyLeft ? 0.75 : 0);
          const ay = (input.keyDown ? 0.5 : 0) - (input.keyUp ? 0.5 : 0);
          input.charging = false;
          input.chargeShot = null;
          input.chargeLevel = 0;
          input.activePadEl = null;
          updateChargeUI();
          startSwing(state.players[1], t, c, ax, ay);
        }
      }
    });
  
    function togglePause() {
      if (state.phase === "MATCH_OVER") return;
      state.paused = !state.paused;
      pauseBtn.textContent = state.paused ? "Tiep" : "Dung";
      if (state.paused) {
        modalTitle.textContent = "TAM DUNG";
        modalDesc.textContent = "Nhan Tiep tuc de quay lai tran dau.";
        modalPrimaryBtn.textContent = "Tiep tuc";
        overlayModal.classList.remove("hidden");
      } else {
        overlayModal.classList.add("hidden");
      }
    }
  
    modeSelect.addEventListener("change", () => {
      state.mode = modeSelect.value;
      resetMatch();
    });
  
    difficultySelect.addEventListener("change", () => {
      state.difficulty = difficultySelect.value;
    });
  
    soundBtn.addEventListener("click", () => {
      sound.enabled = !sound.enabled;
      soundBtn.classList.toggle("active", sound.enabled);
      soundBtn.textContent = sound.enabled ? "Am: Bat" : "Am: Tat";
    });
  
    pauseBtn.addEventListener("click", togglePause);
    restartBtn.addEventListener("click", resetMatch);
    modalPrimaryBtn.addEventListener("click", () => {
      if (state.phase === "MATCH_OVER") resetMatch();
      else togglePause();
    });
    modalRestartBtn.addEventListener("click", resetMatch);
  
    window.addEventListener("resize", resizeCanvas);
    resizeCanvas();
    resetMatch();
    requestAnimationFrame(tick);
  })();
  