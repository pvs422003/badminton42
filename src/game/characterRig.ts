import * as THREE from 'three';
import { PLAYER_PARAMS, STAMINA, ShotType, Side } from './constants';

export type AthleteAnimState =
  | 'idle'
  | 'split_step'
  | 'move'
  | 'charge'
  | 'lunge'
  | 'swing_clear'
  | 'swing_drop'
  | 'swing_drive'
  | 'swing_serve'
  | 'jump_smash';

export interface AthleteVisualParams {
  x: number;
  z: number;
  vx: number;
  vz: number;
  facingZ: number;
  stamina: number;
  animState: AthleteAnimState;
  animTime: number;
  chargeRatio: number;
  forehand: boolean;
  contactTarget: THREE.Vector3 | null;
  jumpHeight: number;
}

export interface CharacterVisualAdapter {
  readonly root: THREE.Group;
  updateVisual(dt: number, params: AthleteVisualParams): void;
  getRacketHeadWorldPosition(out: THREE.Vector3): THREE.Vector3;
  dispose(): void;
}

interface AthletePalette {
  shirtPrimary: string;
  shirtAccent: string;
  shortsColor: number;
  skinColor: number;
  hairColor: number;
  shoePrimary: number;
  shoeAccent: number;
  racketFrame: number;
}

const PLAYER_PALETTE: AthletePalette = {
  shirtPrimary: '#1d4ed8',
  shirtAccent: '#38bdf8',
  shortsColor: 0x0f172a,
  skinColor: 0xdca583,
  hairColor: 0x1b1918,
  shoePrimary: 0xf8fafc,
  shoeAccent: 0x2563eb,
  racketFrame: 0x0ea5e9,
};

const AI_PALETTE: AthletePalette = {
  shirtPrimary: '#b91c1c',
  shirtAccent: '#f59e0b',
  shortsColor: 0x18181b,
  skinColor: 0xd69d7a,
  hairColor: 0x1f1a17,
  shoePrimary: 0xf8fafc,
  shoeAccent: 0xdc2626,
  racketFrame: 0xef4444,
};

export class ProceduralBadmintonAthlete implements CharacterVisualAdapter {
  public readonly root = new THREE.Group();

  private readonly rigPivot = new THREE.Group();
  private readonly pelvis = new THREE.Group();
  private readonly spine = new THREE.Group();
  private readonly chest = new THREE.Group();
  private readonly neck = new THREE.Group();
  private readonly head = new THREE.Group();

  private readonly rightClavicle = new THREE.Group();
  private readonly rightUpperArm = new THREE.Group();
  private readonly rightElbow = new THREE.Group();
  private readonly rightWrist = new THREE.Group();
  private readonly racketPivot = new THREE.Group();
  private readonly racketHeadMarker = new THREE.Object3D();

  private readonly leftClavicle = new THREE.Group();
  private readonly leftUpperArm = new THREE.Group();
  private readonly leftElbow = new THREE.Group();

  private readonly rightThigh = new THREE.Group();
  private readonly rightKnee = new THREE.Group();
  private readonly rightAnkle = new THREE.Group();

  private readonly leftThigh = new THREE.Group();
  private readonly leftKnee = new THREE.Group();
  private readonly leftAnkle = new THREE.Group();

  private readonly blobShadow: THREE.Mesh;
  private readonly fatigueRing: THREE.Mesh;
  private readonly fatigueMat: THREE.MeshBasicMaterial;

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];

  private runPhase = 0;
  private idlePhase = 0;
  private currentYaw = 0;
  private ikWorldTemp = new THREE.Vector3();
  private shoulderWorldTemp = new THREE.Vector3();
  private localTargetTemp = new THREE.Vector3();

  constructor(side: Side) {
    const palette = side === 'player' ? PLAYER_PALETTE : AI_PALETTE;
    this.currentYaw = side === 'player' ? Math.PI : 0;

    const shadowGeo = new THREE.CircleGeometry(0.46, 24);
    const shadowMat = new THREE.MeshBasicMaterial({
      color: 0x050a10,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    });
    this.blobShadow = new THREE.Mesh(shadowGeo, shadowMat);
    this.blobShadow.rotation.x = -Math.PI * 0.5;
    this.blobShadow.position.y = 0.011;
    this.root.add(this.blobShadow);

    const ringGeo = new THREE.RingGeometry(0.48, 0.57, 32);
    this.fatigueMat = new THREE.MeshBasicMaterial({
      color: 0xf97316,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.fatigueRing = new THREE.Mesh(ringGeo, this.fatigueMat);
    this.fatigueRing.rotation.x = -Math.PI * 0.5;
    this.fatigueRing.position.y = 0.014;
    this.root.add(this.fatigueRing);

    this.geometries.push(shadowGeo, ringGeo);
    this.materials.push(shadowMat, this.fatigueMat);

    this.root.add(this.rigPivot);
    this.buildBody(palette);
  }

  private createJerseyTexture(primary: string, accent: string): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = primary;
    ctx.fillRect(0, 0, 256, 256);

    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.moveTo(0, 56);
    ctx.lineTo(256, 18);
    ctx.lineTo(256, 62);
    ctx.lineTo(0, 102);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.fillRect(0, 188, 256, 12);

    for (let y = 0; y < 256; y += 4) {
      ctx.fillStyle = y % 8 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.04)';
      ctx.fillRect(0, y, 256, 2);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.textures.push(tex);
    return tex;
  }

  private createStringBedTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, 128, 128);
    ctx.strokeStyle = 'rgba(241, 245, 249, 0.78)';
    ctx.lineWidth = 1.5;

    for (let i = 8; i < 128; i += 9) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 128);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(128, i);
      ctx.stroke();
    }

    const tex = new THREE.CanvasTexture(canvas);
    this.textures.push(tex);
    return tex;
  }

  private addMesh(
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    x = 0,
    y = 0,
    z = 0,
    castShadow = true
  ): THREE.Mesh {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    parent.add(mesh);
    this.geometries.push(geo);
    return mesh;
  }

  private buildBody(palette: AthletePalette): void {
    const jerseyTex = this.createJerseyTexture(palette.shirtPrimary, palette.shirtAccent);
    const shirtMat = new THREE.MeshStandardMaterial({ map: jerseyTex, roughness: 0.72, metalness: 0.04 });
    const shortsMat = new THREE.MeshStandardMaterial({ color: palette.shortsColor, roughness: 0.78, metalness: 0.03 });
    const skinMat = new THREE.MeshStandardMaterial({ color: palette.skinColor, roughness: 0.62, metalness: 0.02 });
    const hairMat = new THREE.MeshStandardMaterial({ color: palette.hairColor, roughness: 0.85 });
    const bandMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.75 });
    const sockMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.8 });
    const shoeUpperMat = new THREE.MeshStandardMaterial({ color: palette.shoePrimary, roughness: 0.48 });
    const shoeAccentMat = new THREE.MeshStandardMaterial({ color: palette.shoeAccent, roughness: 0.42 });
    const gumSoleMat = new THREE.MeshStandardMaterial({ color: 0xb98249, roughness: 0.85 });
    const frameMat = new THREE.MeshStandardMaterial({ color: palette.racketFrame, roughness: 0.28, metalness: 0.55 });
    const gripMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.88 });
    const shaftMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.32, metalness: 0.65 });
    const stringMat = new THREE.MeshBasicMaterial({
      map: this.createStringBedTexture(),
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    this.materials.push(
      shirtMat,
      shortsMat,
      skinMat,
      hairMat,
      bandMat,
      sockMat,
      shoeUpperMat,
      shoeAccentMat,
      gumSoleMat,
      frameMat,
      gripMat,
      shaftMat,
      stringMat
    );

    this.pelvis.position.set(0, 0.92, 0);
    this.rigPivot.add(this.pelvis);

    const hipGeo = new THREE.CapsuleGeometry(0.13, 0.1, 8, 12);
    hipGeo.rotateZ(Math.PI * 0.5);
    this.addMesh(this.pelvis, hipGeo, shortsMat, 0, -0.02, 0);

    this.spine.position.set(0, 0.06, 0);
    this.pelvis.add(this.spine);

    const waistGeo = new THREE.CylinderGeometry(0.135, 0.125, 0.22, 14);
    this.addMesh(this.spine, waistGeo, shirtMat, 0, 0.11, 0);

    this.chest.position.set(0, 0.22, 0);
    this.spine.add(this.chest);

    const torsoGeo = new THREE.CylinderGeometry(0.165, 0.135, 0.28, 14);
    torsoGeo.scale(1.08, 1, 0.74);
    this.addMesh(this.chest, torsoGeo, shirtMat, 0, 0.14, 0);

    const collarGeo = new THREE.TorusGeometry(0.072, 0.018, 8, 18);
    collarGeo.rotateX(Math.PI * 0.5);
    this.addMesh(this.chest, collarGeo, bandMat, 0, 0.285, 0.01);

    this.neck.position.set(0, 0.28, 0);
    this.chest.add(this.neck);
    this.addMesh(this.neck, new THREE.CylinderGeometry(0.048, 0.055, 0.09, 10), skinMat, 0, 0.045, 0);

    this.head.position.set(0, 0.095, 0.005);
    this.neck.add(this.head);

    const craniumGeo = new THREE.SphereGeometry(0.108, 16, 14);
    craniumGeo.scale(0.92, 1.08, 0.98);
    this.addMesh(this.head, craniumGeo, skinMat, 0, 0.1, 0);

    const noseGeo = new THREE.ConeGeometry(0.016, 0.036, 8);
    noseGeo.rotateX(Math.PI * 0.45);
    this.addMesh(this.head, noseGeo, skinMat, 0, 0.09, 0.105, false);

    const earGeo = new THREE.SphereGeometry(0.022, 8, 8);
    earGeo.scale(0.5, 1.1, 0.8);
    this.addMesh(this.head, earGeo, skinMat, -0.098, 0.095, -0.005, false);
    this.addMesh(this.head, earGeo.clone(), skinMat, 0.098, 0.095, -0.005, false);

    const hairGeo = new THREE.SphereGeometry(0.114, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.58);
    hairGeo.scale(0.94, 1.05, 1.02);
    this.addMesh(this.head, hairGeo, hairMat, 0, 0.112, -0.008);

    const headbandGeo = new THREE.TorusGeometry(0.098, 0.016, 8, 22);
    headbandGeo.rotateX(Math.PI * 0.5);
    this.addMesh(this.head, headbandGeo, bandMat, 0, 0.145, 0.002, false);

    this.rightClavicle.position.set(-0.18, 0.25, 0);
    this.chest.add(this.rightClavicle);
    this.rightClavicle.add(this.rightUpperArm);
    this.addMesh(this.rightUpperArm, new THREE.CylinderGeometry(0.056, 0.048, 0.13, 10), shirtMat, 0, -0.06, 0);
    this.addMesh(this.rightUpperArm, new THREE.CapsuleGeometry(0.042, 0.2, 6, 10), skinMat, 0, -0.15, 0);

    this.rightElbow.position.set(0, -0.29, 0);
    this.rightUpperArm.add(this.rightElbow);
    this.addMesh(this.rightElbow, new THREE.CapsuleGeometry(0.034, 0.19, 6, 10), skinMat, 0, -0.125, 0);
    this.addMesh(this.rightElbow, new THREE.CylinderGeometry(0.038, 0.036, 0.055, 10), bandMat, 0, -0.215, 0);

    this.rightWrist.position.set(0, -0.255, 0);
    this.rightElbow.add(this.rightWrist);
    this.addMesh(this.rightWrist, new THREE.BoxGeometry(0.055, 0.075, 0.035), skinMat, 0, -0.035, 0);

    this.racketPivot.position.set(0, -0.055, 0.015);
    this.racketPivot.rotation.set(Math.PI * 0.45, 0, 0);
    this.rightWrist.add(this.racketPivot);
    this.buildRacket(gripMat, shaftMat, frameMat, stringMat);

    this.leftClavicle.position.set(0.18, 0.25, 0);
    this.chest.add(this.leftClavicle);
    this.leftClavicle.add(this.leftUpperArm);
    this.addMesh(this.leftUpperArm, new THREE.CylinderGeometry(0.056, 0.048, 0.13, 10), shirtMat, 0, -0.06, 0);
    this.addMesh(this.leftUpperArm, new THREE.CapsuleGeometry(0.042, 0.2, 6, 10), skinMat, 0, -0.15, 0);

    this.leftElbow.position.set(0, -0.29, 0);
    this.leftUpperArm.add(this.leftElbow);
    this.addMesh(this.leftElbow, new THREE.CapsuleGeometry(0.034, 0.19, 6, 10), skinMat, 0, -0.125, 0);
    this.addMesh(this.leftElbow, new THREE.BoxGeometry(0.05, 0.07, 0.032), skinMat, 0, -0.26, 0);

    this.buildLeg(this.rightThigh, this.rightKnee, this.rightAnkle, -0.1, shortsMat, skinMat, sockMat, shoeUpperMat, shoeAccentMat, gumSoleMat);
    this.buildLeg(this.leftThigh, this.leftKnee, this.leftAnkle, 0.1, shortsMat, skinMat, sockMat, shoeUpperMat, shoeAccentMat, gumSoleMat);
  }

  private buildRacket(
    gripMat: THREE.Material,
    shaftMat: THREE.Material,
    frameMat: THREE.Material,
    stringMat: THREE.Material
  ): void {
    this.addMesh(this.racketPivot, new THREE.CylinderGeometry(0.014, 0.015, 0.17, 10), gripMat, 0, 0.04, 0);
    this.addMesh(this.racketPivot, new THREE.CylinderGeometry(0.008, 0.014, 0.035, 10), gripMat, 0, 0.14, 0);
    this.addMesh(this.racketPivot, new THREE.CylinderGeometry(0.0045, 0.0048, 0.26, 8), shaftMat, 0, 0.28, 0);
    this.addMesh(this.racketPivot, new THREE.BoxGeometry(0.022, 0.026, 0.012), frameMat, 0, 0.41, 0);

    const frameGeo = new THREE.TorusGeometry(0.115, 0.0068, 8, 28);
    frameGeo.scale(0.84, 1.15, 0.75);
    this.addMesh(this.racketPivot, frameGeo, frameMat, 0, 0.545, 0);

    const bedGeo = new THREE.CircleGeometry(0.112, 24);
    bedGeo.scale(0.82, 1.12, 1);
    this.addMesh(this.racketPivot, bedGeo, stringMat, 0, 0.545, 0, false);

    this.racketHeadMarker.position.set(0, 0.545, 0);
    this.racketPivot.add(this.racketHeadMarker);
  }

  private buildLeg(
    thigh: THREE.Group,
    knee: THREE.Group,
    ankle: THREE.Group,
    offsetX: number,
    shortsMat: THREE.Material,
    skinMat: THREE.Material,
    sockMat: THREE.Material,
    shoeUpperMat: THREE.Material,
    shoeAccentMat: THREE.Material,
    gumSoleMat: THREE.Material
  ): void {
    thigh.position.set(offsetX, -0.05, 0);
    this.pelvis.add(thigh);

    this.addMesh(thigh, new THREE.CylinderGeometry(0.088, 0.078, 0.22, 12), shortsMat, 0, -0.1, 0);
    this.addMesh(thigh, new THREE.CapsuleGeometry(0.058, 0.24, 6, 10), skinMat, 0, -0.25, 0);

    knee.position.set(0, -0.42, 0);
    thigh.add(knee);

    this.addMesh(knee, new THREE.CapsuleGeometry(0.048, 0.25, 6, 10), skinMat, 0, -0.17, 0);
    this.addMesh(knee, new THREE.CylinderGeometry(0.044, 0.04, 0.12, 10), sockMat, 0, -0.35, 0);

    ankle.position.set(0, -0.41, 0);
    knee.add(ankle);

    this.addMesh(ankle, new THREE.BoxGeometry(0.094, 0.024, 0.23), gumSoleMat, 0, -0.042, 0.045);
    this.addMesh(ankle, new THREE.BoxGeometry(0.088, 0.056, 0.215), shoeUpperMat, 0, -0.008, 0.042);
    this.addMesh(ankle, new THREE.BoxGeometry(0.091, 0.022, 0.11), shoeAccentMat, 0, -0.012, 0.075);
  }

  public getRacketHeadWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    this.root.updateMatrixWorld(true);
    return this.racketHeadMarker.getWorldPosition(out);
  }

  public updateVisual(dt: number, params: AthleteVisualParams): void {
    this.root.position.set(params.x, 0, params.z);

    const speed = Math.hypot(params.vx, params.vz);
    this.idlePhase += dt * 3.1;
    if (speed > 0.2) {
      this.runPhase += dt * (4.2 + speed * 1.9);
    }

    const baseYaw = params.facingZ < 0 ? Math.PI : 0;
    let desiredYaw = baseYaw;
    if (speed > 0.45 && params.animState === 'move') {
      const moveYaw = Math.atan2(params.vx, params.vz);
      const diff = Math.atan2(Math.sin(moveYaw - baseYaw), Math.cos(moveYaw - baseYaw));
      desiredYaw = baseYaw + diff * 0.42;
    } else if (params.animState === 'charge') {
      desiredYaw = baseYaw + (params.forehand ? -0.45 : 0.48);
    }

    const yawDelta = Math.atan2(Math.sin(desiredYaw - this.currentYaw), Math.cos(desiredYaw - this.currentYaw));
    this.currentYaw += yawDelta * Math.min(1, dt * 14);
    this.rigPivot.rotation.y = this.currentYaw;

    const shadowScale = Math.max(0.58, 1 - params.jumpHeight * 0.26);
    this.blobShadow.scale.set(shadowScale, shadowScale, 1);

    if (params.stamina < STAMINA.LOW_THRESHOLD) {
      const ratio = 1 - Math.max(0, params.stamina) / STAMINA.LOW_THRESHOLD;
      this.fatigueMat.opacity = 0.25 + ratio * 0.52;
      this.fatigueMat.color.setHex(params.stamina < STAMINA.JUMP_SMASH_LOCK ? 0xef4444 : 0xf97316);
      const pulse = 1 + Math.sin(this.idlePhase * 2.5) * 0.05;
      this.fatigueRing.scale.set(pulse, pulse, 1);
    } else {
      this.fatigueMat.opacity = 0;
    }

    let pelvisY = 0.89 + params.jumpHeight;
    let spinePitch = 0.14;
    let chestYaw = 0;
    let rThighX = -0.22;
    let rKneeX = 0.44;
    let lThighX = -0.22;
    let lKneeX = 0.44;
    let rArmX = -0.58;
    let rArmY = 0;
    let rArmZ = -0.18;
    let rElbowX = -0.82;
    let rWristX = 0.15;
    let lArmX = -0.45;
    let lArmZ = 0.28;
    let lElbowX = -0.75;

    if (params.animState === 'idle') {
      const bob = Math.sin(this.idlePhase) * 0.018;
      pelvisY = 0.86 + bob;
      rThighX = -0.28 - bob * 1.4;
      rKneeX = 0.56 + bob * 2.4;
      lThighX = -0.28 - bob * 1.4;
      lKneeX = 0.56 + bob * 2.4;
      spinePitch = 0.18;
    } else if (params.animState === 'split_step') {
      const p = Math.min(1, params.animTime / 0.18);
      const hop = Math.sin(p * Math.PI) * 0.09;
      pelvisY = 0.84 + hop;
      rThighX = -0.42;
      rKneeX = 0.78;
      lThighX = -0.42;
      lKneeX = 0.78;
      spinePitch = 0.26;
    } else if (params.animState === 'move') {
      const stride = Math.sin(this.runPhase);
      const lift = Math.abs(Math.cos(this.runPhase));
      const speedNorm = Math.min(1, speed / PLAYER_PARAMS.BASE_MAX_SPEED);
      pelvisY = 0.85 + lift * 0.045 * speedNorm;
      spinePitch = 0.18 + speedNorm * 0.18;

      rThighX = -0.16 + stride * 0.62 * speedNorm;
      rKneeX = Math.max(0.15, 0.42 + Math.max(0, -stride) * 0.68 * speedNorm);
      lThighX = -0.16 - stride * 0.62 * speedNorm;
      lKneeX = Math.max(0.15, 0.42 + Math.max(0, stride) * 0.68 * speedNorm);

      rArmX = -0.52 - stride * 0.22 * speedNorm;
      lArmX = -0.3 + stride * 0.52 * speedNorm;
      lArmZ = 0.34;
    } else if (params.animState === 'charge') {
      const c = Math.max(0, Math.min(1, params.chargeRatio));
      pelvisY = 0.82 - c * 0.06;
      spinePitch = 0.22 - c * 0.1;
      chestYaw = params.forehand ? -0.48 - c * 0.36 : 0.45 + c * 0.34;
      rThighX = -0.42;
      rKneeX = 0.76;
      lThighX = -0.34;
      lKneeX = 0.64;

      if (params.forehand) {
        rArmX = -1.65 - c * 0.55;
        rArmZ = -0.48 - c * 0.22;
        rElbowX = -1.15 - c * 0.25;
        rWristX = -0.35;
      } else {
        rArmX = -0.95 - c * 0.32;
        rArmZ = 0.65 + c * 0.28;
        rElbowX = -1.25;
        rWristX = 0.35;
      }
      lArmX = -0.92;
      lArmZ = 0.55;
    } else if (params.animState === 'lunge') {
      const t = Math.min(1, params.animTime / 0.34);
      const env = Math.sin(t * Math.PI);
      pelvisY = 0.84 - env * 0.22;
      spinePitch = 0.26 + env * 0.34;
      rThighX = -0.82 * env - 0.18;
      rKneeX = 1.15 * env + 0.25;
      lThighX = 0.48 * env;
      lKneeX = 0.32 * env;
      rArmX = -1.35 * env - 0.4;
      rElbowX = -0.25;
      lArmX = 0.68 * env;
      lArmZ = 0.58;
    } else if (
      params.animState === 'swing_clear' ||
      params.animState === 'swing_drop' ||
      params.animState === 'swing_drive' ||
      params.animState === 'swing_serve'
    ) {
      const dur = params.animState === 'swing_drop' ? 0.34 : 0.3;
      const p = Math.min(1, params.animTime / dur);
      const whip = p < 0.42 ? p / 0.42 : 1 - (p - 0.42) / 0.58 * 0.25;

      if (params.animState === 'swing_serve') {
        pelvisY = 0.85;
        spinePitch = 0.2;
        chestYaw = THREE.MathUtils.lerp(-0.28, 0.32, whip);
        rArmX = THREE.MathUtils.lerp(0.32, -1.05, whip);
        rElbowX = THREE.MathUtils.lerp(-0.55, -0.35, whip);
        rWristX = THREE.MathUtils.lerp(-0.2, 0.45, whip);
      } else if (params.forehand) {
        chestYaw = THREE.MathUtils.lerp(-0.72, 0.58, whip);
        rArmX = THREE.MathUtils.lerp(-2.35, -0.45, whip);
        rArmZ = THREE.MathUtils.lerp(-0.52, 0.22, whip);
        rElbowX = THREE.MathUtils.lerp(-1.25, -0.22, Math.min(1, whip * 1.15));
        rWristX = THREE.MathUtils.lerp(-0.38, 0.62, Math.max(0, (p - 0.2) * 1.6));
      } else {
        chestYaw = THREE.MathUtils.lerp(0.68, -0.48, whip);
        rArmX = THREE.MathUtils.lerp(-1.15, -0.65, whip);
        rArmZ = THREE.MathUtils.lerp(0.75, -0.58, whip);
        rElbowX = THREE.MathUtils.lerp(-1.2, -0.2, whip);
        rWristX = THREE.MathUtils.lerp(0.35, -0.55, whip);
      }
      lArmX = 0.35;
      lArmZ = 0.45;
    } else if (params.animState === 'jump_smash') {
      const dur = 0.52;
      const p = Math.min(1, params.animTime / dur);
      if (p < 0.28) {
        const k = p / 0.28;
        spinePitch = THREE.MathUtils.lerp(0.24, -0.28, k);
        chestYaw = -0.82 * k;
        rArmX = THREE.MathUtils.lerp(-0.8, -2.65, k);
        rArmZ = -0.55;
        rElbowX = -1.38;
        rThighX = 0.22 * k;
        rKneeX = 0.95 * k;
        lThighX = 0.25 * k;
        lKneeX = 0.95 * k;
      } else if (p < 0.62) {
        const k = (p - 0.28) / 0.34;
        spinePitch = THREE.MathUtils.lerp(-0.28, 0.38, k);
        chestYaw = THREE.MathUtils.lerp(-0.82, 0.72, k);
        rArmX = THREE.MathUtils.lerp(-2.65, -0.35, k);
        rArmZ = THREE.MathUtils.lerp(-0.55, 0.32, k);
        rElbowX = THREE.MathUtils.lerp(-1.38, -0.18, k);
        rWristX = THREE.MathUtils.lerp(-0.45, 0.78, k);
        rThighX = -0.32;
        rKneeX = 0.62;
        lThighX = -0.18;
        lKneeX = 0.45;
      } else {
        const k = (p - 0.62) / 0.38;
        spinePitch = THREE.MathUtils.lerp(0.38, 0.22, k);
        chestYaw = THREE.MathUtils.lerp(0.72, 0.1, k);
        rArmX = THREE.MathUtils.lerp(-0.35, -0.65, k);
        rElbowX = -0.55;
        rThighX = -0.45 * (1 - k * 0.4);
        rKneeX = 0.88 * (1 - k * 0.4);
        lThighX = -0.45 * (1 - k * 0.4);
        lKneeX = 0.88 * (1 - k * 0.4);
      }
      lArmX = -0.95;
      lArmZ = 0.65;
    }

    const blend = Math.min(1, dt * 18);
    this.pelvis.position.y = THREE.MathUtils.lerp(this.pelvis.position.y, pelvisY, blend);
    this.spine.rotation.x = THREE.MathUtils.lerp(this.spine.rotation.x, spinePitch, blend);
    this.chest.rotation.y = THREE.MathUtils.lerp(this.chest.rotation.y, chestYaw, blend);

    this.rightThigh.rotation.x = THREE.MathUtils.lerp(this.rightThigh.rotation.x, rThighX, blend);
    this.rightKnee.rotation.x = THREE.MathUtils.lerp(this.rightKnee.rotation.x, rKneeX, blend);
    this.leftThigh.rotation.x = THREE.MathUtils.lerp(this.leftThigh.rotation.x, lThighX, blend);
    this.leftKnee.rotation.x = THREE.MathUtils.lerp(this.leftKnee.rotation.x, lKneeX, blend);

    this.rightUpperArm.rotation.x = THREE.MathUtils.lerp(this.rightUpperArm.rotation.x, rArmX, blend);
    this.rightUpperArm.rotation.y = THREE.MathUtils.lerp(this.rightUpperArm.rotation.y, rArmY, blend);
    this.rightUpperArm.rotation.z = THREE.MathUtils.lerp(this.rightUpperArm.rotation.z, rArmZ, blend);
    this.rightElbow.rotation.x = THREE.MathUtils.lerp(this.rightElbow.rotation.x, rElbowX, blend);
    this.rightWrist.rotation.x = THREE.MathUtils.lerp(this.rightWrist.rotation.x, rWristX, blend);

    this.leftUpperArm.rotation.x = THREE.MathUtils.lerp(this.leftUpperArm.rotation.x, lArmX, blend);
    this.leftUpperArm.rotation.z = THREE.MathUtils.lerp(this.leftUpperArm.rotation.z, lArmZ, blend);
    this.leftElbow.rotation.x = THREE.MathUtils.lerp(this.leftElbow.rotation.x, lElbowX, blend);

    const isSwinging =
      params.animState === 'swing_clear' ||
      params.animState === 'swing_drop' ||
      params.animState === 'swing_drive' ||
      params.animState === 'swing_serve' ||
      params.animState === 'jump_smash' ||
      params.animState === 'lunge';

    if (isSwinging && params.contactTarget && params.animTime < 0.22) {
      this.applyRacketIK(params.contactTarget, 1 - params.animTime / 0.22);
    }
  }

  private applyRacketIK(contactWorldPos: THREE.Vector3, weight: number): void {
    this.root.updateMatrixWorld(true);
    this.rightClavicle.getWorldPosition(this.shoulderWorldTemp);
    this.ikWorldTemp.copy(contactWorldPos).sub(this.shoulderWorldTemp);
    const dist = this.ikWorldTemp.length();
    if (dist < 0.1 || dist > 2.2) {
      return;
    }

    this.localTargetTemp.copy(contactWorldPos);
    this.chest.worldToLocal(this.localTargetTemp);
    this.localTargetTemp.sub(this.rightClavicle.position);

    const targetPitch = -Math.atan2(this.localTargetTemp.z, -this.localTargetTemp.y);
    const targetRoll = Math.atan2(this.localTargetTemp.x, Math.hypot(this.localTargetTemp.y, this.localTargetTemp.z));
    const clampedWeight = Math.max(0, Math.min(0.85, weight * 0.85));

    this.rightUpperArm.rotation.x = THREE.MathUtils.lerp(
      this.rightUpperArm.rotation.x,
      THREE.MathUtils.clamp(targetPitch, -2.75, 0.7),
      clampedWeight
    );
    this.rightUpperArm.rotation.z = THREE.MathUtils.lerp(
      this.rightUpperArm.rotation.z,
      THREE.MathUtils.clamp(targetRoll, -1.1, 1.1),
      clampedWeight
    );
    const stretch = Math.max(0, Math.min(1, (dist - 0.55) / 0.65));
    this.rightElbow.rotation.x = THREE.MathUtils.lerp(
      this.rightElbow.rotation.x,
      THREE.MathUtils.lerp(-0.95, -0.14, stretch),
      clampedWeight
    );
  }

  public dispose(): void {
    for (const t of this.textures) t.dispose();
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
  }
}

export function mapShotTypeToAnim(shotType: ShotType, isJumpSmash: boolean): AthleteAnimState {
  if (isJumpSmash) return 'jump_smash';
  switch (shotType) {
    case 'serve':
      return 'swing_serve';
    case 'drop':
      return 'swing_drop';
    case 'drive':
      return 'swing_drive';
    case 'smash':
      return 'swing_drive';
    case 'clear':
    default:
      return 'swing_clear';
  }
}
