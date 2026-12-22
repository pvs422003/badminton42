import * as THREE from 'three';
import { LandingPoint3, ShuttleState } from './physics';

interface ParticleItem {
  active: boolean;
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
}

interface ShockwaveItem {
  active: boolean;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  age: number;
  life: number;
  maxScale: number;
}

export interface AimVisualConfig {
  visible: boolean;
  targetX: number;
  targetZ: number;
  dispersionRadius: number;
  netBlocked: boolean;
  netHitX: number;
  netHitY: number;
  path: LandingPoint3[];
  isSmash: boolean;
}

const MAX_TRAIL_POINTS = 26;
const PARTICLE_POOL_SIZE = 32;
const SHOCKWAVE_POOL_SIZE = 6;
const MAX_ARC_POINTS = 64;

export class EffectsManager {
  public readonly group = new THREE.Group();

  private readonly shuttleGroup = new THREE.Group();
  private readonly shuttleShadow: THREE.Mesh;

  private readonly trailGeo: THREE.BufferGeometry;
  private readonly trailMat: THREE.MeshBasicMaterial;
  private readonly trailPoints: THREE.Vector3[] = [];
  private readonly trailMesh: THREE.Mesh;

  private readonly aimGroup = new THREE.Group();
  private readonly aimOuterRing: THREE.Mesh;
  private readonly aimOuterMat: THREE.MeshBasicMaterial;
  private readonly aimInnerDot: THREE.Mesh;
  private readonly aimDispersionRing: THREE.Mesh;
  private readonly aimDispersionMat: THREE.MeshBasicMaterial;
  private readonly netBlockMarker: THREE.Group;

  private readonly arcGeo: THREE.BufferGeometry;
  private readonly arcMat: THREE.LineBasicMaterial;
  private readonly arcLine: THREE.Line;

  private readonly homeGroup = new THREE.Group();
  private readonly homeOuterRing: THREE.Mesh;
  private readonly homeTimingRing: THREE.Mesh;
  private readonly homeTimingMat: THREE.MeshBasicMaterial;

  private readonly particles: ParticleItem[] = [];
  private readonly shockwaves: ShockwaveItem[] = [];

  private readonly tempDir = new THREE.Vector3();
  private readonly upVec = new THREE.Vector3(0, 1, 0);
  private readonly quatTemp = new THREE.Quaternion();
  private readonly sideVec = new THREE.Vector3();

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  constructor() {
    this.buildShuttleMesh();

    const sShadowGeo = new THREE.CircleGeometry(0.11, 16);
    const sShadowMat = new THREE.MeshBasicMaterial({
      color: 0x05090e,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });
    this.shuttleShadow = new THREE.Mesh(sShadowGeo, sShadowMat);
    this.shuttleShadow.rotation.x = -Math.PI * 0.5;
    this.shuttleShadow.position.y = 0.012;
    this.group.add(this.shuttleShadow);
    this.geometries.push(sShadowGeo);
    this.materials.push(sShadowMat);

    this.trailGeo = new THREE.BufferGeometry();
    const trailVerts = new Float32Array(MAX_TRAIL_POINTS * 2 * 3);
    this.trailGeo.setAttribute('position', new THREE.BufferAttribute(trailVerts, 3));
    const indices: number[] = [];
    for (let i = 0; i < MAX_TRAIL_POINTS - 1; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
    this.trailGeo.setIndex(indices);
    this.trailMat = new THREE.MeshBasicMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.58,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.trailMesh = new THREE.Mesh(this.trailGeo, this.trailMat);
    this.trailMesh.frustumCulled = false;
    this.group.add(this.trailMesh);
    this.geometries.push(this.trailGeo);
    this.materials.push(this.trailMat);

    const outerAimGeo = new THREE.RingGeometry(0.18, 0.24, 32);
    this.aimOuterMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.aimOuterRing = new THREE.Mesh(outerAimGeo, this.aimOuterMat);
    this.aimOuterRing.rotation.x = -Math.PI * 0.5;
    this.aimGroup.add(this.aimOuterRing);

    const dotGeo = new THREE.CircleGeometry(0.055, 16);
    const dotMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    });
    this.aimInnerDot = new THREE.Mesh(dotGeo, dotMat);
    this.aimInnerDot.rotation.x = -Math.PI * 0.5;
    this.aimGroup.add(this.aimInnerDot);

    const dispGeo = new THREE.RingGeometry(0.95, 1.0, 40);
    this.aimDispersionMat = new THREE.MeshBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.aimDispersionRing = new THREE.Mesh(dispGeo, this.aimDispersionMat);
    this.aimDispersionRing.rotation.x = -Math.PI * 0.5;
    this.aimGroup.add(this.aimDispersionRing);

    this.aimGroup.position.y = 0.018;
    this.aimGroup.visible = false;
    this.group.add(this.aimGroup);
    this.geometries.push(outerAimGeo, dotGeo, dispGeo);
    this.materials.push(this.aimOuterMat, dotMat, this.aimDispersionMat);

    this.netBlockMarker = new THREE.Group();
    const barGeo = new THREE.BoxGeometry(0.24, 0.036, 0.02);
    const barMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
    const barA = new THREE.Mesh(barGeo, barMat);
    barA.rotation.z = Math.PI * 0.25;
    const barB = new THREE.Mesh(barGeo, barMat);
    barB.rotation.z = -Math.PI * 0.25;
    this.netBlockMarker.add(barA, barB);
    this.netBlockMarker.visible = false;
    this.group.add(this.netBlockMarker);
    this.geometries.push(barGeo);
    this.materials.push(barMat);

    this.arcGeo = new THREE.BufferGeometry();
    this.arcGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_ARC_POINTS * 3), 3));
    this.arcMat = new THREE.LineBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.65,
    });
    this.arcLine = new THREE.Line(this.arcGeo, this.arcMat);
    this.arcLine.visible = false;
    this.arcLine.frustumCulled = false;
    this.group.add(this.arcLine);
    this.geometries.push(this.arcGeo);
    this.materials.push(this.arcMat);

    const homeOutGeo = new THREE.RingGeometry(0.28, 0.34, 32);
    const homeOutMat = new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.homeOuterRing = new THREE.Mesh(homeOutGeo, homeOutMat);
    this.homeOuterRing.rotation.x = -Math.PI * 0.5;
    this.homeGroup.add(this.homeOuterRing);

    const homeTimingGeo = new THREE.RingGeometry(0.24, 0.3, 32);
    this.homeTimingMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.homeTimingRing = new THREE.Mesh(homeTimingGeo, this.homeTimingMat);
    this.homeTimingRing.rotation.x = -Math.PI * 0.5;
    this.homeTimingRing.position.y = 0.002;
    this.homeGroup.add(this.homeTimingRing);

    this.homeGroup.position.y = 0.016;
    this.homeGroup.visible = false;
    this.group.add(this.homeGroup);
    this.geometries.push(homeOutGeo, homeTimingGeo);
    this.materials.push(homeOutMat, this.homeTimingMat);

    this.initPools();
  }

  private buildShuttleMesh(): void {
    const corkGeo = new THREE.SphereGeometry(0.025, 12, 10);
    const corkMat = new THREE.MeshStandardMaterial({ color: 0xfdfdfd, roughness: 0.4 });
    const cork = new THREE.Mesh(corkGeo, corkMat);
    this.shuttleGroup.add(cork);

    const bandGeo = new THREE.CylinderGeometry(0.024, 0.024, 0.011, 12);
    const bandMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.5 });
    const band = new THREE.Mesh(bandGeo, bandMat);
    band.position.y = -0.016;
    this.shuttleGroup.add(band);

    const skirtGeo = new THREE.CylinderGeometry(0.019, 0.044, 0.072, 12, 1, true);
    const skirtMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.65,
      side: THREE.DoubleSide,
    });
    const skirt = new THREE.Mesh(skirtGeo, skirtMat);
    skirt.position.y = -0.056;
    this.shuttleGroup.add(skirt);

    this.group.add(this.shuttleGroup);
    this.geometries.push(corkGeo, bandGeo, skirtGeo);
    this.materials.push(corkMat, bandMat, skirtMat);
  }

  private initPools(): void {
    const pGeo = new THREE.BoxGeometry(0.022, 0.01, 0.045);
    const pMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc, transparent: true, opacity: 0.85 });
    this.geometries.push(pGeo);
    this.materials.push(pMat);

    for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
      const mesh = new THREE.Mesh(pGeo, pMat);
      mesh.visible = false;
      this.group.add(mesh);
      this.particles.push({ active: false, mesh, vx: 0, vy: 0, vz: 0, age: 0, life: 0.4 });
    }

    const swGeo = new THREE.RingGeometry(0.12, 0.19, 24);
    this.geometries.push(swGeo);
    for (let i = 0; i < SHOCKWAVE_POOL_SIZE; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      this.materials.push(mat);
      const mesh = new THREE.Mesh(swGeo, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.shockwaves.push({ active: false, mesh, mat, age: 0, life: 0.28, maxScale: 3.5 });
    }
  }

  public clearTrail(): void {
    this.trailPoints.length = 0;
    this.trailGeo.setDrawRange(0, 0);
  }

  public setTrailStyle(isSmash: boolean): void {
    this.trailMat.color.setHex(isSmash ? 0xfacc15 : 0xdbeafe);
    this.trailMat.opacity = isSmash ? 0.78 : 0.48;
  }

  public spawnHitBurst(x: number, y: number, z: number, isSmash: boolean): void {
    const count = isSmash ? 10 : 5;
    let spawned = 0;
    for (const p of this.particles) {
      if (p.active) continue;
      p.active = true;
      p.age = 0;
      p.life = isSmash ? 0.45 : 0.3;
      p.mesh.position.set(x, y, z);
      const ang = Math.random() * Math.PI * 2;
      const spd = (isSmash ? 2.4 : 1.3) + Math.random() * 1.8;
      p.vx = Math.cos(ang) * spd;
      p.vy = (Math.random() - 0.2) * spd;
      p.vz = Math.sin(ang) * spd;
      p.mesh.visible = true;
      spawned++;
      if (spawned >= count) break;
    }

    for (const sw of this.shockwaves) {
      if (sw.active) continue;
      sw.active = true;
      sw.age = 0;
      sw.life = isSmash ? 0.3 : 0.2;
      sw.maxScale = isSmash ? 4.2 : 2.2;
      sw.mat.color.setHex(isSmash ? 0xfacc15 : 0x7dd3fc);
      sw.mesh.position.set(x, y, z);
      sw.mesh.rotation.set(0, 0, 0);
      sw.mesh.scale.setScalar(0.5);
      sw.mesh.visible = true;
      break;
    }
  }

  public updateShuttle(state: ShuttleState): void {
    this.shuttleGroup.position.set(state.x, state.y, state.z);
    this.tempDir.set(state.dirX, state.dirY, state.dirZ);
    if (this.tempDir.lengthSq() > 0.001) {
      this.tempDir.normalize();
      this.quatTemp.setFromUnitVectors(this.upVec, this.tempDir);
      this.shuttleGroup.quaternion.copy(this.quatTemp);
    }

    this.shuttleShadow.position.set(state.x, 0.012, state.z);
    const heightScale = Math.max(0.42, 1.12 - state.y * 0.14);
    this.shuttleShadow.scale.set(heightScale, heightScale, 1);

    if (state.active) {
      this.trailPoints.push(new THREE.Vector3(state.x, state.y, state.z));
      if (this.trailPoints.length > MAX_TRAIL_POINTS) {
        this.trailPoints.shift();
      }
      this.rebuildTrailGeometry();
    }
  }

  private rebuildTrailGeometry(): void {
    const count = this.trailPoints.length;
    if (count < 2) {
      this.trailGeo.setDrawRange(0, 0);
      return;
    }

    const posAttr = this.trailGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < count; i++) {
      const p = this.trailPoints[i];
      const next = this.trailPoints[Math.min(count - 1, i + 1)];
      const prev = this.trailPoints[Math.max(0, i - 1)];
      this.tempDir.copy(next).sub(prev);
      if (this.tempDir.lengthSq() < 1e-6) {
        this.sideVec.set(1, 0, 0);
      } else {
        this.sideVec.crossVectors(this.tempDir, this.upVec);
        if (this.sideVec.lengthSq() < 1e-6) {
          this.sideVec.set(1, 0, 0);
        } else {
          this.sideVec.normalize();
        }
      }

      const t = i / (count - 1);
      const halfWidth = 0.042 * t;
      posAttr.setXYZ(i * 2, p.x - this.sideVec.x * halfWidth, p.y, p.z - this.sideVec.z * halfWidth);
      posAttr.setXYZ(i * 2 + 1, p.x + this.sideVec.x * halfWidth, p.y, p.z + this.sideVec.z * halfWidth);
    }
    posAttr.needsUpdate = true;
    this.trailGeo.setDrawRange(0, (count - 1) * 6);
  }

  public updateAimVisual(cfg: AimVisualConfig): void {
    this.aimGroup.visible = cfg.visible;
    this.arcLine.visible = cfg.visible && cfg.path.length >= 2;
    this.netBlockMarker.visible = cfg.visible && cfg.netBlocked;

    if (!cfg.visible) {
      return;
    }

    this.aimGroup.position.set(cfg.targetX, 0.018, cfg.targetZ);
    const radius = Math.max(0.18, cfg.dispersionRadius);
    this.aimDispersionRing.scale.set(radius, radius, 1);

    const ringColor = cfg.netBlocked ? 0xef4444 : cfg.isSmash ? 0xfacc15 : 0x38bdf8;
    this.aimOuterMat.color.setHex(ringColor);
    this.aimDispersionMat.color.setHex(cfg.netBlocked ? 0xf87171 : ringColor);
    this.arcMat.color.setHex(ringColor);

    if (cfg.netBlocked) {
      this.netBlockMarker.position.set(cfg.netHitX, cfg.netHitY, 0.03);
    }

    if (cfg.path.length >= 2) {
      const posAttr = this.arcGeo.attributes.position as THREE.BufferAttribute;
      const drawCount = Math.min(MAX_ARC_POINTS, cfg.path.length);
      for (let i = 0; i < drawCount; i++) {
        const idx = Math.min(
          cfg.path.length - 1,
          Math.floor((i / Math.max(1, drawCount - 1)) * (cfg.path.length - 1))
        );
        const pt = cfg.path[idx];
        posAttr.setXYZ(i, pt.x, pt.y, pt.z);
      }
      posAttr.needsUpdate = true;
      this.arcGeo.setDrawRange(0, drawCount);
    }
  }

  public updateHomeLandingMarker(
    visible: boolean,
    x: number,
    z: number,
    remainingRatio: number
  ): void {
    this.homeGroup.visible = visible;
    if (!visible) {
      return;
    }

    this.homeGroup.position.set(x, 0.016, z);
    const clamped = Math.max(0, Math.min(1, remainingRatio));
    const scale = 1.0 + clamped * 2.15;
    this.homeTimingRing.scale.set(scale, scale, 1);

    if (clamped < 0.2) {
      this.homeTimingMat.color.setHex(0x4ade80);
    } else {
      this.homeTimingMat.color.setHex(0xffffff);
    }
  }

  public update(dt: number): void {
    for (const p of this.particles) {
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      p.vy -= 5.5 * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y = Math.max(0.02, p.mesh.position.y + p.vy * dt);
      p.mesh.position.z += p.vz * dt;
      p.mesh.rotation.x += dt * 7;
      p.mesh.rotation.y += dt * 9;
    }

    for (const sw of this.shockwaves) {
      if (!sw.active) continue;
      sw.age += dt;
      if (sw.age >= sw.life) {
        sw.active = false;
        sw.mesh.visible = false;
        continue;
      }
      const t = sw.age / sw.life;
      const sc = 0.4 + t * sw.maxScale;
      sw.mesh.scale.setScalar(sc);
      sw.mat.opacity = (1 - t) * 0.85;
    }
  }

  public dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
  }
}
