import * as THREE from 'three';
import { DEFAULT_EQUIPPED_GEAR, getGearItemById } from '../data/gear';
import { RACKET_CATALOG } from '../data/rackets';
import { EquippedGear, RacketFrameShape, RacketSpec, ShirtPattern } from '../data/types';
import { PLAYER_PARAMS, STAMINA, ShotType, Side } from './constants';

export type AthleteAnimState =
  | 'idle'
  | 'showcase'
  | 'split_step'
  | 'move'
  | 'charge'
  | 'lunge'
  | 'jump_rise'
  | 'jump_air'
  | 'jump_land'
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
  maxStamina?: number;
  animState: AthleteAnimState;
  animTime: number;
  chargeRatio: number;
  forehand: boolean;
  contactTarget: THREE.Vector3 | null;
  lookTarget?: THREE.Vector3 | null;
  jumpHeight: number;
  jumpVy?: number;
  showcaseYaw?: number;
}

export interface CharacterVisualAdapter {
  readonly root: THREE.Group;
  updateVisual(dt: number, params: AthleteVisualParams): void;
  getRacketHeadWorldPosition(out: THREE.Vector3): THREE.Vector3;
  applyEquipment(racket: RacketSpec, gear: EquippedGear): void;
  dispose(): void;
}

interface AthletePalette {
  shirtPrimary: string;
  shirtAccent: string;
  shirtPattern: ShirtPattern;
  shortsColor: string;
  shortsAccent: string;
  skinBase: string;
  skinShade: string;
  lipColor: string;
  hairColor: number;
  irisColor: number;
  shoePrimary: number;
  shoeAccent: number;
  shoeSole: number;
  headbandColor: number;
  headbandVisible: boolean;
  wristbandColor: number;
  wristbandVisible: boolean;
}

const PLAYER_PALETTE: AthletePalette = {
  shirtPrimary: '#1d4ed8',
  shirtAccent: '#38bdf8',
  shirtPattern: 'diagonal',
  shortsColor: '#0f172a',
  shortsAccent: '#38bdf8',
  skinBase: '#e3ad8b',
  skinShade: '#c68863',
  lipColor: '#b97360',
  hairColor: 0x171615,
  irisColor: 0x2b1d12,
  shoePrimary: 0xf8fafc,
  shoeAccent: 0x2563eb,
  shoeSole: 0xb98249,
  headbandColor: 0xf8fafc,
  headbandVisible: true,
  wristbandColor: 0xf8fafc,
  wristbandVisible: true,
};

const AI_PALETTE: AthletePalette = {
  shirtPrimary: '#b91c1c',
  shirtAccent: '#f59e0b',
  shirtPattern: 'chevron',
  shortsColor: '#18181b',
  shortsAccent: '#f59e0b',
  skinBase: '#d99e79',
  skinShade: '#b87b56',
  lipColor: '#a86755',
  hairColor: 0x231b15,
  irisColor: 0x1f1712,
  shoePrimary: 0xf8fafc,
  shoeAccent: 0xdc2626,
  shoeSole: 0xb98249,
  headbandColor: 0x111827,
  headbandVisible: true,
  wristbandColor: 0xdc2626,
  wristbandVisible: true,
};

function createEllipticLathe(
  profile: Array<[number, number]>,
  scaleX: number,
  scaleZ: number,
  segments = 16
): THREE.BufferGeometry {
  const pts = profile.map(([r, y]) => new THREE.Vector2(Math.max(0.0005, r), y));
  const geo = new THREE.LatheGeometry(pts, segments);
  geo.scale(scaleX, 1, scaleZ);
  geo.computeVertexNormals();
  return geo;
}

function createFrameContourPoints(shape: RacketFrameShape): THREE.Vector2[] {
  const pts: THREE.Vector2[] = [];
  const count = 36;
  const rx = shape === 'compact' ? 0.088 : shape === 'oval' ? 0.093 : 0.099;
  const ry = shape === 'compact' ? 0.118 : shape === 'oval' ? 0.132 : 0.131;

  for (let i = 0; i < count; i++) {
    const theta = (i / count) * Math.PI * 2;
    const c = Math.cos(theta);
    const s = Math.sin(theta);

    let x = c * rx;
    let y = s * ry;

    if (shape === 'isometric' || shape === 'box') {
      const signX = Math.sign(c);
      const signY = Math.sign(s);
      const exp = s > 0 ? 0.78 : 0.92;
      x = signX * Math.pow(Math.abs(c), exp) * rx;
      y = signY * Math.pow(Math.abs(s), exp) * ry;
      if (s > 0.55) {
        y *= 0.95;
      }
    } else if (shape === 'compact') {
      const signX = Math.sign(c);
      const signY = Math.sign(s);
      x = signX * Math.pow(Math.abs(c), 0.84) * rx;
      y = signY * Math.pow(Math.abs(s), 0.86) * ry;
    } else if (shape === 'oval') {
      if (s < 0) {
        x *= 0.92 + 0.08 * (1 + s);
      }
    } else if (shape === 'aero') {
      x = Math.sign(c) * Math.pow(Math.abs(c), 0.86) * (rx * 0.98);
      y = Math.sign(s) * Math.pow(Math.abs(s), 0.88) * (ry * 1.02);
    } else if (shape === 'sword') {
      x = Math.sign(c) * Math.pow(Math.abs(c), 0.82) * (rx * 0.97);
      y = Math.sign(s) * Math.pow(Math.abs(s), 0.84) * (ry * 1.03);
    }

    pts.push(new THREE.Vector2(x, y));
  }
  return pts;
}

export class ProceduralBadmintonAthlete implements CharacterVisualAdapter {
  public readonly root = new THREE.Group();
  private readonly side: Side;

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
  private readonly racketMeshGroup = new THREE.Group();
  private readonly racketHeadMarker = new THREE.Object3D();

  private readonly leftClavicle = new THREE.Group();
  private readonly leftUpperArm = new THREE.Group();
  private readonly leftElbow = new THREE.Group();
  private readonly leftWrist = new THREE.Group();

  private readonly rightThigh = new THREE.Group();
  private readonly rightKnee = new THREE.Group();
  private readonly rightAnkle = new THREE.Group();

  private readonly leftThigh = new THREE.Group();
  private readonly leftKnee = new THREE.Group();
  private readonly leftAnkle = new THREE.Group();

  private readonly blobShadow: THREE.Mesh;
  private readonly shadowMat: THREE.MeshBasicMaterial;
  private readonly fatigueRing: THREE.Mesh;
  private readonly fatigueMat: THREE.MeshBasicMaterial;

  private shirtMat!: THREE.MeshStandardMaterial;
  private shirtTex: THREE.CanvasTexture | null = null;
  private shortsMat!: THREE.MeshStandardMaterial;
  private shortsTex: THREE.CanvasTexture | null = null;
  private headbandMat!: THREE.MeshStandardMaterial;
  private wristbandMat!: THREE.MeshStandardMaterial;
  private collarMat!: THREE.MeshStandardMaterial;
  private shoeUpperMat!: THREE.MeshStandardMaterial;
  private shoeAccentMat!: THREE.MeshStandardMaterial;
  private gumSoleMat!: THREE.MeshStandardMaterial;

  private headbandMesh!: THREE.Mesh;
  private rightWristbandMesh!: THREE.Mesh;
  private leftWristbandMesh!: THREE.Mesh;

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];

  private racketGeometries: THREE.BufferGeometry[] = [];
  private racketMaterials: THREE.Material[] = [];
  private racketTextures: THREE.Texture[] = [];

  private runPhase = 0;
  private idlePhase = 0;
  private currentYaw = 0;
  private currentLeanZ = 0;
  private headYaw = 0;
  private headPitch = 0;
  private ikWorldTemp = new THREE.Vector3();
  private shoulderWorldTemp = new THREE.Vector3();
  private localTargetTemp = new THREE.Vector3();
  private headLookLocalTemp = new THREE.Vector3();

  constructor(side: Side) {
    this.side = side;
    const palette = side === 'player' ? PLAYER_PALETTE : AI_PALETTE;
    this.currentYaw = side === 'player' ? Math.PI : 0;

    const shadowTex = this.createSoftShadowTexture();
    const shadowGeo = new THREE.PlaneGeometry(1.12, 1.12);
    this.shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
    });
    this.blobShadow = new THREE.Mesh(shadowGeo, this.shadowMat);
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
    this.materials.push(this.shadowMat, this.fatigueMat);

    this.root.add(this.rigPivot);
    this.buildBody(palette);

    const defaultRacket =
      side === 'player'
        ? RACKET_CATALOG[0]
        : (RACKET_CATALOG.find((r) => r.id === 'rkt-astrox-77r') ?? RACKET_CATALOG[0]);
    this.rebuildRacketMeshes(defaultRacket, defaultRacket.defaultGripColor);
    if (side === 'player') {
      this.applyEquipment(RACKET_CATALOG[0], DEFAULT_EQUIPPED_GEAR);
    }
  }

  private createSoftShadowTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    const g = ctx.createRadialGradient(64, 64, 8, 64, 64, 60);
    g.addColorStop(0, 'rgba(3, 7, 15, 0.85)');
    g.addColorStop(0.55, 'rgba(3, 7, 15, 0.38)');
    g.addColorStop(1, 'rgba(3, 7, 15, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(canvas);
    this.textures.push(tex);
    return tex;
  }

  private createSkinTexture(baseHex: string, shadeHex: string): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    const grad = ctx.createLinearGradient(0, 0, 0, 128);
    grad.addColorStop(0, baseHex);
    grad.addColorStop(0.68, baseHex);
    grad.addColorStop(1, shadeHex);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);

    // Subtle muscle highlight band
    const hl = ctx.createRadialGradient(64, 44, 4, 64, 52, 54);
    hl.addColorStop(0, 'rgba(255, 240, 228, 0.22)');
    hl.addColorStop(1, 'rgba(255, 240, 228, 0)');
    ctx.fillStyle = hl;
    ctx.fillRect(0, 0, 128, 128);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.textures.push(tex);
    return tex;
  }

  private createShortsTexture(primary: string, accent: string): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = primary;
    ctx.fillRect(0, 0, 128, 128);

    // Side athletic piping & hem trim
    ctx.fillStyle = accent;
    ctx.fillRect(26, 0, 8, 128);
    ctx.fillRect(94, 0, 8, 128);
    ctx.fillRect(0, 114, 128, 7);

    // Fabric micro-weave
    for (let y = 0; y < 128; y += 3) {
      ctx.fillStyle = y % 6 === 0 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.045)';
      ctx.fillRect(0, y, 128, 1);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createJerseyTexture(
    primary: string,
    accent: string,
    pattern: ShirtPattern
  ): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;

    if (pattern === 'gradient') {
      const g = ctx.createLinearGradient(0, 0, 0, 256);
      g.addColorStop(0, primary);
      g.addColorStop(1, accent);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 256, 256);
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.fillRect(0, 74, 256, 10);
    } else {
      ctx.fillStyle = primary;
      ctx.fillRect(0, 0, 256, 256);
    }

    if (pattern === 'diagonal') {
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.moveTo(0, 52);
      ctx.lineTo(256, 14);
      ctx.lineTo(256, 56);
      ctx.lineTo(0, 96);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.beginPath();
      ctx.moveTo(0, 104);
      ctx.lineTo(256, 66);
      ctx.lineTo(256, 76);
      ctx.lineTo(0, 114);
      ctx.closePath();
      ctx.fill();
    } else if (pattern === 'vertical') {
      ctx.fillStyle = accent;
      for (let x = 20; x < 256; x += 44) {
        ctx.fillRect(x, 0, 12, 256);
      }
      ctx.fillStyle = 'rgba(15,23,42,0.18)';
      ctx.fillRect(0, 200, 256, 16);
    } else if (pattern === 'chevron') {
      ctx.fillStyle = accent;
      for (let row = 0; row < 2; row++) {
        const y0 = 42 + row * 46;
        ctx.beginPath();
        ctx.moveTo(0, y0);
        ctx.lineTo(128, y0 + 36);
        ctx.lineTo(256, y0);
        ctx.lineTo(256, y0 + 20);
        ctx.lineTo(128, y0 + 56);
        ctx.lineTo(0, y0 + 20);
        ctx.closePath();
        ctx.fill();
      }
    } else if (pattern === 'honeycomb') {
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2.6;
      const step = 26;
      for (let y = 12; y < 256; y += step) {
        for (let x = 12; x < 256; x += step) {
          const ox = (Math.floor(y / step) % 2) * (step * 0.5);
          ctx.beginPath();
          for (let k = 0; k < 6; k++) {
            const ang = (Math.PI / 3) * k;
            const px = x + ox + Math.cos(ang) * 9.5;
            const py = y + Math.sin(ang) * 9.5;
            if (k === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.stroke();
        }
      }
    } else if (pattern === 'lightning') {
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.moveTo(30, 18);
      ctx.lineTo(148, 84);
      ctx.lineTo(106, 98);
      ctx.lineTo(226, 188);
      ctx.lineTo(194, 206);
      ctx.lineTo(74, 118);
      ctx.lineTo(114, 102);
      ctx.lineTo(8, 38);
      ctx.closePath();
      ctx.fill();
    } else if (pattern === 'solid_trim') {
      ctx.fillStyle = accent;
      ctx.fillRect(0, 14, 256, 16);
      ctx.fillRect(0, 218, 256, 14);
    }

    // Side seam shading & breathable sport mesh pores
    const sideShade = ctx.createLinearGradient(0, 0, 256, 0);
    sideShade.addColorStop(0, 'rgba(0,0,0,0.18)');
    sideShade.addColorStop(0.22, 'rgba(0,0,0,0)');
    sideShade.addColorStop(0.5, 'rgba(255,255,255,0.08)');
    sideShade.addColorStop(0.78, 'rgba(0,0,0,0)');
    sideShade.addColorStop(1, 'rgba(0,0,0,0.18)');
    ctx.fillStyle = sideShade;
    ctx.fillRect(0, 0, 256, 256);

    for (let y = 0; y < 256; y += 4) {
      ctx.fillStyle = y % 8 === 0 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.045)';
      ctx.fillRect(0, y, 256, 2);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createShoeUpperTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 128, 128);

    // Breathable forefoot mesh dots & laces shading
    ctx.fillStyle = 'rgba(15, 23, 42, 0.12)';
    for (let y = 16; y < 112; y += 6) {
      for (let x = 16; x < 112; x += 6) {
        ctx.fillRect(x, y, 2, 2);
      }
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.textures.push(tex);
    return tex;
  }

  private createStringBedTexture(stringColor: string): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, 128, 128);
    ctx.strokeStyle = stringColor;
    ctx.globalAlpha = 0.85;
    ctx.lineWidth = 1.5;

    for (let i = 7; i < 128; i += 8) {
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
    tex.colorSpace = THREE.SRGBColorSpace;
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
    this.shirtTex = this.createJerseyTexture(palette.shirtPrimary, palette.shirtAccent, palette.shirtPattern);
    this.shirtMat = new THREE.MeshStandardMaterial({
      map: this.shirtTex,
      roughness: 0.68,
      metalness: 0.03,
    });

    this.shortsTex = this.createShortsTexture(palette.shortsColor, palette.shortsAccent);
    this.shortsMat = new THREE.MeshStandardMaterial({
      map: this.shortsTex,
      roughness: 0.74,
      metalness: 0.02,
    });

    const skinTex = this.createSkinTexture(palette.skinBase, palette.skinShade);
    const skinMat = new THREE.MeshStandardMaterial({
      map: skinTex,
      roughness: 0.54,
      metalness: 0.02,
    });

    const lipMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(palette.lipColor),
      roughness: 0.58,
    });
    const hairMat = new THREE.MeshStandardMaterial({
      color: palette.hairColor,
      roughness: 0.78,
      metalness: 0.04,
    });
    const scleraMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
    const irisMat = new THREE.MeshStandardMaterial({ color: palette.irisColor, roughness: 0.25 });

    this.collarMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.65 });
    this.headbandMat = new THREE.MeshStandardMaterial({ color: palette.headbandColor, roughness: 0.72 });
    this.wristbandMat = new THREE.MeshStandardMaterial({ color: palette.wristbandColor, roughness: 0.72 });

    const sockMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.82 });
    const sockTrimMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.75 });
    const shoeUpperTex = this.createShoeUpperTexture();
    this.shoeUpperMat = new THREE.MeshStandardMaterial({
      color: palette.shoePrimary,
      map: shoeUpperTex,
      roughness: 0.44,
      metalness: 0.05,
    });
    this.shoeAccentMat = new THREE.MeshStandardMaterial({
      color: palette.shoeAccent,
      roughness: 0.36,
      metalness: 0.14,
    });
    this.gumSoleMat = new THREE.MeshStandardMaterial({
      color: palette.shoeSole,
      roughness: 0.84,
    });

    this.materials.push(
      this.shirtMat,
      this.shortsMat,
      skinMat,
      lipMat,
      hairMat,
      scleraMat,
      irisMat,
      this.collarMat,
      this.headbandMat,
      this.wristbandMat,
      sockMat,
      sockTrimMat,
      this.shoeUpperMat,
      this.shoeAccentMat,
      this.gumSoleMat
    );

    // 1. PELVIS & SCULPTED SHORTS HIP
    this.pelvis.position.set(0, 0.93, 0);
    this.rigPivot.add(this.pelvis);

    const pelvisGeo = createEllipticLathe(
      [
        [0.08, -0.1],
        [0.148, -0.06],
        [0.152, 0.0],
        [0.138, 0.065],
        [0.09, 0.08],
      ],
      1.04,
      0.74,
      16
    );
    this.addMesh(this.pelvis, pelvisGeo, this.shortsMat, 0, -0.01, 0);

    // 2. SPINE / LOWER TORSO (untucked athletic jersey hem + taper)
    this.spine.position.set(0, 0.055, 0);
    this.pelvis.add(this.spine);

    const lowerTorsoGeo = createEllipticLathe(
      [
        [0.154, -0.025],
        [0.151, 0.01],
        [0.138, 0.09],
        [0.146, 0.18],
        [0.156, 0.24],
      ],
      1.04,
      0.72,
      18
    );
    this.addMesh(this.spine, lowerTorsoGeo, this.shirtMat, 0, 0, 0);

    // 3. CHEST / UPPER TORSO (broad athletic V-taper + pectoral contour + collar)
    this.chest.position.set(0, 0.22, 0);
    this.spine.add(this.chest);

    const upperTorsoGeo = createEllipticLathe(
      [
        [0.152, -0.01],
        [0.168, 0.08],
        [0.184, 0.17],
        [0.176, 0.24],
        [0.125, 0.285],
        [0.068, 0.3],
      ],
      1.08,
      0.72,
      18
    );
    this.addMesh(this.chest, upperTorsoGeo, this.shirtMat, 0, 0, 0.004);

    // Subtle V-neck sporty collar + trapezius slope
    const collarGeo = new THREE.TorusGeometry(0.068, 0.014, 8, 20);
    collarGeo.rotateX(Math.PI * 0.52);
    collarGeo.scale(1.04, 1, 1.15);
    this.addMesh(this.chest, collarGeo, this.collarMat, 0, 0.292, 0.012);

    // 4. NECK & REALISTIC SCULPTED HEAD + FACE + HAIR
    this.neck.position.set(0, 0.285, 0.005);
    this.chest.add(this.neck);

    const neckGeo = createEllipticLathe(
      [
        [0.062, -0.01],
        [0.052, 0.045],
        [0.049, 0.095],
      ],
      0.98,
      0.96,
      14
    );
    this.addMesh(this.neck, neckGeo, skinMat, 0, 0, 0);

    this.head.position.set(0, 0.09, 0.006);
    this.neck.add(this.head);
    this.buildRealisticHead(skinMat, lipMat, hairMat, scleraMat, irisMat, palette.headbandVisible);

    // 5. RIGHT ARM (Racket Arm) with seamless shoulder cap, muscular bicep/forearm & gripping hand
    this.rightClavicle.position.set(-0.192, 0.235, 0);
    this.chest.add(this.rightClavicle);

    const rShoulderCap = new THREE.SphereGeometry(0.064, 12, 10);
    rShoulderCap.scale(1.02, 0.96, 0.92);
    this.addMesh(this.rightClavicle, rShoulderCap, this.shirtMat, 0.01, 0.005, 0);

    this.rightClavicle.add(this.rightUpperArm);
    this.buildArmLimbs(
      this.rightUpperArm,
      this.rightElbow,
      this.rightWrist,
      skinMat,
      true,
      palette.wristbandVisible
    );

    this.racketPivot.position.set(0, -0.058, 0.018);
    this.racketPivot.rotation.set(Math.PI * 0.45, 0, 0);
    this.rightWrist.add(this.racketPivot);
    this.racketPivot.add(this.racketMeshGroup);

    this.racketHeadMarker.position.set(0, 0.545, 0);
    this.racketPivot.add(this.racketHeadMarker);

    // 6. LEFT ARM (Balance Arm) with open athletic hand
    this.leftClavicle.position.set(0.192, 0.235, 0);
    this.chest.add(this.leftClavicle);

    const lShoulderCap = new THREE.SphereGeometry(0.064, 12, 10);
    lShoulderCap.scale(1.02, 0.96, 0.92);
    this.addMesh(this.leftClavicle, lShoulderCap, this.shirtMat, -0.01, 0.005, 0);

    this.leftClavicle.add(this.leftUpperArm);
    this.buildArmLimbs(
      this.leftUpperArm,
      this.leftElbow,
      this.leftWrist,
      skinMat,
      false,
      false
    );

    // 7. RIGHT & LEFT LEGS (Sculpted shorts, quads, knees, gastrocnemius calves, crew socks & court shoes)
    this.buildLeg(
      this.rightThigh,
      this.rightKnee,
      this.rightAnkle,
      -0.098,
      skinMat,
      sockMat,
      sockTrimMat
    );
    this.buildLeg(
      this.leftThigh,
      this.leftKnee,
      this.leftAnkle,
      0.098,
      skinMat,
      sockMat,
      sockTrimMat
    );
  }

  private buildRealisticHead(
    skinMat: THREE.Material,
    lipMat: THREE.Material,
    hairMat: THREE.Material,
    scleraMat: THREE.Material,
    irisMat: THREE.Material,
    headbandVisible: boolean
  ): void {
    // Sculpted skull + jawline profile (narrower chin, fuller cheeks & cranium)
    const headGeo = createEllipticLathe(
      [
        [0.025, 0.0],
        [0.058, 0.016],
        [0.082, 0.048],
        [0.098, 0.095],
        [0.102, 0.145],
        [0.095, 0.19],
        [0.065, 0.218],
        [0.01, 0.228],
      ],
      0.92,
      1.04,
      18
    );
    this.addMesh(this.head, headGeo, skinMat, 0, -0.005, 0.004);

    // Defined chin / jaw forward projection
    const chinGeo = new THREE.SphereGeometry(0.036, 10, 8);
    chinGeo.scale(1.15, 0.85, 1.15);
    this.addMesh(this.head, chinGeo, skinMat, 0, 0.022, 0.066, false);

    // Brow ridge
    const browRidgeGeo = new THREE.BoxGeometry(0.118, 0.016, 0.026);
    this.addMesh(this.head, browRidgeGeo, skinMat, 0, 0.122, 0.088, false);

    // Nose bridge & tip
    const noseBridgeGeo = new THREE.ConeGeometry(0.015, 0.048, 8);
    noseBridgeGeo.rotateX(Math.PI * 0.34);
    noseBridgeGeo.scale(0.85, 1, 1.1);
    this.addMesh(this.head, noseBridgeGeo, skinMat, 0, 0.094, 0.104, false);

    // Mouth / lips contour
    const mouthGeo = new THREE.CapsuleGeometry(0.0045, 0.028, 4, 8);
    mouthGeo.rotateZ(Math.PI * 0.5);
    this.addMesh(this.head, mouthGeo, lipMat, 0, 0.048, 0.092, false);

    // Eyes (sclera + iris + eyebrows)
    const eyeOffsets = [-0.036, 0.036];
    const browTilt = this.side === 'ai' ? 0.14 : 0.06;
    for (const ex of eyeOffsets) {
      const sign = Math.sign(ex);
      const scleraGeo = new THREE.SphereGeometry(0.0135, 10, 8);
      scleraGeo.scale(1.18, 0.78, 0.65);
      this.addMesh(this.head, scleraGeo, scleraMat, ex, 0.108, 0.093, false);

      const irisGeo = new THREE.SphereGeometry(0.0082, 8, 8);
      irisGeo.scale(1, 0.95, 0.6);
      this.addMesh(this.head, irisGeo, irisMat, ex * 0.98, 0.108, 0.098, false);

      const browGeo = new THREE.BoxGeometry(0.032, 0.0065, 0.012);
      const brow = this.addMesh(this.head, browGeo, hairMat, ex, 0.125, 0.096, false);
      brow.rotation.z = -sign * browTilt;
    }

    // Sculpted ears
    const earGeo = new THREE.SphereGeometry(0.023, 10, 8);
    earGeo.scale(0.42, 1.15, 0.78);
    this.addMesh(this.head, earGeo, skinMat, -0.095, 0.098, -0.002, false);
    this.addMesh(this.head, earGeo.clone(), skinMat, 0.095, 0.098, -0.002, false);

    // Multi-layered athletic haircut (crown volume + tapered back + sideburns + front fringe)
    const hairCapGeo = new THREE.SphereGeometry(0.106, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.62);
    hairCapGeo.scale(0.95, 1.08, 1.08);
    this.addMesh(this.head, hairCapGeo, hairMat, 0, 0.116, -0.008);

    const hairBackGeo = new THREE.SphereGeometry(0.094, 12, 10);
    hairBackGeo.scale(0.92, 1.05, 0.85);
    this.addMesh(this.head, hairBackGeo, hairMat, 0, 0.102, -0.034);

    if (this.side === 'player') {
      // Dynamic swept athletic top spikes/fringe
      const crownGeo = new THREE.ConeGeometry(0.068, 0.065, 10);
      crownGeo.rotateX(-0.45);
      crownGeo.scale(1.15, 0.85, 1.25);
      this.addMesh(this.head, crownGeo, hairMat, 0.008, 0.215, 0.024);
    } else {
      // Sleek textured crop for AI opponent
      const cropGeo = new THREE.SphereGeometry(0.075, 12, 8);
      cropGeo.scale(1.12, 0.52, 1.18);
      this.addMesh(this.head, cropGeo, hairMat, 0, 0.212, 0.014);
    }

    // Sideburns
    const sideburnGeo = new THREE.BoxGeometry(0.01, 0.042, 0.022);
    this.addMesh(this.head, sideburnGeo, hairMat, -0.091, 0.106, 0.026, false);
    this.addMesh(this.head, sideburnGeo.clone(), hairMat, 0.091, 0.106, 0.026, false);

    // Athletic sweatband
    const headbandGeo = new THREE.TorusGeometry(0.097, 0.0155, 8, 24);
    headbandGeo.rotateX(Math.PI * 0.5);
    headbandGeo.scale(0.95, 1.06, 1);
    this.headbandMesh = this.addMesh(this.head, headbandGeo, this.headbandMat, 0, 0.148, 0.004, false);
    this.headbandMesh.visible = headbandVisible;
  }

  private buildArmLimbs(
    upperArm: THREE.Group,
    elbow: THREE.Group,
    wrist: THREE.Group,
    skinMat: THREE.Material,
    isRacketHand: boolean,
    wristbandVisible: boolean
  ): void {
    // Tailored jersey sleeve + cuff band
    const sleeveGeo = createEllipticLathe(
      [
        [0.052, -0.125],
        [0.056, -0.06],
        [0.061, 0.01],
      ],
      1,
      0.96,
      12
    );
    this.addMesh(upperArm, sleeveGeo, this.shirtMat, 0, 0, 0);

    const cuffGeo = new THREE.TorusGeometry(0.051, 0.0045, 6, 16);
    cuffGeo.rotateX(Math.PI * 0.5);
    this.addMesh(upperArm, cuffGeo, this.collarMat, 0, -0.124, 0, false);

    // Muscular bicep/tricep upper arm
    const bicepGeo = createEllipticLathe(
      [
        [0.038, -0.285],
        [0.046, -0.21],
        [0.049, -0.15],
        [0.047, -0.11],
      ],
      0.96,
      1.04,
      12
    );
    this.addMesh(upperArm, bicepGeo, skinMat, 0, 0, 0);

    // Elbow joint sphere
    const elbowSphere = new THREE.SphereGeometry(0.038, 10, 8);
    this.addMesh(upperArm, elbowSphere, skinMat, 0, -0.288, 0, false);

    // Forearm (wider extensor near elbow, slimming gracefully to wrist)
    elbow.position.set(0, -0.29, 0);
    upperArm.add(elbow);

    const forearmGeo = createEllipticLathe(
      [
        [0.027, -0.245],
        [0.032, -0.17],
        [0.041, -0.07],
        [0.038, 0.0],
      ],
      0.96,
      1.02,
      12
    );
    this.addMesh(elbow, forearmGeo, skinMat, 0, 0, 0);

    const wbMesh = this.addMesh(
      elbow,
      new THREE.CylinderGeometry(0.033, 0.031, 0.052, 12),
      this.wristbandMat,
      0,
      -0.212,
      0
    );
    wbMesh.visible = wristbandVisible;
    if (isRacketHand) {
      this.rightWristbandMesh = wbMesh;
    } else {
      this.leftWristbandMesh = wbMesh;
    }

    // Wrist & Sculpted Hand with thumb + fingers
    wrist.position.set(0, -0.252, 0);
    elbow.add(wrist);

    const palmGeo = new THREE.SphereGeometry(0.029, 10, 8);
    palmGeo.scale(0.88, 1.18, 0.58);
    this.addMesh(wrist, palmGeo, skinMat, 0, -0.03, 0.004);

    if (isRacketHand) {
      // Curled fingers wrapping tightly around the racket grip
      const gripFingersGeo = new THREE.CylinderGeometry(0.022, 0.021, 0.046, 10);
      gripFingersGeo.rotateZ(Math.PI * 0.5);
      this.addMesh(wrist, gripFingersGeo, skinMat, 0, -0.052, 0.018, false);

      const thumbGeo = new THREE.CapsuleGeometry(0.0085, 0.024, 4, 6);
      thumbGeo.rotateX(0.6);
      thumbGeo.rotateZ(-0.5);
      this.addMesh(wrist, thumbGeo, skinMat, 0.018, -0.038, 0.022, false);
    } else {
      // Natural athletic poised fingers on non-racket balance hand
      for (let f = 0; f < 4; f++) {
        const fx = -0.015 + f * 0.01;
        const len = f === 1 || f === 2 ? 0.028 : 0.023;
        const fGeo = new THREE.CapsuleGeometry(0.0055, len, 4, 6);
        const finger = this.addMesh(wrist, fGeo, skinMat, fx, -0.066, 0.008, false);
        finger.rotation.x = 0.28;
      }
      const lThumbGeo = new THREE.CapsuleGeometry(0.0068, 0.022, 4, 6);
      const lThumb = this.addMesh(wrist, lThumbGeo, skinMat, -0.024, -0.036, 0.014, false);
      lThumb.rotation.z = 0.52;
      lThumb.rotation.x = 0.25;
    }
  }

  private buildLeg(
    thigh: THREE.Group,
    knee: THREE.Group,
    ankle: THREE.Group,
    offsetX: number,
    skinMat: THREE.Material,
    sockMat: THREE.Material,
    sockTrimMat: THREE.Material
  ): void {
    thigh.position.set(offsetX, -0.05, 0);
    this.pelvis.add(thigh);

    // Flared athletic shorts leg
    const shortLegGeo = createEllipticLathe(
      [
        [0.094, -0.215],
        [0.091, -0.11],
        [0.088, 0.01],
      ],
      1.02,
      1.04,
      14
    );
    this.addMesh(thigh, shortLegGeo, this.shortsMat, 0, 0, 0);

    // Muscular quadriceps & hamstring thigh
    const quadGeo = createEllipticLathe(
      [
        [0.054, -0.415],
        [0.066, -0.31],
        [0.075, -0.22],
        [0.078, -0.16],
      ],
      0.98,
      1.05,
      14
    );
    this.addMesh(thigh, quadGeo, skinMat, 0, 0, 0);

    // Patella / sculpted knee joint
    const kneeCapGeo = new THREE.SphereGeometry(0.053, 10, 8);
    kneeCapGeo.scale(0.95, 1.05, 1.02);
    this.addMesh(thigh, kneeCapGeo, skinMat, 0, -0.418, 0.004, false);

    knee.position.set(0, -0.42, 0);
    thigh.add(knee);

    // Anatomical gastrocnemius calf tapering into Achilles tendon
    const calfGeo = createEllipticLathe(
      [
        [0.036, -0.31],
        [0.043, -0.23],
        [0.058, -0.13],
        [0.055, -0.05],
        [0.05, 0.0],
      ],
      0.96,
      1.06,
      14
    );
    this.addMesh(knee, calfGeo, skinMat, 0, 0, -0.004);

    // Athletic crew sock with double sport stripe
    const sockGeo = new THREE.CylinderGeometry(0.044, 0.039, 0.135, 12);
    this.addMesh(knee, sockGeo, sockMat, 0, -0.345, 0);

    const stripeGeo = new THREE.CylinderGeometry(0.045, 0.045, 0.014, 12);
    this.addMesh(knee, stripeGeo, sockTrimMat, 0, -0.292, 0, false);

    ankle.position.set(0, -0.41, 0);
    knee.add(ankle);

    this.buildCourtShoe(ankle, Math.sign(offsetX));
  }

  private buildCourtShoe(ankle: THREE.Group, sideSign: number): void {
    // Contoured gum/cushion outsole (rounded heel & rounded toe box)
    const soleMidGeo = new THREE.CapsuleGeometry(0.045, 0.145, 6, 12);
    soleMidGeo.rotateX(Math.PI * 0.5);
    soleMidGeo.scale(1.06, 0.34, 1);
    this.addMesh(ankle, soleMidGeo, this.gumSoleMat, 0, -0.041, 0.045);

    // White EVA midsole wedge
    const evaGeo = new THREE.CapsuleGeometry(0.043, 0.14, 6, 12);
    evaGeo.rotateX(Math.PI * 0.5);
    evaGeo.scale(1.03, 0.38, 0.98);
    this.addMesh(ankle, evaGeo, this.shoeUpperMat, 0, -0.028, 0.044);

    // Sculpted forefoot & vamp upper
    const vampGeo = new THREE.CapsuleGeometry(0.041, 0.125, 8, 12);
    vampGeo.rotateX(Math.PI * 0.46);
    vampGeo.scale(1.0, 0.68, 1);
    this.addMesh(ankle, vampGeo, this.shoeUpperMat, 0, -0.011, 0.05);

    // Heel cup counter
    const heelCupGeo = new THREE.CylinderGeometry(0.039, 0.043, 0.058, 12);
    heelCupGeo.scale(0.98, 1, 1.08);
    this.addMesh(ankle, heelCupGeo, this.shoeAccentMat, 0, -0.004, -0.024);

    // Padded tongue
    const tongueGeo = new THREE.BoxGeometry(0.048, 0.036, 0.055);
    tongueGeo.rotateX(-0.55);
    this.addMesh(ankle, tongueGeo, this.shoeUpperMat, 0, 0.016, 0.025, false);

    // Lateral stability claw stripe on outer side of shoe
    const clawGeo = new THREE.BoxGeometry(0.012, 0.026, 0.105);
    const claw = this.addMesh(
      ankle,
      clawGeo,
      this.shoeAccentMat,
      sideSign * 0.041,
      -0.012,
      0.048,
      false
    );
    claw.rotation.x = 0.08;
  }

  private clearRacketResources(): void {
    while (this.racketMeshGroup.children.length > 0) {
      this.racketMeshGroup.remove(this.racketMeshGroup.children[0]);
    }
    for (const g of this.racketGeometries) g.dispose();
    for (const m of this.racketMaterials) m.dispose();
    for (const t of this.racketTextures) t.dispose();
    this.racketGeometries = [];
    this.racketMaterials = [];
    this.racketTextures = [];
  }

  private addRacketMesh(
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
    this.racketMeshGroup.add(mesh);
    this.racketGeometries.push(geo);
    return mesh;
  }

  private rebuildRacketMeshes(racket: RacketSpec, gripColorHex: string): void {
    this.clearRacketResources();

    const gripMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(gripColorHex),
      roughness: 0.88,
      metalness: 0.02,
    });
    const coneMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(racket.shaftColor),
      roughness: 0.36,
      metalness: 0.55,
    });
    const shaftMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(racket.shaftColor),
      roughness: 0.28,
      metalness: 0.68,
    });
    const frameMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(racket.frameColor),
      roughness: 0.24,
      metalness: racket.category === 'legend' ? 0.72 : 0.54,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(racket.frameAccent),
      roughness: 0.28,
      metalness: 0.62,
    });

    const stringTex = this.createStringBedTexture(racket.stringColor);
    const stringMat = new THREE.MeshBasicMaterial({
      map: stringTex,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    this.racketTextures.push(stringTex);
    this.racketMaterials.push(gripMat, coneMat, shaftMat, frameMat, accentMat, stringMat);

    this.addRacketMesh(new THREE.CylinderGeometry(0.0145, 0.0155, 0.17, 10), gripMat, 0, 0.04, 0);
    this.addRacketMesh(new THREE.CylinderGeometry(0.0158, 0.0158, 0.014, 10), accentMat, 0, -0.044, 0, false);
    this.addRacketMesh(new THREE.CylinderGeometry(0.0082, 0.0145, 0.036, 10), coneMat, 0, 0.142, 0);

    const shaftRadius =
      racket.stiffness === 'sieu_cung'
        ? 0.0041
        : racket.stiffness === 'cung'
          ? 0.0044
          : racket.stiffness === 'trung_binh'
            ? 0.0047
            : 0.005;
    this.addRacketMesh(new THREE.CylinderGeometry(shaftRadius, shaftRadius * 1.06, 0.26, 8), shaftMat, 0, 0.28, 0);
    this.addRacketMesh(new THREE.CylinderGeometry(shaftRadius * 1.25, shaftRadius * 1.25, 0.045, 8), accentMat, 0, 0.25, 0, false);

    const tJointW = racket.frameShape === 'box' ? 0.028 : racket.frameShape === 'sword' ? 0.02 : 0.023;
    this.addRacketMesh(new THREE.BoxGeometry(tJointW, 0.028, 0.013), accentMat, 0, 0.412, 0);

    const headCenterY = racket.frameShape === 'compact' ? 0.534 : 0.546;
    const contour2D = createFrameContourPoints(racket.frameShape);
    const contour3D = contour2D.map((p) => new THREE.Vector3(p.x, p.y, 0));
    const curve = new THREE.CatmullRomCurve3(contour3D, true, 'centripetal');

    const tubeRadius =
      racket.frameShape === 'box'
        ? 0.0086
        : racket.frameShape === 'aero'
          ? 0.0064
          : racket.frameShape === 'sword'
            ? 0.0074
            : racket.frameShape === 'compact'
              ? 0.0068
              : 0.0072;
    const radialSegs = racket.frameShape === 'sword' ? 4 : racket.frameShape === 'box' ? 6 : 10;

    const frameGeo = new THREE.TubeGeometry(curve, 44, tubeRadius, radialSegs, true);
    if (racket.frameShape === 'aero') {
      frameGeo.scale(1, 1, 0.62);
    } else if (racket.frameShape === 'box') {
      frameGeo.scale(1, 1, 1.15);
    } else if (racket.frameShape === 'sword') {
      frameGeo.scale(1, 1, 0.78);
    } else {
      frameGeo.scale(1, 1, 0.85);
    }
    this.addRacketMesh(frameGeo, frameMat, 0, headCenterY, 0);

    const topPts = contour3D.filter((p) => p.y > 0.088);
    if (topPts.length >= 3) {
      const topCurve = new THREE.CatmullRomCurve3(topPts, false);
      const topAccentGeo = new THREE.TubeGeometry(topCurve, 14, tubeRadius * 1.12, 8, false);
      this.addRacketMesh(topAccentGeo, accentMat, 0, headCenterY, 0, false);
    }

    const sideBadgeGeo = new THREE.BoxGeometry(0.012, 0.044, 0.015);
    const maxX = Math.max(...contour2D.map((p) => p.x));
    this.addRacketMesh(sideBadgeGeo, accentMat, maxX, headCenterY + 0.01, 0, false);
    this.addRacketMesh(sideBadgeGeo.clone(), accentMat, -maxX, headCenterY + 0.01, 0, false);

    const bedShape = new THREE.Shape(contour2D.map((p) => new THREE.Vector2(p.x * 0.96, p.y * 0.96)));
    const bedGeo = new THREE.ShapeGeometry(bedShape, 12);
    const pos = bedGeo.attributes.position as THREE.BufferAttribute;
    const uv = bedGeo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const ux = (pos.getX(i) + 0.11) / 0.22;
      const uy = (pos.getY(i) + 0.14) / 0.28;
      uv.setXY(i, ux, uy);
    }
    uv.needsUpdate = true;
    this.addRacketMesh(bedGeo, stringMat, 0, headCenterY, 0, false);

    this.racketHeadMarker.position.set(0, headCenterY, 0);
  }

  public applyEquipment(racket: RacketSpec, gear: EquippedGear): void {
    const shirt = getGearItemById(gear.shirt);
    if (shirt) {
      const nextTex = this.createJerseyTexture(
        shirt.primaryColor,
        shirt.accentColor,
        shirt.pattern ?? 'diagonal'
      );
      if (this.shirtTex) {
        this.shirtTex.dispose();
      }
      this.shirtTex = nextTex;
      this.shirtMat.map = nextTex;
      this.shirtMat.needsUpdate = true;
      this.collarMat.color.set(shirt.accentColor);
    }

    const shorts = getGearItemById(gear.shorts);
    if (shorts) {
      const nextShortsTex = this.createShortsTexture(shorts.primaryColor, shorts.accentColor);
      if (this.shortsTex) {
        this.shortsTex.dispose();
      }
      this.shortsTex = nextShortsTex;
      this.shortsMat.map = nextShortsTex;
      this.shortsMat.needsUpdate = true;
    }

    const shoes = getGearItemById(gear.shoes);
    if (shoes) {
      this.shoeUpperMat.color.set(shoes.primaryColor);
      this.shoeAccentMat.color.set(shoes.accentColor);
      this.gumSoleMat.color.set(shoes.soleColor ?? '#b98249');
    }

    const headband = getGearItemById(gear.headband);
    if (headband) {
      this.headbandMesh.visible = !headband.hidden;
      this.headbandMat.color.set(headband.primaryColor);
    }

    const wristband = getGearItemById(gear.wristband);
    if (wristband) {
      this.rightWristbandMesh.visible = !wristband.hidden;
      this.leftWristbandMesh.visible = !wristband.hidden;
      this.wristbandMat.color.set(wristband.primaryColor);
    }

    const grip = getGearItemById(gear.grip);
    const gripHex = grip ? grip.primaryColor : racket.defaultGripColor;
    this.rebuildRacketMeshes(racket, gripHex);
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
      this.runPhase += dt * (4.4 + speed * 1.95);
    }

    const baseYaw = params.facingZ < 0 ? Math.PI : 0;
    let desiredYaw = baseYaw;
    if (params.animState === 'showcase' && params.showcaseYaw !== undefined) {
      desiredYaw = params.showcaseYaw;
    } else if (speed > 0.45 && params.animState === 'move') {
      const moveYaw = Math.atan2(params.vx, params.vz);
      const diff = Math.atan2(Math.sin(moveYaw - baseYaw), Math.cos(moveYaw - baseYaw));
      desiredYaw = baseYaw + diff * 0.46;
    } else if (params.animState === 'charge') {
      desiredYaw = baseYaw + (params.forehand ? -0.48 : 0.5);
    } else if (params.animState === 'jump_rise' || params.animState === 'jump_air') {
      desiredYaw = baseYaw - 0.38;
    }

    const yawDelta = Math.atan2(Math.sin(desiredYaw - this.currentYaw), Math.cos(desiredYaw - this.currentYaw));
    this.currentYaw += yawDelta * Math.min(1, dt * 14);
    this.rigPivot.rotation.y = this.currentYaw;

    // Natural athletic lateral body bank/lean during quick movement
    const forwardSign = params.facingZ < 0 ? -1 : 1;
    const desiredLeanZ =
      params.animState === 'move'
        ? THREE.MathUtils.clamp(params.vx * forwardSign * 0.032, -0.14, 0.14)
        : 0;
    this.currentLeanZ = THREE.MathUtils.lerp(this.currentLeanZ, desiredLeanZ, Math.min(1, dt * 10));
    this.rigPivot.rotation.z = this.currentLeanZ;

    const shadowScale = Math.max(0.42, 1 - params.jumpHeight * 0.42);
    this.blobShadow.scale.set(shadowScale, shadowScale, 1);
    this.shadowMat.opacity = Math.max(0.16, 0.52 - params.jumpHeight * 0.24);

    const maxStamina = params.maxStamina ?? STAMINA.MAX;
    const lowThreshold = STAMINA.LOW_THRESHOLD * (maxStamina / STAMINA.MAX);
    if (params.animState !== 'showcase' && params.stamina < lowThreshold) {
      const ratio = 1 - Math.max(0, params.stamina) / Math.max(1, lowThreshold);
      this.fatigueMat.opacity = 0.25 + ratio * 0.52;
      this.fatigueMat.color.setHex(params.stamina < STAMINA.JUMP_SMASH_LOCK ? 0xef4444 : 0xf97316);
      const pulse = 1 + Math.sin(this.idlePhase * 2.5) * 0.05;
      this.fatigueRing.scale.set(pulse, pulse, 1);
    } else {
      this.fatigueMat.opacity = 0;
    }

    let pelvisY = 0.89 + params.jumpHeight;
    let pelvisYaw = 0;
    let spinePitch = 0.14;
    let chestYaw = 0;
    let rThighX = -0.22;
    let rThighZ = -0.04;
    let rKneeX = 0.44;
    let rAnkleX = -0.18;
    let lThighX = -0.22;
    let lThighZ = 0.04;
    let lKneeX = 0.44;
    let lAnkleX = -0.18;
    let rArmX = -0.58;
    let rArmY = 0;
    let rArmZ = -0.18;
    let rElbowX = -0.82;
    let rWristX = 0.15;
    let lArmX = -0.45;
    let lArmZ = 0.28;
    let lElbowX = -0.75;

    if (params.animState === 'showcase') {
      const breathe = Math.sin(this.idlePhase * 0.72) * 0.012;
      pelvisY = 0.91 + breathe;
      pelvisYaw = 0.08;
      spinePitch = 0.04;
      chestYaw = -0.16;
      rThighX = -0.08;
      rThighZ = -0.06;
      rKneeX = 0.16;
      rAnkleX = -0.08;
      lThighX = -0.04;
      lThighZ = 0.06;
      lKneeX = 0.1;
      lAnkleX = -0.06;
      rArmX = -0.92;
      rArmY = 0.26;
      rArmZ = -0.22;
      rElbowX = -1.04;
      rWristX = -0.2;
      lArmX = -0.2;
      lArmZ = 0.2;
      lElbowX = -0.48;
    } else if (params.animState === 'idle') {
      const bob = Math.sin(this.idlePhase) * 0.018;
      pelvisY = 0.86 + bob + params.jumpHeight;
      rThighX = -0.28 - bob * 1.3;
      rThighZ = -0.06;
      rKneeX = 0.56 + bob * 2.3;
      rAnkleX = -0.24;
      lThighX = -0.28 - bob * 1.3;
      lThighZ = 0.06;
      lKneeX = 0.56 + bob * 2.3;
      lAnkleX = -0.24;
      spinePitch = 0.18;
      rArmX = -0.62 + bob * 0.6;
      lArmX = -0.48 - bob * 0.5;
    } else if (params.animState === 'split_step') {
      const p = Math.min(1, params.animTime / 0.18);
      const hop = Math.sin(p * Math.PI) * 0.09;
      pelvisY = 0.84 + hop + params.jumpHeight;
      rThighX = -0.44;
      rThighZ = -0.11;
      rKneeX = 0.82;
      rAnkleX = -0.32;
      lThighX = -0.44;
      lThighZ = 0.11;
      lKneeX = 0.82;
      lAnkleX = -0.32;
      spinePitch = 0.26;
    } else if (params.animState === 'move') {
      const stride = Math.sin(this.runPhase);
      const lift = Math.abs(Math.cos(this.runPhase));
      const speedNorm = Math.min(1, speed / PLAYER_PARAMS.BASE_MAX_SPEED);
      pelvisY = 0.85 + lift * 0.048 * speedNorm + params.jumpHeight;
      pelvisYaw = stride * 0.12 * speedNorm;
      spinePitch = 0.18 + speedNorm * 0.2;
      chestYaw = -stride * 0.16 * speedNorm;

      rThighX = -0.16 + stride * 0.66 * speedNorm;
      rKneeX = Math.max(0.14, 0.42 + Math.max(0, -stride) * 0.76 * speedNorm);
      rAnkleX = -0.16 + stride * 0.28 * speedNorm;

      lThighX = -0.16 - stride * 0.66 * speedNorm;
      lKneeX = Math.max(0.14, 0.42 + Math.max(0, stride) * 0.76 * speedNorm);
      lAnkleX = -0.16 - stride * 0.28 * speedNorm;

      rArmX = -0.54 - stride * 0.26 * speedNorm;
      lArmX = -0.34 + stride * 0.54 * speedNorm;
      lArmZ = 0.32;
      lElbowX = -0.88;
    } else if (params.animState === 'jump_rise') {
      const p = Math.min(1, params.animTime / 0.12);
      pelvisY = 0.8 + params.jumpHeight;
      spinePitch = THREE.MathUtils.lerp(0.36, -0.18, p);
      chestYaw = -0.58 * p;
      rThighX = THREE.MathUtils.lerp(-0.62, 0.18, p);
      rKneeX = THREE.MathUtils.lerp(1.12, 0.82, p);
      rAnkleX = THREE.MathUtils.lerp(-0.35, 0.38, p);
      lThighX = THREE.MathUtils.lerp(-0.62, 0.22, p);
      lKneeX = THREE.MathUtils.lerp(1.12, 0.85, p);
      lAnkleX = THREE.MathUtils.lerp(-0.35, 0.38, p);
      rArmX = THREE.MathUtils.lerp(-0.7, -2.35, p);
      rArmZ = -0.45;
      rElbowX = -1.25;
      // Left arm points up toward the incoming shuttle
      lArmX = -1.75 * p - 0.4;
      lArmZ = 0.42;
      lElbowX = -0.32;
    } else if (params.animState === 'jump_air') {
      const vy = params.jumpVy ?? 0;
      const apexBlend = THREE.MathUtils.clamp(1 - Math.abs(vy) / 5.5, 0, 1);
      pelvisY = 0.91 + params.jumpHeight;
      pelvisYaw = -0.22;
      spinePitch = -0.26 * apexBlend + 0.04;
      chestYaw = -0.78;
      rThighX = 0.24 * apexBlend - 0.1;
      rKneeX = 0.98 * apexBlend + 0.38;
      rAnkleX = 0.42;
      lThighX = 0.28 * apexBlend - 0.08;
      lKneeX = 1.02 * apexBlend + 0.35;
      lAnkleX = 0.42;
      rArmX = -2.55;
      rArmZ = -0.52;
      rElbowX = -1.35;
      rWristX = -0.38;
      // Left non-racket arm raised high as targeting sightline
      lArmX = -1.95;
      lArmZ = 0.46;
      lElbowX = -0.28;
    } else if (params.animState === 'jump_land') {
      const p = Math.min(1, params.animTime / 0.2);
      const absorb = Math.sin(p * Math.PI);
      pelvisY = 0.86 - absorb * 0.17;
      spinePitch = 0.2 + absorb * 0.25;
      rThighX = -0.26 - absorb * 0.44;
      rThighZ = -0.08;
      rKneeX = 0.52 + absorb * 0.74;
      rAnkleX = -0.24 - absorb * 0.22;
      lThighX = -0.26 - absorb * 0.44;
      lThighZ = 0.08;
      lKneeX = 0.52 + absorb * 0.74;
      lAnkleX = -0.24 - absorb * 0.22;
      rArmX = -0.62;
      rElbowX = -0.78;
      lArmX = -0.5;
      lArmZ = 0.38;
    } else if (params.animState === 'charge') {
      const c = Math.max(0, Math.min(1, params.chargeRatio));
      const inAir = params.jumpHeight > 0.08;
      pelvisY = (inAir ? 0.9 : 0.82 - c * 0.06) + params.jumpHeight;
      pelvisYaw = params.forehand ? -0.18 * c : 0.18 * c;
      spinePitch = inAir ? -0.24 : 0.2 - c * 0.14;
      chestYaw = params.forehand ? -0.52 - c * 0.36 : 0.48 + c * 0.34;
      rThighX = inAir ? 0.2 : -0.44;
      rKneeX = inAir ? 0.94 : 0.78;
      rAnkleX = inAir ? 0.38 : -0.28;
      lThighX = inAir ? 0.24 : -0.34;
      lKneeX = inAir ? 0.96 : 0.64;
      lAnkleX = inAir ? 0.38 : -0.22;

      if (params.forehand) {
        rArmX = -1.68 - c * 0.68;
        rArmZ = -0.48 - c * 0.22;
        rElbowX = -1.18 - c * 0.24;
        rWristX = -0.36;
        // Left sightline arm tracks up toward shuttle
        lArmX = -1.45 - c * 0.45;
        lArmZ = 0.44;
        lElbowX = -0.32;
      } else {
        rArmX = -0.95 - c * 0.32;
        rArmZ = 0.65 + c * 0.28;
        rElbowX = -1.25;
        rWristX = 0.35;
        lArmX = -0.68;
        lArmZ = 0.58;
        lElbowX = -0.65;
      }
    } else if (params.animState === 'lunge') {
      const t = Math.min(1, params.animTime / 0.34);
      const env = Math.sin(t * Math.PI);
      pelvisY = 0.84 - env * 0.24;
      spinePitch = 0.26 + env * 0.36;
      rThighX = -0.86 * env - 0.18;
      rKneeX = 1.18 * env + 0.25;
      rAnkleX = -0.32 * env - 0.12;
      lThighX = 0.52 * env;
      lKneeX = 0.28 * env;
      lAnkleX = 0.35 * env;
      rArmX = -1.35 * env - 0.4;
      rElbowX = -0.22;
      // Left arm extends backward for lunge counterbalance
      lArmX = 0.78 * env;
      lArmZ = 0.64;
      lElbowX = -0.35;
    } else if (
      params.animState === 'swing_clear' ||
      params.animState === 'swing_drop' ||
      params.animState === 'swing_drive' ||
      params.animState === 'swing_serve'
    ) {
      const dur = params.animState === 'swing_drop' ? 0.34 : 0.3;
      const p = Math.min(1, params.animTime / dur);
      const whip = p < 0.42 ? p / 0.42 : 1 - ((p - 0.42) / 0.58) * 0.25;

      if (params.animState === 'swing_serve') {
        pelvisY = 0.85;
        spinePitch = 0.2;
        chestYaw = THREE.MathUtils.lerp(-0.28, 0.32, whip);
        rArmX = THREE.MathUtils.lerp(0.32, -1.05, whip);
        rElbowX = THREE.MathUtils.lerp(-0.55, -0.35, whip);
        rWristX = THREE.MathUtils.lerp(-0.2, 0.45, whip);
        lArmX = THREE.MathUtils.lerp(-0.85, -0.25, whip);
        lArmZ = 0.25;
      } else if (params.forehand) {
        pelvisYaw = THREE.MathUtils.lerp(-0.2, 0.18, whip);
        chestYaw = THREE.MathUtils.lerp(-0.74, 0.62, whip);
        rArmX = THREE.MathUtils.lerp(-2.38, -0.42, whip);
        rArmZ = THREE.MathUtils.lerp(-0.52, 0.24, whip);
        rElbowX = THREE.MathUtils.lerp(-1.25, -0.2, Math.min(1, whip * 1.15));
        rWristX = THREE.MathUtils.lerp(-0.38, 0.65, Math.max(0, (p - 0.2) * 1.6));
        // Left arm tucks down across ribs to accelerate torso rotation
        lArmX = THREE.MathUtils.lerp(-1.6, 0.25, whip);
        lArmZ = THREE.MathUtils.lerp(0.45, 0.28, whip);
        lElbowX = THREE.MathUtils.lerp(-0.35, -1.05, whip);
      } else {
        chestYaw = THREE.MathUtils.lerp(0.68, -0.48, whip);
        rArmX = THREE.MathUtils.lerp(-1.15, -0.65, whip);
        rArmZ = THREE.MathUtils.lerp(0.75, -0.58, whip);
        rElbowX = THREE.MathUtils.lerp(-1.2, -0.2, whip);
        rWristX = THREE.MathUtils.lerp(0.35, -0.55, whip);
        lArmX = 0.35;
        lArmZ = 0.48;
      }
    } else if (params.animState === 'jump_smash') {
      const dur = 0.46;
      const p = Math.min(1, params.animTime / dur);
      if (p < 0.22) {
        const k = p / 0.22;
        pelvisYaw = -0.25 * k;
        spinePitch = THREE.MathUtils.lerp(-0.1, -0.34, k);
        chestYaw = -0.86 * k;
        rArmX = THREE.MathUtils.lerp(-2.1, -2.74, k);
        rArmZ = -0.55;
        rElbowX = -1.38;
        rThighX = 0.24;
        rKneeX = 0.98;
        rAnkleX = 0.42;
        lThighX = 0.26;
        lKneeX = 0.98;
        lAnkleX = 0.42;
        lArmX = -1.95;
        lArmZ = 0.48;
        lElbowX = -0.28;
      } else if (p < 0.64) {
        const k = (p - 0.22) / 0.42;
        pelvisYaw = THREE.MathUtils.lerp(-0.25, 0.24, k);
        spinePitch = THREE.MathUtils.lerp(-0.34, 0.44, k);
        chestYaw = THREE.MathUtils.lerp(-0.86, 0.78, k);
        rArmX = THREE.MathUtils.lerp(-2.74, -0.28, k);
        rArmZ = THREE.MathUtils.lerp(-0.55, 0.36, k);
        rElbowX = THREE.MathUtils.lerp(-1.38, -0.15, k);
        rWristX = THREE.MathUtils.lerp(-0.45, 0.85, k);
        // Scissor leg kick in air during smash whip!
        rThighX = THREE.MathUtils.lerp(0.24, -0.42, k);
        rKneeX = THREE.MathUtils.lerp(0.98, 0.42, k);
        rAnkleX = 0.2;
        lThighX = THREE.MathUtils.lerp(0.26, 0.32, k);
        lKneeX = THREE.MathUtils.lerp(0.98, 0.58, k);
        lAnkleX = 0.32;
        lArmX = THREE.MathUtils.lerp(-1.95, 0.22, k);
        lArmZ = 0.35;
        lElbowX = -1.05;
      } else {
        const k = (p - 0.64) / 0.36;
        pelvisYaw = THREE.MathUtils.lerp(0.24, 0, k);
        spinePitch = THREE.MathUtils.lerp(0.44, 0.22, k);
        chestYaw = THREE.MathUtils.lerp(0.78, 0.1, k);
        rArmX = THREE.MathUtils.lerp(-0.28, -0.65, k);
        rElbowX = -0.55;
        rThighX = -0.45 * (1 - k * 0.4);
        rKneeX = 0.88 * (1 - k * 0.4);
        lThighX = -0.45 * (1 - k * 0.4);
        lKneeX = 0.88 * (1 - k * 0.4);
        lArmX = -0.45;
        lArmZ = 0.42;
      }
    }

    const blend = Math.min(1, dt * 18);
    this.pelvis.position.y = THREE.MathUtils.lerp(this.pelvis.position.y, pelvisY, blend);
    this.pelvis.rotation.y = THREE.MathUtils.lerp(this.pelvis.rotation.y, pelvisYaw, blend);
    this.spine.rotation.x = THREE.MathUtils.lerp(this.spine.rotation.x, spinePitch, blend);
    this.chest.rotation.y = THREE.MathUtils.lerp(this.chest.rotation.y, chestYaw, blend);

    this.rightThigh.rotation.x = THREE.MathUtils.lerp(this.rightThigh.rotation.x, rThighX, blend);
    this.rightThigh.rotation.z = THREE.MathUtils.lerp(this.rightThigh.rotation.z, rThighZ, blend);
    this.rightKnee.rotation.x = THREE.MathUtils.lerp(this.rightKnee.rotation.x, rKneeX, blend);
    this.rightAnkle.rotation.x = THREE.MathUtils.lerp(this.rightAnkle.rotation.x, rAnkleX, blend);

    this.leftThigh.rotation.x = THREE.MathUtils.lerp(this.leftThigh.rotation.x, lThighX, blend);
    this.leftThigh.rotation.z = THREE.MathUtils.lerp(this.leftThigh.rotation.z, lThighZ, blend);
    this.leftKnee.rotation.x = THREE.MathUtils.lerp(this.leftKnee.rotation.x, lKneeX, blend);
    this.leftAnkle.rotation.x = THREE.MathUtils.lerp(this.leftAnkle.rotation.x, lAnkleX, blend);

    this.rightUpperArm.rotation.x = THREE.MathUtils.lerp(this.rightUpperArm.rotation.x, rArmX, blend);
    this.rightUpperArm.rotation.y = THREE.MathUtils.lerp(this.rightUpperArm.rotation.y, rArmY, blend);
    this.rightUpperArm.rotation.z = THREE.MathUtils.lerp(this.rightUpperArm.rotation.z, rArmZ, blend);
    this.rightElbow.rotation.x = THREE.MathUtils.lerp(this.rightElbow.rotation.x, rElbowX, blend);
    this.rightWrist.rotation.x = THREE.MathUtils.lerp(this.rightWrist.rotation.x, rWristX, blend);

    this.leftUpperArm.rotation.x = THREE.MathUtils.lerp(this.leftUpperArm.rotation.x, lArmX, blend);
    this.leftUpperArm.rotation.z = THREE.MathUtils.lerp(this.leftUpperArm.rotation.z, lArmZ, blend);
    this.leftElbow.rotation.x = THREE.MathUtils.lerp(this.leftElbow.rotation.x, lElbowX, blend);

    // Live head & gaze tracking toward the shuttlecock
    let desiredHeadYaw = 0;
    let desiredHeadPitch = -spinePitch * 0.45;
    if (params.animState !== 'showcase' && params.lookTarget) {
      this.root.updateMatrixWorld(true);
      this.headLookLocalTemp.copy(params.lookTarget);
      this.chest.worldToLocal(this.headLookLocalTemp);
      this.headLookLocalTemp.sub(this.neck.position);
      if (this.headLookLocalTemp.z > 0.25) {
        const rawYaw = Math.atan2(this.headLookLocalTemp.x, this.headLookLocalTemp.z);
        const horiz = Math.hypot(this.headLookLocalTemp.x, this.headLookLocalTemp.z);
        const rawPitch = -Math.atan2(this.headLookLocalTemp.y - 0.14, Math.max(0.2, horiz));
        desiredHeadYaw = THREE.MathUtils.clamp(rawYaw, -0.68, 0.68);
        desiredHeadPitch = THREE.MathUtils.clamp(rawPitch, -0.62, 0.45);
      }
    }
    const headBlend = Math.min(1, dt * 11);
    this.headYaw = THREE.MathUtils.lerp(this.headYaw, desiredHeadYaw, headBlend);
    this.headPitch = THREE.MathUtils.lerp(this.headPitch, desiredHeadPitch, headBlend);
    this.head.rotation.y = this.headYaw;
    this.head.rotation.x = this.headPitch;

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
    if (dist < 0.1 || dist > 2.4) {
      return;
    }

    this.localTargetTemp.copy(contactWorldPos);
    this.chest.worldToLocal(this.localTargetTemp);
    this.localTargetTemp.sub(this.rightClavicle.position);

    const targetPitch = -Math.atan2(this.localTargetTemp.z, -this.localTargetTemp.y);
    const targetRoll = Math.atan2(
      this.localTargetTemp.x,
      Math.hypot(this.localTargetTemp.y, this.localTargetTemp.z)
    );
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
    this.clearRacketResources();
    if (this.shirtTex) {
      this.shirtTex.dispose();
      this.shirtTex = null;
    }
    if (this.shortsTex) {
      this.shortsTex.dispose();
      this.shortsTex = null;
    }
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
