export type ShotButtonType = 'clear' | 'drop' | 'smash';

export interface ActiveChargeState {
  active: boolean;
  shotType: ShotButtonType;
  powerRatio: number;
  aimOffsetX: number;
  aimOffsetZ: number;
}

export interface ReleasedShotCommand {
  shotType: ShotButtonType;
  powerRatio: number;
  aimOffsetX: number;
  aimOffsetZ: number;
  timestamp: number;
}

export interface InputSnapshot {
  moveX: number;
  moveZ: number;
  charge: ActiveChargeState | null;
  pendingRelease: ReleasedShotCommand | null;
}

export interface InputControllerOptions {
  joystickZone: HTMLElement;
  joystickBase: HTMLElement;
  joystickKnob: HTMLElement;
  buttons: Record<ShotButtonType, HTMLElement>;
  jumpButton: HTMLElement;
  onFirstInteraction?: () => void;
}

const JOYSTICK_MAX_RADIUS = 54;
const JOYSTICK_DEADZONE = 0.1;
const SHOT_DRAG_RADIUS = 68;
const BASE_CHARGE_FULL_SEC = 0.65;

function isTypingElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

export class InputController {
  private readonly joystickZone: HTMLElement;
  private readonly joystickBase: HTMLElement;
  private readonly joystickKnob: HTMLElement;
  private readonly buttons: Record<ShotButtonType, HTMLElement>;
  private readonly jumpButton: HTMLElement;
  private readonly onFirstInteraction?: () => void;

  private joystickPointerId: number | null = null;
  private joyOriginX = 0;
  private joyOriginY = 0;
  private joyMoveX = 0;
  private joyMoveZ = 0;

  private shotPointerId: number | null = null;
  private shotOriginX = 0;
  private shotOriginY = 0;
  private activeCharge: ActiveChargeState | null = null;
  private pendingRelease: ReleasedShotCommand | null = null;

  private jumpPointerId: number | null = null;
  private pendingJump = false;

  private keysDown = new Set<string>();
  private keyShotActive: ShotButtonType | null = null;
  private interacted = false;
  private enabled = false;
  private chargeSpeedMult = 1.0;

  private readonly boundJoyDown: (e: PointerEvent) => void;
  private readonly boundJoyMove: (e: PointerEvent) => void;
  private readonly boundJoyUp: (e: PointerEvent) => void;
  private readonly boundJumpDown: (e: PointerEvent) => void;
  private readonly boundJumpUp: (e: PointerEvent) => void;
  private readonly boundKeyDown: (e: KeyboardEvent) => void;
  private readonly boundKeyUp: (e: KeyboardEvent) => void;
  private readonly boundWindowBlur: () => void;
  private readonly buttonHandlers: Array<{
    el: HTMLElement;
    down: (e: PointerEvent) => void;
    move: (e: PointerEvent) => void;
    up: (e: PointerEvent) => void;
  }> = [];

  constructor(options: InputControllerOptions) {
    this.joystickZone = options.joystickZone;
    this.joystickBase = options.joystickBase;
    this.joystickKnob = options.joystickKnob;
    this.buttons = options.buttons;
    this.jumpButton = options.jumpButton;
    this.onFirstInteraction = options.onFirstInteraction;

    this.boundJoyDown = (e) => this.handleJoyDown(e);
    this.boundJoyMove = (e) => this.handleJoyMove(e);
    this.boundJoyUp = (e) => this.handleJoyUp(e);
    this.boundJumpDown = (e) => this.handleJumpDown(e);
    this.boundJumpUp = (e) => this.handleJumpUp(e);
    this.boundKeyDown = (e) => this.handleKeyDown(e);
    this.boundKeyUp = (e) => this.handleKeyUp(e);
    this.boundWindowBlur = () => this.reset();

    this.joystickZone.addEventListener('pointerdown', this.boundJoyDown);
    this.joystickZone.addEventListener('pointermove', this.boundJoyMove);
    this.joystickZone.addEventListener('pointerup', this.boundJoyUp);
    this.joystickZone.addEventListener('pointercancel', this.boundJoyUp);
    this.joystickZone.addEventListener('lostpointercapture', this.boundJoyUp);

    this.jumpButton.addEventListener('pointerdown', this.boundJumpDown);
    this.jumpButton.addEventListener('pointerup', this.boundJumpUp);
    this.jumpButton.addEventListener('pointercancel', this.boundJumpUp);
    this.jumpButton.addEventListener('lostpointercapture', this.boundJumpUp);

    const shotTypes: ShotButtonType[] = ['clear', 'drop', 'smash'];
    for (const type of shotTypes) {
      const el = this.buttons[type];
      const down = (e: PointerEvent) => this.handleShotDown(type, el, e);
      const move = (e: PointerEvent) => this.handleShotMove(e);
      const up = (e: PointerEvent) => this.handleShotUp(e);

      el.addEventListener('pointerdown', down);
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
      el.addEventListener('lostpointercapture', up);

      this.buttonHandlers.push({ el, down, move, up });
    }

    window.addEventListener('keydown', this.boundKeyDown);
    window.addEventListener('keyup', this.boundKeyUp);
    window.addEventListener('blur', this.boundWindowBlur);
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.reset();
    }
  }

  public setChargeSpeedMultiplier(mult: number): void {
    this.chargeSpeedMult = Math.max(0.75, Math.min(1.6, mult));
  }

  private notifyFirstInteraction(): void {
    if (!this.interacted) {
      this.interacted = true;
      this.onFirstInteraction?.();
    }
  }

  private handleJoyDown(e: PointerEvent): void {
    if (!this.enabled || this.joystickPointerId !== null) {
      return;
    }
    this.notifyFirstInteraction();
    e.preventDefault();
    this.joystickPointerId = e.pointerId;
    try {
      this.joystickZone.setPointerCapture(e.pointerId);
    } catch {
      // Ignore capture failure on synthetic events
    }

    const rect = this.joystickZone.getBoundingClientRect();
    this.joyOriginX = e.clientX;
    this.joyOriginY = e.clientY;

    const localX = Math.max(48, Math.min(rect.width - 48, e.clientX - rect.left));
    const localY = Math.max(48, Math.min(rect.height - 48, e.clientY - rect.top));
    this.joystickBase.style.left = `${localX}px`;
    this.joystickBase.style.top = `${localY}px`;
    this.joystickBase.classList.add('is-active');
    this.updateJoystickVector(e.clientX, e.clientY);
  }

  private handleJoyMove(e: PointerEvent): void {
    if (e.pointerId !== this.joystickPointerId) {
      return;
    }
    e.preventDefault();
    this.updateJoystickVector(e.clientX, e.clientY);
  }

  private handleJoyUp(e: PointerEvent): void {
    if (e.pointerId !== this.joystickPointerId) {
      return;
    }
    this.joystickPointerId = null;
    this.joyMoveX = 0;
    this.joyMoveZ = 0;
    this.joystickKnob.style.transform = 'translate3d(0px, 0px, 0px)';
    this.joystickBase.classList.remove('is-active');
  }

  private updateJoystickVector(clientX: number, clientY: number): void {
    const dx = clientX - this.joyOriginX;
    const dy = clientY - this.joyOriginY;
    const dist = Math.hypot(dx, dy);
    const clampedDist = Math.min(dist, JOYSTICK_MAX_RADIUS);
    const angle = Math.atan2(dy, dx);

    const knobX = Math.cos(angle) * clampedDist;
    const knobY = Math.sin(angle) * clampedDist;
    this.joystickKnob.style.transform = `translate3d(${knobX.toFixed(1)}px, ${knobY.toFixed(1)}px, 0px)`;

    const norm = clampedDist / JOYSTICK_MAX_RADIUS;
    if (norm < JOYSTICK_DEADZONE) {
      this.joyMoveX = 0;
      this.joyMoveZ = 0;
      return;
    }

    const scaled = (norm - JOYSTICK_DEADZONE) / (1 - JOYSTICK_DEADZONE);
    this.joyMoveX = Math.cos(angle) * scaled;
    this.joyMoveZ = Math.sin(angle) * scaled;
  }

  private handleJumpDown(e: PointerEvent): void {
    if (!this.enabled || this.jumpPointerId !== null) {
      return;
    }
    this.notifyFirstInteraction();
    e.preventDefault();
    e.stopPropagation();

    this.jumpPointerId = e.pointerId;
    this.pendingJump = true;
    this.jumpButton.classList.add('is-charging');
    try {
      this.jumpButton.setPointerCapture(e.pointerId);
    } catch {
      // Ignore capture failure on synthetic events
    }
  }

  private handleJumpUp(e: PointerEvent): void {
    if (e.pointerId !== this.jumpPointerId) {
      return;
    }
    this.jumpPointerId = null;
    this.jumpButton.classList.remove('is-charging');
  }

  private handleShotDown(type: ShotButtonType, el: HTMLElement, e: PointerEvent): void {
    if (!this.enabled || this.shotPointerId !== null) {
      return;
    }
    this.notifyFirstInteraction();
    e.preventDefault();
    e.stopPropagation();

    this.shotPointerId = e.pointerId;
    this.shotOriginX = e.clientX;
    this.shotOriginY = e.clientY;
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      // Ignore capture failure on synthetic events
    }

    this.activeCharge = {
      active: true,
      shotType: type,
      powerRatio: 0.14,
      aimOffsetX: 0,
      aimOffsetZ: 0,
    };
  }

  private handleShotMove(e: PointerEvent): void {
    if (e.pointerId !== this.shotPointerId || !this.activeCharge) {
      return;
    }
    e.preventDefault();
    const dx = e.clientX - this.shotOriginX;
    const dy = e.clientY - this.shotOriginY;
    this.activeCharge.aimOffsetX = Math.max(-1, Math.min(1, dx / SHOT_DRAG_RADIUS));
    this.activeCharge.aimOffsetZ = Math.max(-1, Math.min(1, dy / SHOT_DRAG_RADIUS));
  }

  private handleShotUp(e: PointerEvent): void {
    if (e.pointerId !== this.shotPointerId) {
      return;
    }
    this.shotPointerId = null;

    if (this.activeCharge) {
      this.pendingRelease = {
        shotType: this.activeCharge.shotType,
        powerRatio: this.activeCharge.powerRatio,
        aimOffsetX: this.activeCharge.aimOffsetX,
        aimOffsetZ: this.activeCharge.aimOffsetZ,
        timestamp: performance.now(),
      };
      this.activeCharge = null;
    }
  }

  private handleKeyDown(e: KeyboardEvent): void {
    if (!this.enabled || isTypingElement(e.target)) {
      return;
    }
    const code = e.code;
    this.notifyFirstInteraction();

    if (code === 'Space') {
      e.preventDefault();
      if (!e.repeat) {
        this.pendingJump = true;
      }
      this.keysDown.add(code);
      return;
    }

    this.keysDown.add(code);

    const shotKeyMap: Record<string, ShotButtonType> = {
      KeyJ: 'clear',
      KeyK: 'drop',
      KeyL: 'smash',
    };

    const mapped = shotKeyMap[code];
    if (mapped && this.keyShotActive === null && this.shotPointerId === null) {
      this.keyShotActive = mapped;
      this.activeCharge = {
        active: true,
        shotType: mapped,
        powerRatio: 0.18,
        aimOffsetX: 0,
        aimOffsetZ: 0,
      };
    }
  }

  private handleKeyUp(e: KeyboardEvent): void {
    const code = e.code;
    this.keysDown.delete(code);

    const shotKeyMap: Record<string, ShotButtonType> = {
      KeyJ: 'clear',
      KeyK: 'drop',
      KeyL: 'smash',
    };
    const mapped = shotKeyMap[code];
    if (mapped && this.keyShotActive === mapped) {
      this.keyShotActive = null;
      if (this.activeCharge) {
        this.pendingRelease = {
          shotType: this.activeCharge.shotType,
          powerRatio: this.activeCharge.powerRatio,
          aimOffsetX: this.activeCharge.aimOffsetX,
          aimOffsetZ: this.activeCharge.aimOffsetZ,
          timestamp: performance.now(),
        };
        this.activeCharge = null;
      }
    }
  }

  public update(dt: number): void {
    if (this.activeCharge) {
      const chargeTime = BASE_CHARGE_FULL_SEC / this.chargeSpeedMult;
      this.activeCharge.powerRatio = Math.min(1, this.activeCharge.powerRatio + dt / chargeTime);

      if (this.keyShotActive !== null) {
        let ax = 0;
        let az = 0;
        if (this.keysDown.has('ArrowLeft')) ax -= 1;
        if (this.keysDown.has('ArrowRight')) ax += 1;
        if (this.keysDown.has('ArrowUp')) az -= 1;
        if (this.keysDown.has('ArrowDown')) az += 1;
        this.activeCharge.aimOffsetX = Math.max(-1, Math.min(1, this.activeCharge.aimOffsetX + ax * dt * 2.4));
        this.activeCharge.aimOffsetZ = Math.max(-1, Math.min(1, this.activeCharge.aimOffsetZ + az * dt * 2.4));
      }
    }
  }

  public getSnapshot(): InputSnapshot {
    let kbX = 0;
    let kbZ = 0;
    if (this.keysDown.has('KeyA')) kbX -= 1;
    if (this.keysDown.has('KeyD')) kbX += 1;
    if (this.keysDown.has('KeyW')) kbZ -= 1;
    if (this.keysDown.has('KeyS')) kbZ += 1;

    if (this.keyShotActive === null) {
      if (this.keysDown.has('ArrowLeft')) kbX -= 1;
      if (this.keysDown.has('ArrowRight')) kbX += 1;
      if (this.keysDown.has('ArrowUp')) kbZ -= 1;
      if (this.keysDown.has('ArrowDown')) kbZ += 1;
    }

    const kbMag = Math.hypot(kbX, kbZ);
    if (kbMag > 1) {
      kbX /= kbMag;
      kbZ /= kbMag;
    }

    const moveX = this.joystickPointerId !== null ? this.joyMoveX : kbX;
    const moveZ = this.joystickPointerId !== null ? this.joyMoveZ : kbZ;

    return {
      moveX,
      moveZ,
      charge: this.activeCharge ? { ...this.activeCharge } : null,
      pendingRelease: this.pendingRelease,
    };
  }

  public consumePendingRelease(): ReleasedShotCommand | null {
    const cmd = this.pendingRelease;
    this.pendingRelease = null;
    return cmd;
  }

  public consumePendingJump(): boolean {
    const triggered = this.pendingJump;
    this.pendingJump = false;
    return triggered;
  }

  public setChargeProgressUI(shotType: ShotButtonType | null, ratio: number, locked = false): void {
    const types: ShotButtonType[] = ['clear', 'drop', 'smash'];
    for (const t of types) {
      const el = this.buttons[t];
      const active = shotType === t;
      el.classList.toggle('is-charging', active);
      el.classList.toggle('is-locked', t === 'smash' && locked);
      const pct = active ? Math.round(Math.max(0, Math.min(1, ratio)) * 100) : 0;
      el.style.setProperty('--charge-pct', `${pct}%`);
    }
  }

  public setJumpButtonUI(locked: boolean, airborne: boolean, cooldownRatio: number): void {
    this.jumpButton.classList.toggle('is-locked', locked);
    this.jumpButton.classList.toggle('is-airborne', airborne);
    const pct = airborne ? 100 : Math.round(Math.max(0, Math.min(1, 1 - cooldownRatio)) * 100);
    this.jumpButton.style.setProperty('--charge-pct', locked ? '0%' : `${pct}%`);
  }

  public reset(): void {
    this.joystickPointerId = null;
    this.shotPointerId = null;
    this.jumpPointerId = null;
    this.joyMoveX = 0;
    this.joyMoveZ = 0;
    this.activeCharge = null;
    this.pendingRelease = null;
    this.pendingJump = false;
    this.keyShotActive = null;
    this.keysDown.clear();
    this.joystickKnob.style.transform = 'translate3d(0px, 0px, 0px)';
    this.joystickBase.classList.remove('is-active');
    this.jumpButton.classList.remove('is-charging', 'is-airborne');
    this.setChargeProgressUI(null, 0, false);
  }

  public dispose(): void {
    this.joystickZone.removeEventListener('pointerdown', this.boundJoyDown);
    this.joystickZone.removeEventListener('pointermove', this.boundJoyMove);
    this.joystickZone.removeEventListener('pointerup', this.boundJoyUp);
    this.joystickZone.removeEventListener('pointercancel', this.boundJoyUp);
    this.joystickZone.removeEventListener('lostpointercapture', this.boundJoyUp);

    this.jumpButton.removeEventListener('pointerdown', this.boundJumpDown);
    this.jumpButton.removeEventListener('pointerup', this.boundJumpUp);
    this.jumpButton.removeEventListener('pointercancel', this.boundJumpUp);
    this.jumpButton.removeEventListener('lostpointercapture', this.boundJumpUp);

    for (const h of this.buttonHandlers) {
      h.el.removeEventListener('pointerdown', h.down);
      h.el.removeEventListener('pointermove', h.move);
      h.el.removeEventListener('pointerup', h.up);
      h.el.removeEventListener('pointercancel', h.up);
      h.el.removeEventListener('lostpointercapture', h.up);
    }

    window.removeEventListener('keydown', this.boundKeyDown);
    window.removeEventListener('keyup', this.boundKeyUp);
    window.removeEventListener('blur', this.boundWindowBlur);
  }
}
