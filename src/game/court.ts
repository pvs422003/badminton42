import * as THREE from 'three';
import { COURT } from './constants';
import { getNetHeight } from './physics';

interface NetWave {
  hitX: number;
  hitY: number;
  intensity: number;
  age: number;
}

export class CourtArena {
  public readonly group = new THREE.Group();
  private netGeometry!: THREE.PlaneGeometry;
  private netBasePositions!: Float32Array;
  private netTapeMesh!: THREE.Mesh;
  private netTapeBaseY!: Float32Array;
  private waves: NetWave[] = [];
  private disposableTextures: THREE.Texture[] = [];
  private disposableGeometries: THREE.BufferGeometry[] = [];
  private disposableMaterials: THREE.Material[] = [];

  constructor(renderer: THREE.WebGLRenderer) {
    const maxAnisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 8);
    this.buildLights();
    this.buildFloors(maxAnisotropy);
    this.buildNet(maxAnisotropy);
    this.buildArenaBackdrop();
  }

  private buildLights(): void {
    const hemi = new THREE.HemisphereLight(0xeef6ff, 0x1e2c3a, 0.82);
    hemi.position.set(0, 12, 0);
    this.group.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.38);
    keyLight.position.set(4.5, 13.5, 6.2);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 26;
    keyLight.shadow.camera.left = -5.5;
    keyLight.shadow.camera.right = 5.5;
    keyLight.shadow.camera.top = 9.0;
    keyLight.shadow.camera.bottom = -9.0;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    this.group.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xcfe4ff, 0.55);
    rimLight.position.set(-5.2, 9.5, -7.8);
    this.group.add(rimLight);

    const overheadPool = new THREE.PointLight(0xfffcf5, 0.72, 22, 1.6);
    overheadPool.position.set(0, 8.8, 0);
    this.group.add(overheadPool);
  }

  private createCourtTextures(maxAnisotropy: number): {
    colorTex: THREE.CanvasTexture;
    roughTex: THREE.CanvasTexture;
  } {
    const canvasW = 1024;
    const canvasH = 2048;
    const colorCanvas = document.createElement('canvas');
    colorCanvas.width = canvasW;
    colorCanvas.height = canvasH;
    const ctx = colorCanvas.getContext('2d')!;

    ctx.fillStyle = '#1d7a53';
    ctx.fillRect(0, 0, canvasW, canvasH);

    const grainGrad = ctx.createRadialGradient(
      canvasW * 0.5,
      canvasH * 0.5,
      canvasW * 0.08,
      canvasW * 0.5,
      canvasH * 0.5,
      canvasH * 0.62
    );
    grainGrad.addColorStop(0, 'rgba(255,255,255,0.065)');
    grainGrad.addColorStop(1, 'rgba(0,0,0,0.12)');
    ctx.fillStyle = grainGrad;
    ctx.fillRect(0, 0, canvasW, canvasH);

    for (let i = 0; i < 6500; i++) {
      const gx = (i * 197) % canvasW;
      const gy = (i * 431) % canvasH;
      const alpha = (i % 2 === 0 ? 0.025 : 0.018);
      ctx.fillStyle = i % 3 === 0 ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha})`;
      ctx.fillRect(gx, gy, 2, 2);
    }

    const totalW = COURT.DOUBLES_WIDTH + 0.8;
    const totalL = COURT.LENGTH + 0.8;
    const toPxX = (x: number): number => ((x + totalW * 0.5) / totalW) * canvasW;
    const toPxZ = (z: number): number => ((z + totalL * 0.5) / totalL) * canvasH;
    const linePxX = (COURT.LINE_WIDTH / totalW) * canvasW;
    const linePxZ = (COURT.LINE_WIDTH / totalL) * canvasH;

    ctx.fillStyle = '#f5f7f6';

    const drawVLine = (x: number, z1: number, z2: number): void => {
      const px = toPxX(x) - linePxX * 0.5;
      const py1 = toPxZ(z1);
      const py2 = toPxZ(z2);
      ctx.fillRect(px, Math.min(py1, py2), linePxX, Math.abs(py2 - py1));
    };

    const drawHLine = (z: number, x1: number, x2: number): void => {
      const py = toPxZ(z) - linePxZ * 0.5;
      const px1 = toPxX(x1);
      const px2 = toPxX(x2);
      ctx.fillRect(Math.min(px1, px2), py, Math.abs(px2 - px1), linePxZ);
    };

    drawVLine(-COURT.DOUBLES_HALF_WIDTH, -COURT.HALF_LENGTH, COURT.HALF_LENGTH);
    drawVLine(COURT.DOUBLES_HALF_WIDTH, -COURT.HALF_LENGTH, COURT.HALF_LENGTH);
    drawVLine(-COURT.SINGLES_HALF_WIDTH, -COURT.HALF_LENGTH, COURT.HALF_LENGTH);
    drawVLine(COURT.SINGLES_HALF_WIDTH, -COURT.HALF_LENGTH, COURT.HALF_LENGTH);

    drawHLine(-COURT.HALF_LENGTH, -COURT.DOUBLES_HALF_WIDTH, COURT.DOUBLES_HALF_WIDTH);
    drawHLine(COURT.HALF_LENGTH, -COURT.DOUBLES_HALF_WIDTH, COURT.DOUBLES_HALF_WIDTH);
    drawHLine(-COURT.DOUBLES_LONG_SERVICE_LINE, -COURT.DOUBLES_HALF_WIDTH, COURT.DOUBLES_HALF_WIDTH);
    drawHLine(COURT.DOUBLES_LONG_SERVICE_LINE, -COURT.DOUBLES_HALF_WIDTH, COURT.DOUBLES_HALF_WIDTH);
    drawHLine(-COURT.SHORT_SERVICE_LINE, -COURT.DOUBLES_HALF_WIDTH, COURT.DOUBLES_HALF_WIDTH);
    drawHLine(COURT.SHORT_SERVICE_LINE, -COURT.DOUBLES_HALF_WIDTH, COURT.DOUBLES_HALF_WIDTH);

    drawVLine(0, -COURT.HALF_LENGTH, -COURT.SHORT_SERVICE_LINE);
    drawVLine(0, COURT.SHORT_SERVICE_LINE, COURT.HALF_LENGTH);

    const roughCanvas = document.createElement('canvas');
    roughCanvas.width = 256;
    roughCanvas.height = 256;
    const rCtx = roughCanvas.getContext('2d')!;
    rCtx.fillStyle = '#c8c8c8';
    rCtx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 3200; i++) {
      const x = (i * 53) % 256;
      const y = (i * 97) % 256;
      const v = 182 + (i % 34);
      rCtx.fillStyle = `rgb(${v},${v},${v})`;
      rCtx.fillRect(x, y, 2, 2);
    }

    const colorTex = new THREE.CanvasTexture(colorCanvas);
    colorTex.colorSpace = THREE.SRGBColorSpace;
    colorTex.anisotropy = maxAnisotropy;
    colorTex.generateMipmaps = true;
    colorTex.minFilter = THREE.LinearMipmapLinearFilter;

    const roughTex = new THREE.CanvasTexture(roughCanvas);
    roughTex.wrapS = THREE.RepeatWrapping;
    roughTex.wrapT = THREE.RepeatWrapping;
    roughTex.repeat.set(8, 16);

    this.disposableTextures.push(colorTex, roughTex);
    return { colorTex, roughTex };
  }

  private buildFloors(maxAnisotropy: number): void {
    const outerGeo = new THREE.PlaneGeometry(24, 30);
    const outerMat = new THREE.MeshStandardMaterial({
      color: 0x162538,
      roughness: 0.42,
      metalness: 0.08,
    });
    const outerFloor = new THREE.Mesh(outerGeo, outerMat);
    outerFloor.rotation.x = -Math.PI * 0.5;
    outerFloor.position.y = -0.005;
    outerFloor.receiveShadow = true;
    this.group.add(outerFloor);

    const { colorTex, roughTex } = this.createCourtTextures(maxAnisotropy);
    const matGeo = new THREE.PlaneGeometry(COURT.DOUBLES_WIDTH + 0.8, COURT.LENGTH + 0.8);
    const matMaterial = new THREE.MeshStandardMaterial({
      map: colorTex,
      roughnessMap: roughTex,
      roughness: 0.82,
      metalness: 0.02,
    });
    const courtMat = new THREE.Mesh(matGeo, matMaterial);
    courtMat.rotation.x = -Math.PI * 0.5;
    courtMat.position.y = 0;
    courtMat.receiveShadow = true;
    this.group.add(courtMat);

    this.disposableGeometries.push(outerGeo, matGeo);
    this.disposableMaterials.push(outerMat, matMaterial);
  }

  private createNetMeshTexture(maxAnisotropy: number): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, 256, 128);

    ctx.strokeStyle = 'rgba(225, 232, 240, 0.72)';
    ctx.lineWidth = 2;
    const step = 16;
    for (let x = 0; x <= 256; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 128);
      ctx.stroke();
    }
    for (let y = 0; y <= 128; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(256, y);
      ctx.stroke();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(18, 3);
    tex.anisotropy = maxAnisotropy;
    this.disposableTextures.push(tex);
    return tex;
  }

  private buildNet(maxAnisotropy: number): void {
    const postGeo = new THREE.CylinderGeometry(COURT.POST_RADIUS, COURT.POST_RADIUS * 1.15, COURT.NET_POST_HEIGHT, 14);
    const postMat = new THREE.MeshStandardMaterial({
      color: 0x26323e,
      roughness: 0.35,
      metalness: 0.65,
    });

    const leftPost = new THREE.Mesh(postGeo, postMat);
    leftPost.position.set(-COURT.DOUBLES_HALF_WIDTH, COURT.NET_POST_HEIGHT * 0.5, 0);
    leftPost.castShadow = true;
    this.group.add(leftPost);

    const rightPost = new THREE.Mesh(postGeo, postMat);
    rightPost.position.set(COURT.DOUBLES_HALF_WIDTH, COURT.NET_POST_HEIGHT * 0.5, 0);
    rightPost.castShadow = true;
    this.group.add(rightPost);

    const segX = 44;
    const segY = 12;
    this.netGeometry = new THREE.PlaneGeometry(COURT.DOUBLES_WIDTH, COURT.NET_MESH_HEIGHT, segX, segY);
    const pos = this.netGeometry.attributes.position as THREE.BufferAttribute;

    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const localY = pos.getY(i);
      const topY = getNetHeight(vx);
      const worldY = topY - (COURT.NET_MESH_HEIGHT * 0.5 - localY);
      pos.setY(i, worldY);
    }
    pos.needsUpdate = true;
    this.netBasePositions = new Float32Array(pos.array as Float32Array);

    const netTex = this.createNetMeshTexture(maxAnisotropy);
    const netMat = new THREE.MeshStandardMaterial({
      color: 0xdce4ee,
      map: netTex,
      transparent: true,
      opacity: 0.62,
      roughness: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const netMesh = new THREE.Mesh(this.netGeometry, netMat);
    this.group.add(netMesh);

    const tapeGeo = new THREE.PlaneGeometry(COURT.DOUBLES_WIDTH, COURT.NET_TAPE_HEIGHT, segX, 1);
    const tapePos = tapeGeo.attributes.position as THREE.BufferAttribute;
    this.netTapeBaseY = new Float32Array(tapePos.count);
    for (let i = 0; i < tapePos.count; i++) {
      const vx = tapePos.getX(i);
      const ly = tapePos.getY(i);
      const wy = getNetHeight(vx) - COURT.NET_TAPE_HEIGHT * 0.5 + ly;
      tapePos.setY(i, wy);
      this.netTapeBaseY[i] = wy;
    }
    tapePos.needsUpdate = true;

    const tapeMat = new THREE.MeshStandardMaterial({
      color: 0xf7f9fb,
      roughness: 0.55,
      metalness: 0.05,
      side: THREE.DoubleSide,
    });
    this.netTapeMesh = new THREE.Mesh(tapeGeo, tapeMat);
    this.netTapeMesh.position.z = 0.002;
    this.group.add(this.netTapeMesh);

    this.disposableGeometries.push(postGeo, this.netGeometry, tapeGeo);
    this.disposableMaterials.push(postMat, netMat, tapeMat);
  }

  private buildArenaBackdrop(): void {
    const wallMat = new THREE.MeshStandardMaterial({
      color: 0x0e1623,
      roughness: 0.9,
      metalness: 0.05,
    });

    const backWallGeo = new THREE.BoxGeometry(26, 11, 0.5);
    const backWall = new THREE.Mesh(backWallGeo, wallMat);
    backWall.position.set(0, 5.5, -13.2);
    this.group.add(backWall);

    const standMat = new THREE.MeshStandardMaterial({
      color: 0x1a2739,
      roughness: 0.78,
      metalness: 0.1,
    });
    const seatRowMat = new THREE.MeshStandardMaterial({
      color: 0x243b57,
      roughness: 0.65,
      metalness: 0.08,
    });

    const tierGeo = new THREE.BoxGeometry(20, 0.65, 1.1);
    const seatGeo = new THREE.BoxGeometry(19.4, 0.24, 0.35);

    for (let r = 0; r < 5; r++) {
      const y = 0.32 + r * 0.72;
      const z = -9.6 - r * 0.95;
      const tier = new THREE.Mesh(tierGeo, standMat);
      tier.position.set(0, y, z);
      this.group.add(tier);

      const seat = new THREE.Mesh(seatGeo, seatRowMat);
      seat.position.set(0, y + 0.42, z - 0.12);
      this.group.add(seat);
    }

    const boardGeo = new THREE.BoxGeometry(13.5, 0.82, 0.14);
    const boardMat = new THREE.MeshStandardMaterial({
      color: 0x113657,
      roughness: 0.45,
      metalness: 0.2,
    });
    const backBoard = new THREE.Mesh(boardGeo, boardMat);
    backBoard.position.set(0, 0.41, -8.35);
    this.group.add(backBoard);

    const lightPanelGeo = new THREE.BoxGeometry(2.8, 0.12, 0.65);
    const lightPanelMat = new THREE.MeshBasicMaterial({ color: 0xf4f9ff });
    const lightPositions = [
      [-3.4, 8.6, -4.0],
      [3.4, 8.6, -4.0],
      [-3.4, 8.6, 4.0],
      [3.4, 8.6, 4.0],
    ];
    for (const [lx, ly, lz] of lightPositions) {
      const fixture = new THREE.Mesh(lightPanelGeo, lightPanelMat);
      fixture.position.set(lx, ly, lz);
      this.group.add(fixture);
    }

    this.disposableGeometries.push(backWallGeo, tierGeo, seatGeo, boardGeo, lightPanelGeo);
    this.disposableMaterials.push(wallMat, standMat, seatRowMat, boardMat, lightPanelMat);
  }

  public triggerNetWave(hitX: number, hitY: number, intensity = 1.0): void {
    this.waves.push({
      hitX: Math.max(-COURT.DOUBLES_HALF_WIDTH, Math.min(COURT.DOUBLES_HALF_WIDTH, hitX)),
      hitY,
      intensity: Math.max(0.2, Math.min(1.6, intensity)),
      age: 0,
    });
    if (this.waves.length > 4) {
      this.waves.shift();
    }
  }

  public update(dt: number): void {
    if (this.waves.length === 0) {
      return;
    }

    for (let i = this.waves.length - 1; i >= 0; i--) {
      this.waves[i].age += dt;
      if (this.waves[i].age > 1.35) {
        this.waves.splice(i, 1);
      }
    }

    const pos = this.netGeometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const bx = this.netBasePositions[i * 3];
      const by = this.netBasePositions[i * 3 + 1];
      const edgeFade = 1 - Math.pow(Math.abs(bx) / COURT.DOUBLES_HALF_WIDTH, 4);

      let dispZ = 0;
      for (const w of this.waves) {
        const dist = Math.hypot(bx - w.hitX, by - w.hitY);
        const envelope = Math.exp(-w.age * 4.2) * Math.exp(-dist * 1.15);
        dispZ += Math.sin(w.age * 28 - dist * 7.5) * 0.14 * w.intensity * envelope;
      }

      pos.setZ(i, dispZ * edgeFade);
    }
    pos.needsUpdate = true;

    const tapePos = this.netTapeMesh.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < tapePos.count; i++) {
      const bx = tapePos.getX(i);
      const by = this.netTapeBaseY[i];
      const edgeFade = 1 - Math.pow(Math.abs(bx) / COURT.DOUBLES_HALF_WIDTH, 4);
      let dispZ = 0;
      for (const w of this.waves) {
        const dist = Math.hypot(bx - w.hitX, by - w.hitY);
        const envelope = Math.exp(-w.age * 4.2) * Math.exp(-dist * 1.15);
        dispZ += Math.sin(w.age * 28 - dist * 7.5) * 0.12 * w.intensity * envelope;
      }
      tapePos.setZ(i, dispZ * edgeFade);
    }
    tapePos.needsUpdate = true;
  }

  public dispose(): void {
    for (const t of this.disposableTextures) t.dispose();
    for (const g of this.disposableGeometries) g.dispose();
    for (const m of this.disposableMaterials) m.dispose();
  }
}
