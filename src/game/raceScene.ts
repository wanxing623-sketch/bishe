import * as THREE from 'three';
import { clamp } from '@shared/protocol';
import type { TrackDefinition } from './track';
import type { VehicleState } from './vehiclePhysics';

export type CameraMode = 'cockpit' | 'hood' | 'chase';

function createAsphaltTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  // Rich weathered slate asphalt base
  ctx.fillStyle = '#343942';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle darker rubber racing grooves along both wheel paths
  const gradL = ctx.createLinearGradient(120, 0, 220, 0);
  gradL.addColorStop(0, 'rgba(18,20,25,0)');
  gradL.addColorStop(0.5, 'rgba(18,20,25,0.22)');
  gradL.addColorStop(1, 'rgba(18,20,25,0)');
  ctx.fillStyle = gradL;
  ctx.fillRect(120, 0, 100, 512);

  const gradR = ctx.createLinearGradient(292, 0, 392, 0);
  gradR.addColorStop(0, 'rgba(18,20,25,0)');
  gradR.addColorStop(0.5, 'rgba(18,20,25,0.22)');
  gradR.addColorStop(1, 'rgba(18,20,25,0)');
  ctx.fillStyle = gradR;
  ctx.fillRect(292, 0, 100, 512);

  // Fine mineral aggregate speckle (crucial for high-speed optic flow!)
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 16000; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const bright = rand() > 0.5 ? 255 : 0;
    const alpha = 0.025 + rand() * 0.05;
    ctx.fillStyle = `rgba(${bright},${bright},${bright},${alpha.toFixed(3)})`;
    ctx.fillRect(x, y, rand() * 2.2 + 0.8, rand() * 2.2 + 0.8);
  }

  // Crisp solid ivory outer boundary lines
  ctx.fillStyle = '#eef2f6';
  ctx.fillRect(16, 0, 12, 512);
  ctx.fillRect(484, 0, 12, 512);

  // Subtle dashed center guidance stripe
  ctx.fillStyle = 'rgba(241, 245, 249, 0.7)';
  ctx.fillRect(252, 40, 8, 170);
  ctx.fillRect(252, 296, 8, 170);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCurbTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#dc2626';
  ctx.fillRect(0, 0, 64, 128);
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 128, 64, 128);
  // Subtle bevel grooves
  ctx.fillStyle = 'rgba(0,0,0,0.12)';
  ctx.fillRect(0, 0, 6, 256);
  ctx.fillRect(58, 0, 6, 256);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createGrassTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#4f7a44';
  ctx.fillRect(0, 0, 256, 256);

  // Mowed bands for speed cues in peripheral vision
  ctx.fillStyle = 'rgba(255,255,255,0.045)';
  for (let y = 0; y < 256; y += 32) {
    ctx.fillRect(0, y, 256, 16);
  }
  let seed = 4201;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 4200; i++) {
    ctx.fillStyle =
      rand() > 0.48
        ? `rgba(140, 185, 95, ${(0.05 + rand() * 0.08).toFixed(3)})`
        : `rgba(38, 66, 32, ${(0.05 + rand() * 0.08).toFixed(3)})`;
    ctx.fillRect(rand() * 256, rand() * 256, 3, 3);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCheckerTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const size = 16;
  for (let y = 0; y < 64; y += size) {
    for (let x = 0; x < 256; x += size) {
      const dark = ((x / size) + (y / size)) % 2 === 0;
      ctx.fillStyle = dark ? '#0f172a' : '#f8fafc';
      ctx.fillRect(x, y, size, size);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBannerTexture(title: string, subtitle: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 192;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 1024, 192);

  // Racing orange side accents
  ctx.fillStyle = '#f97316';
  ctx.fillRect(0, 0, 48, 192);
  ctx.fillRect(976, 0, 48, 192);
  ctx.fillRect(0, 174, 1024, 18);

  // Slanted stripes
  ctx.fillStyle = 'rgba(249,115,22,0.22)';
  ctx.beginPath();
  ctx.moveTo(74, 0);
  ctx.lineTo(130, 0);
  ctx.lineTo(96, 192);
  ctx.lineTo(40, 192);
  ctx.fill();

  ctx.fillStyle = '#f8fafc';
  ctx.font = '900 72px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, 512, 82);

  ctx.fillStyle = '#fdba74';
  ctx.font = '700 28px system-ui, -apple-system, sans-serif';
  ctx.fillText(subtitle, 512, 140);

  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createChevronSignTexture(turnDir: -1 | 1): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 256, 128);

  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 22;
  ctx.lineCap = 'square';
  ctx.lineJoin = 'miter';

  const drawArrow = (cx: number) => {
    ctx.beginPath();
    if (turnDir > 0) {
      ctx.moveTo(cx - 26, 22);
      ctx.lineTo(cx + 22, 64);
      ctx.lineTo(cx - 26, 106);
    } else {
      ctx.moveTo(cx + 26, 22);
      ctx.lineTo(cx - 22, 64);
      ctx.lineTo(cx + 26, 106);
    }
    ctx.stroke();
  };
  drawArrow(86);
  drawArrow(170);

  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, 250, 122);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createDistanceBoardTexture(label: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 160;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 160, 128);
  ctx.fillStyle = '#dc2626';
  ctx.fillRect(0, 0, 160, 20);
  ctx.fillRect(0, 108, 160, 20);
  ctx.fillStyle = '#0f172a';
  ctx.font = '900 62px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 80, 66);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildRibbonGeometry(
  track: TrackDefinition,
  innerOffset: number,
  outerOffset: number,
  yInnerOffset: number,
  yOuterOffset: number,
  uvRepeatMeters: number
): THREE.BufferGeometry {
  const { samples, totalLength } = track;
  const n = samples.length;
  const positions = new Float32Array((n + 1) * 2 * 3);
  const normals = new Float32Array((n + 1) * 2 * 3);
  const uvs = new Float32Array((n + 1) * 2 * 2);
  const indices: number[] = [];

  for (let i = 0; i <= n; i++) {
    const s = samples[i % n];
    const dist = i === n ? totalLength : s.s;
    const v = dist / uvRepeatMeters;

    const p0 = i * 2;
    const p1 = p0 + 1;

    positions[p0 * 3] = s.x + s.rx * innerOffset;
    positions[p0 * 3 + 1] = s.y + yInnerOffset;
    positions[p0 * 3 + 2] = s.z + s.rz * innerOffset;

    positions[p1 * 3] = s.x + s.rx * outerOffset;
    positions[p1 * 3 + 1] = s.y + yOuterOffset;
    positions[p1 * 3 + 2] = s.z + s.rz * outerOffset;

    normals[p0 * 3] = 0;
    normals[p0 * 3 + 1] = 1;
    normals[p0 * 3 + 2] = 0;

    normals[p1 * 3] = 0;
    normals[p1 * 3 + 1] = 1;
    normals[p1 * 3 + 2] = 0;

    uvs[p0 * 2] = 0;
    uvs[p0 * 2 + 1] = v;
    uvs[p1 * 2] = 1;
    uvs[p1 * 2 + 1] = v;

    if (i < n) {
      const a = p0;
      const b = p1;
      const c = p0 + 2;
      const d = p1 + 2;
      // Upward (+Y) CCW winding: (b-a) x (c-a) = (+right) x (+forward) = +Y in Three.js Y-up
      if (outerOffset > innerOffset) {
        indices.push(a, b, c, b, d, c);
      } else {
        indices.push(a, c, b, b, c, d);
      }
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

function buildBarrierGeometry(
  track: TrackDefinition,
  lateralOffset: number,
  yBottom: number,
  yTop: number
): THREE.BufferGeometry {
  const { samples } = track;
  const n = samples.length;
  const positions = new Float32Array((n + 1) * 2 * 3);
  const indices: number[] = [];

  for (let i = 0; i <= n; i++) {
    const s = samples[i % n];
    const p0 = i * 2;
    const p1 = p0 + 1;
    const bx = s.x + s.rx * lateralOffset;
    const bz = s.z + s.rz * lateralOffset;

    positions[p0 * 3] = bx;
    positions[p0 * 3 + 1] = s.y + yBottom;
    positions[p0 * 3 + 2] = bz;

    positions[p1 * 3] = bx;
    positions[p1 * 3 + 1] = s.y + yTop;
    positions[p1 * 3 + 2] = bz;

    if (i < n) {
      const a = p0;
      const b = p1;
      const c = p0 + 2;
      const d = p1 + 2;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

function createSkyDome(): THREE.Mesh {
  const geom = new THREE.SphereGeometry(1400, 32, 20);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color('#1d5ea8') },
      midColor: { value: new THREE.Color('#6fb2e2') },
      horizonColor: { value: new THREE.Color('#fde2bf') },
      sunDir: { value: new THREE.Vector3(0.55, 0.28, -0.78).normalize() },
      sunColor: { value: new THREE.Color('#fff4d6') },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 midColor;
      uniform vec3 horizonColor;
      uniform vec3 sunDir;
      uniform vec3 sunColor;
      varying vec3 vWorldPos;
      void main() {
        vec3 dir = normalize(vWorldPos);
        float h = clamp(dir.y, 0.0, 1.0);
        vec3 col = mix(horizonColor, midColor, smoothstep(0.0, 0.24, h));
        col = mix(col, topColor, smoothstep(0.22, 0.78, h));
        float sunDot = max(dot(dir, sunDir), 0.0);
        col += sunColor * pow(sunDot, 16.0) * 0.28;
        col += vec3(1.0, 0.98, 0.9) * smoothstep(0.9965, 0.9992, sunDot) * 1.1;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  return new THREE.Mesh(geom, mat);
}

export class RaceScene {
  private readonly container: HTMLElement;
  private readonly track: TrackDefinition;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;

  private readonly carRoot = new THREE.Group();
  private readonly chassisTilt = new THREE.Group();
  private readonly cockpitGroup = new THREE.Group();
  private readonly exteriorGroup = new THREE.Group();
  private readonly wheelPivot = new THREE.Group();
  private readonly frontWheelPivots: THREE.Group[] = [];
  private readonly brakeLightMats: THREE.MeshStandardMaterial[] = [];

  private readonly gantryLightMats: THREE.MeshStandardMaterial[] = [];
  private readonly dashCanvas: HTMLCanvasElement;
  private readonly dashCtx: CanvasRenderingContext2D;
  private readonly dashTexture: THREE.CanvasTexture;
  private lastDashDrawMs = 0;

  private readonly sunLight: THREE.DirectionalLight;
  private readonly skyDome: THREE.Mesh;
  private readonly oceanMesh: THREE.Mesh;

  private cameraMode: CameraMode = 'cockpit';
  private chasePos = new THREE.Vector3();
  private chaseLook = new THREE.Vector3();
  private chaseInitialized = false;
  private disposed = false;
  private resizeObserver: ResizeObserver;

  constructor(container: HTMLElement, track: TrackDefinition) {
    this.container = container;
    this.track = track;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2('#d9e4ec', 0.00115);

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(64, w / h, 0.08, 1800);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    container.appendChild(this.renderer.domElement);

    // Golden-hour coastal lighting
    const hemi = new THREE.HemisphereLight('#c4e1ff', '#5d6b52', 0.92);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight('#fff0d2', 2.05);
    sun.position.set(160, 95, -220);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.near = 10;
    sun.shadow.camera.far = 360;
    const d = 95;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.bias = -0.0005;
    this.scene.add(sun);
    this.scene.add(sun.target);
    this.sunLight = sun;

    // Sky dome + distant coastal water
    this.skyDome = createSkyDome();
    this.scene.add(this.skyDome);

    const oceanGeom = new THREE.PlaneGeometry(3600, 3600);
    const oceanMat = new THREE.MeshStandardMaterial({
      color: '#1b6d8c',
      roughness: 0.24,
      metalness: 0.35,
    });
    this.oceanMesh = new THREE.Mesh(oceanGeom, oceanMat);
    this.oceanMesh.rotation.x = -Math.PI / 2;
    this.oceanMesh.position.y = -2.2;
    this.scene.add(this.oceanMesh);

    // In-dash live canvas screen texture
    this.dashCanvas = document.createElement('canvas');
    this.dashCanvas.width = 512;
    this.dashCanvas.height = 192;
    this.dashCtx = this.dashCanvas.getContext('2d')!;
    this.dashTexture = new THREE.CanvasTexture(this.dashCanvas);
    this.dashTexture.colorSpace = THREE.SRGBColorSpace;

    // Build environment, circuit, scenery, and car
    this.buildTrackMeshes();
    this.buildScenery();
    this.buildVehicle();

    this.scene.add(this.carRoot);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.setCameraMode('cockpit');
  }

  public getCameraMode(): CameraMode {
    return this.cameraMode;
  }

  public setCameraMode(mode: CameraMode): void {
    this.cameraMode = mode;
    this.cockpitGroup.visible = mode === 'cockpit';
    this.exteriorGroup.visible = mode !== 'cockpit';
    this.chaseInitialized = false;
  }

  public cycleCameraMode(): CameraMode {
    const order: CameraMode[] = ['cockpit', 'hood', 'chase'];
    const next = order[(order.indexOf(this.cameraMode) + 1) % order.length];
    this.setCameraMode(next);
    return next;
  }

  public resize(): void {
    if (this.disposed) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  public render(state: VehicleState, brakeInput: number, nowMs: number): void {
    if (this.disposed) return;

    // Move car to world pose (forward = +Z inside carRoot when rotation.y = heading)
    this.carRoot.position.set(state.x, state.y + state.suspensionBump, state.z);
    this.carRoot.rotation.set(0, state.heading, 0);

    // Apply road pitch + dynamic weight-transfer pitch & roll on chassis
    const slopePitch = -Math.atan(state.projection.slope);
    this.chassisTilt.rotation.x = slopePitch - state.pitchRad;
    this.chassisTilt.rotation.z = -state.rollRad;

    // Sync 3D cockpit steering wheel rotation (±118° visual lock)
    // Looking toward +Z (driver looking ahead), CW steer right = rotate around +Z by positive angle!
    // Verify: top spoke is (0, +r, 0). Rotating around +Z by +theta moves (0, r) -> (-r*sin, r*cos).
    // Wait: looking from -Z toward +Z with +Y up, RIGHT is **-X**!
    // Verify: forward (0,0,+1) x up (0,1,0) = (-1, 0, 0)! YES!
    // So moving top spoke toward RIGHT (-X) requires positive rotation around +Z!
    this.wheelPivot.rotation.z = state.steerVisual * 2.05;

    // Front exterior wheels steering angle
    for (const p of this.frontWheelPivots) {
      p.rotation.y = -state.wheelAngleRad * 1.1;
    }

    // Brake lights intensity
    const brakeGlow = brakeInput > 0.08 ? 2.4 : 0.35;
    for (const mat of this.brakeLightMats) {
      mat.emissiveIntensity = brakeGlow;
    }

    // Update overhead start/finish gantry 5-light F1 sequence
    for (let i = 0; i < this.gantryLightMats.length; i++) {
      const mat = this.gantryLightMats[i];
      if (state.countdownLights === -1) {
        mat.color.set('#10b981');
        mat.emissive.set('#10b981');
        mat.emissiveIntensity = 2.6;
      } else if (i < state.countdownLights) {
        mat.color.set('#ef4444');
        mat.emissive.set('#ef4444');
        mat.emissiveIntensity = 2.8;
      } else {
        mat.color.set('#1e293b');
        mat.emissive.set('#0f172a');
        mat.emissiveIntensity = 0.05;
      }
    }

    // Update live 3D in-dash instrument cluster canvas (~20Hz)
    if (this.cameraMode === 'cockpit' && nowMs - this.lastDashDrawMs > 48) {
      this.lastDashDrawMs = nowMs;
      this.drawDashCanvas(state);
    }

    // Keep shadow frustum anchored on the car for crisp close-up shadows
    this.sunLight.position.set(state.x + 85, state.y + 62, state.z - 115);
    this.sunLight.target.position.set(state.x, state.y, state.z);
    this.skyDome.position.set(state.x, 0, state.z);

    // Camera placement + dynamic FOV speed kick + collision impact shake
    const speedFrac = clamp(state.speedKmh / 215, 0, 1);
    const shakeMag = state.cameraShake * 0.085;
    const shakeX = (Math.sin(nowMs * 0.075) + Math.cos(nowMs * 0.13)) * 0.5 * shakeMag;
    const shakeY = Math.cos(nowMs * 0.095) * shakeMag;

    if (this.cameraMode === 'cockpit') {
      const targetFov = 65 + speedFrac * 14;
      this.camera.fov += (targetFov - this.camera.fov) * 0.12;
      this.camera.updateProjectionMatrix();

      // Driver eye position inside cockpit looking forward (+Z), slight lean into corners
      const localEye = new THREE.Vector3(
        -state.steerVisual * 0.03 + shakeX,
        1.15 + shakeY * 0.65 - state.pitchRad * 0.3,
        -0.18
      );
      const localLook = new THREE.Vector3(
        -state.steerVisual * 0.85,
        1.03 - state.pitchRad * 1.35,
        18.0
      );

      this.carRoot.updateMatrixWorld(true);
      const worldEye = localEye.applyMatrix4(this.chassisTilt.matrixWorld);
      const worldLook = localLook.applyMatrix4(this.chassisTilt.matrixWorld);

      this.camera.position.copy(worldEye);
      this.camera.up.set(0, 1, 0);
      this.camera.lookAt(worldLook);
      this.camera.rotateZ(-state.rollRad * 0.42);
    } else if (this.cameraMode === 'hood') {
      const targetFov = 68 + speedFrac * 15;
      this.camera.fov += (targetFov - this.camera.fov) * 0.12;
      this.camera.updateProjectionMatrix();

      this.carRoot.updateMatrixWorld(true);
      const worldEye = new THREE.Vector3(shakeX, 1.18 + shakeY, 0.78).applyMatrix4(
        this.chassisTilt.matrixWorld
      );
      const worldLook = new THREE.Vector3(-state.steerVisual * 0.6, 0.95, 22).applyMatrix4(
        this.chassisTilt.matrixWorld
      );
      this.camera.position.copy(worldEye);
      this.camera.up.set(0, 1, 0);
      this.camera.lookAt(worldLook);
    } else {
      // Smooth third-person chase camera
      const targetFov = 60 + speedFrac * 14;
      this.camera.fov += (targetFov - this.camera.fov) * 0.12;
      this.camera.updateProjectionMatrix();

      const fx = Math.sin(state.heading);
      const fz = Math.cos(state.heading);
      const desiredPos = new THREE.Vector3(
        state.x - fx * (6.2 + speedFrac * 1.1) + shakeX * 2,
        state.y + 2.55 + shakeY * 1.5,
        state.z - fz * (6.2 + speedFrac * 1.1)
      );
      const desiredLook = new THREE.Vector3(
        state.x + fx * 10,
        state.y + 1.05,
        state.z + fz * 10
      );
      if (!this.chaseInitialized) {
        this.chasePos.copy(desiredPos);
        this.chaseLook.copy(desiredLook);
        this.chaseInitialized = true;
      } else {
        this.chasePos.lerp(desiredPos, 0.14);
        this.chaseLook.lerp(desiredLook, 0.22);
      }
      this.camera.position.copy(this.chasePos);
      this.camera.up.set(0, 1, 0);
      this.camera.lookAt(this.chaseLook);
    }

    this.renderer.render(this.scene, this.camera);
  }

  private drawDashCanvas(state: VehicleState): void {
    const ctx = this.dashCtx;
    ctx.fillStyle = '#090d14';
    ctx.fillRect(0, 0, 512, 192);

    // Subtle bezel border
    ctx.strokeStyle = state.surface === 'runoff' ? '#f59e0b' : '#1e293b';
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, 506, 186);

    // RPM LED shift bar across top
    const bars = 20;
    const rpmFrac = clamp((state.rpm - 900) / (state.maxRpm - 900), 0, 1);
    const activeBars = Math.round(rpmFrac * bars);
    for (let i = 0; i < bars; i++) {
      const bx = 26 + i * 23;
      if (i < activeBars) {
        ctx.fillStyle = i < 11 ? '#22c55e' : i < 16 ? '#f59e0b' : '#ef4444';
      } else {
        ctx.fillStyle = '#1e293b';
      }
      ctx.fillRect(bx, 18, 17, 24);
    }

    // Big crisp speed
    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 84px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(state.speedKmh).padStart(3, '0'), 190, 114);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 20px system-ui, sans-serif';
    ctx.fillText('KM/H', 190, 162);

    // Gear badge box
    ctx.fillStyle = state.gear === 'R' ? '#991b1b' : '#ea580c';
    ctx.fillRect(344, 62, 124, 102);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 76px system-ui, sans-serif';
    ctx.fillText(state.gear, 406, 114);

    // Subtle vertical divider
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(316, 62, 3, 102);

    this.dashTexture.needsUpdate = true;
  }

  private buildTrackMeshes(): void {
    const t = this.track;
    const hw = t.halfRoadWidth;
    const cw = t.curbWidth;
    const bw = t.barrierHalfWidth;

    // 1. Wide green island slab supporting the peninsula
    const islandGeom = new THREE.CylinderGeometry(420, 480, 4.5, 48);
    const grassTexLarge = createGrassTexture();
    grassTexLarge.repeat.set(60, 60);
    const islandMat = new THREE.MeshStandardMaterial({
      map: grassTexLarge,
      roughness: 0.94,
      metalness: 0.0,
    });
    const island = new THREE.Mesh(islandGeom, islandMat);
    island.position.set(135, -1.8, 0);
    island.receiveShadow = true;
    this.scene.add(island);

    // 2. Main asphalt road surface
    const asphaltTex = createAsphaltTexture();
    const roadGeom = buildRibbonGeometry(t, -hw, hw, 0.02, 0.02, 18);
    const roadMat = new THREE.MeshStandardMaterial({
      map: asphaltTex,
      roughness: 0.82,
      metalness: 0.04,
    });
    const roadMesh = new THREE.Mesh(roadGeom, roadMat);
    roadMesh.receiveShadow = true;
    this.scene.add(roadMesh);

    // 3. FIA red/white rumble curbs
    const curbTex = createCurbTexture();
    const curbMat = new THREE.MeshStandardMaterial({
      map: curbTex,
      roughness: 0.72,
    });
    const leftCurbGeom = buildRibbonGeometry(t, -(hw + cw), -hw + 0.06, 0.06, 0.025, 3.2);
    const rightCurbGeom = buildRibbonGeometry(t, hw - 0.06, hw + cw, 0.025, 0.06, 3.2);
    const leftCurb = new THREE.Mesh(leftCurbGeom, curbMat);
    const rightCurb = new THREE.Mesh(rightCurbGeom, curbMat);
    leftCurb.receiveShadow = true;
    rightCurb.receiveShadow = true;
    this.scene.add(leftCurb, rightCurb);

    // 4. Runoff shoulders (from curb out to barrier)
    const shoulderGrassTex = createGrassTexture();
    const shoulderMat = new THREE.MeshStandardMaterial({
      map: shoulderGrassTex,
      color: '#6b9459',
      roughness: 0.95,
    });
    const leftRunoff = new THREE.Mesh(
      buildRibbonGeometry(t, -bw - 1.5, -(hw + cw) + 0.08, 0.01, 0.03, 10),
      shoulderMat
    );
    const rightRunoff = new THREE.Mesh(
      buildRibbonGeometry(t, hw + cw - 0.08, bw + 1.5, 0.03, 0.01, 10),
      shoulderMat
    );
    leftRunoff.receiveShadow = true;
    rightRunoff.receiveShadow = true;
    this.scene.add(leftRunoff, rightRunoff);

    // 5. Outer sloped embankment skirts down to the island base so elevated corners feel grounded
    const skirtMat = new THREE.MeshStandardMaterial({
      color: '#4e7343',
      roughness: 0.98,
    });
    const leftSkirt = new THREE.Mesh(
      buildRibbonGeometry(t, -bw - 24, -bw - 1.2, -10, 0.01, 20),
      skirtMat
    );
    const rightSkirt = new THREE.Mesh(
      buildRibbonGeometry(t, bw + 1.2, bw + 24, 0.01, -10, 20),
      skirtMat
    );
    this.scene.add(leftSkirt, rightSkirt);

    // 6. Galvanized Armco steel guardrails (double-sided continuous ribbon)
    const railMat = new THREE.MeshStandardMaterial({
      color: '#cbd5e1',
      roughness: 0.42,
      metalness: 0.55,
      side: THREE.DoubleSide,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: '#f97316',
      roughness: 0.5,
      metalness: 0.1,
      side: THREE.DoubleSide,
    });

    this.scene.add(
      new THREE.Mesh(buildBarrierGeometry(t, -bw, 0.25, 0.96), railMat),
      new THREE.Mesh(buildBarrierGeometry(t, bw, 0.25, 0.96), railMat),
      new THREE.Mesh(buildBarrierGeometry(t, -bw, 0.96, 1.08), accentMat),
      new THREE.Mesh(buildBarrierGeometry(t, bw, 0.96, 1.08), accentMat)
    );

    // Instanced guardrail posts
    const postGeom = new THREE.BoxGeometry(0.16, 1.12, 0.16);
    const postMat = new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.65 });
    const postStep = 3;
    const postCount = Math.ceil(t.samples.length / postStep) * 2;
    const postInst = new THREE.InstancedMesh(postGeom, postMat, postCount);
    const dummy = new THREE.Object3D();
    let pIdx = 0;
    for (let i = 0; i < t.samples.length; i += postStep) {
      const s = t.samples[i];
      for (const side of [-1, 1]) {
        dummy.position.set(
          s.x + s.rx * side * (bw + 0.14),
          s.y + 0.55,
          s.z + s.rz * side * (bw + 0.14)
        );
        dummy.rotation.set(0, s.heading, 0);
        dummy.updateMatrix();
        postInst.setMatrixAt(pIdx++, dummy.matrix);
      }
    }
    postInst.count = pIdx;
    this.scene.add(postInst);

    // 7. Start/Finish checkerboard line + Overhead gantry with 5 F1 lights
    const startSample = t.samples[0];
    const lineGeom = new THREE.PlaneGeometry(hw * 2, 2.8);
    const lineMat = new THREE.MeshStandardMaterial({
      map: createCheckerTexture(),
      roughness: 0.78,
    });
    const lineMesh = new THREE.Mesh(lineGeom, lineMat);
    lineMesh.rotation.x = -Math.PI / 2;
    lineMesh.rotation.z = -startSample.heading;
    lineMesh.position.set(startSample.x, startSample.y + 0.045, startSample.z);
    this.scene.add(lineMesh);

    const gantry = new THREE.Group();
    gantry.position.set(startSample.x, startSample.y, startSample.z);
    gantry.rotation.y = startSample.heading;

    const pillarMat = new THREE.MeshStandardMaterial({
      color: '#1e293b',
      roughness: 0.45,
      metalness: 0.4,
    });
    const pillarGeom = new THREE.BoxGeometry(0.9, 8.2, 0.9);
    const pLeft = new THREE.Mesh(pillarGeom, pillarMat);
    pLeft.position.set(bw - 0.3, 4.1, 0);
    pLeft.castShadow = true;
    const pRight = new THREE.Mesh(pillarGeom, pillarMat);
    pRight.position.set(-(bw - 0.3), 4.1, 0);
    pRight.castShadow = true;
    gantry.add(pLeft, pRight);

    const spanWidth = (bw - 0.1) * 2;
    const bannerTex = createBannerTexture('APEX LINK', 'COASTAL CIRCUIT · START / FINISH');
    const beamMat = new THREE.MeshStandardMaterial({ map: bannerTex, roughness: 0.4 });
    const beamGeom = new THREE.BoxGeometry(spanWidth, 2.0, 0.85);
    const beam = new THREE.Mesh(beamGeom, [
      pillarMat,
      pillarMat,
      pillarMat,
      pillarMat,
      beamMat,
      beamMat,
    ]);
    beam.position.set(0, 7.2, 0);
    beam.castShadow = true;
    gantry.add(beam);

    // 5 F1 Countdown light pods hanging beneath the start gantry facing approaching/grid driver (-Z local)
    const housingGeom = new THREE.BoxGeometry(6.8, 1.05, 0.55);
    const housing = new THREE.Mesh(housingGeom, pillarMat);
    housing.position.set(0, 5.65, -0.3);
    gantry.add(housing);

    const podGeom = new THREE.SphereGeometry(0.32, 16, 12);
    for (let i = 0; i < 5; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: '#1e293b',
        emissive: '#0f172a',
        emissiveIntensity: 0.05,
        roughness: 0.2,
      });
      this.gantryLightMats.push(mat);
      const pod = new THREE.Mesh(podGeom, mat);
      pod.position.set(2.4 - i * 1.2, 5.65, -0.52);
      gantry.add(pod);
    }

    this.scene.add(gantry);
  }

  private buildScenery(): void {
    const t = this.track;
    const bw = t.barrierHalfWidth;

    // 1. Corner chevron arrow boards on outer edges of sharp turns
    const rightChevronTex = createChevronSignTexture(1);
    const leftChevronTex = createChevronSignTexture(-1);
    const signGeom = new THREE.BoxGeometry(3.4, 1.45, 0.14);
    const signBackMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.7 });
    const postGeom = new THREE.CylinderGeometry(0.08, 0.08, 1.6, 6);

    for (let i = 0; i < t.samples.length; i += 8) {
      const s = t.samples[i];
      if (Math.abs(s.curvature) < 0.0086) continue;
      const turnDir: -1 | 1 = s.curvature > 0 ? 1 : -1;
      // Place chevron on the OUTSIDE of the corner (opposite sign to turnDir)
      const side = -turnDir;
      const dist = bw + 1.1;
      const faceMat = new THREE.MeshStandardMaterial({
        map: turnDir > 0 ? rightChevronTex : leftChevronTex,
        roughness: 0.4,
      });
      const board = new THREE.Group();
      board.position.set(s.x + s.rx * side * dist, s.y, s.z + s.rz * side * dist);
      board.rotation.y = s.heading + side * 0.35;

      const panel = new THREE.Mesh(signGeom, [
        signBackMat,
        signBackMat,
        signBackMat,
        signBackMat,
        faceMat,
        faceMat,
      ]);
      panel.position.y = 1.9;
      board.add(panel);

      const post = new THREE.Mesh(postGeom, signBackMat);
      post.position.y = 0.8;
      board.add(post);
      this.scene.add(board);
    }

    // 2. Braking distance boards (150m / 100m / 50m) approaching Turn 1 & Hairpin
    const brakeZones = [52, 200, 345];
    const stepM = t.totalLength / t.samples.length;
    const boardGeom = new THREE.BoxGeometry(1.5, 1.1, 0.12);
    for (const apexIdx of brakeZones) {
      for (const distM of [100, 50]) {
        const idx =
          ((apexIdx - Math.round(distM / stepM)) % t.samples.length + t.samples.length) %
          t.samples.length;
        const s = t.samples[idx];
        const tex = createDistanceBoardTexture(String(distM));
        const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45 });
        const grp = new THREE.Group();
        grp.position.set(s.x - s.rx * (bw + 0.9), s.y, s.z - s.rz * (bw + 0.9));
        grp.rotation.y = s.heading;
        const m = new THREE.Mesh(boardGeom, [
          signBackMat,
          signBackMat,
          signBackMat,
          signBackMat,
          mat,
          mat,
        ]);
        m.position.y = 1.65;
        grp.add(m);
        this.scene.add(grp);
      }
    }

    // 3. Main straight grandstands on the left (infield / pit side) & right
    const standMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.7 });
    const roofMat = new THREE.MeshStandardMaterial({ color: '#f97316', roughness: 0.5 });
    const seatMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.85 });

    for (const zOff of [-22, 16]) {
      const stand = new THREE.Group();
      stand.position.set(-22.5, 1.5, zOff);
      stand.rotation.y = Math.PI / 2;

      for (let tier = 0; tier < 5; tier++) {
        const step = new THREE.Mesh(new THREE.BoxGeometry(28, 0.9, 1.8), tier % 2 === 0 ? seatMat : standMat);
        step.position.set(0, 0.8 + tier * 0.95, -tier * 1.35);
        step.castShadow = true;
        step.receiveShadow = true;
        stand.add(step);
      }
      const roof = new THREE.Mesh(new THREE.BoxGeometry(30, 0.35, 9.5), roofMat);
      roof.position.set(0, 8.2, -3.2);
      roof.rotation.x = 0.14;
      roof.castShadow = true;
      stand.add(roof);

      for (const px of [-12, 0, 12]) {
        const col = new THREE.Mesh(new THREE.BoxGeometry(0.45, 7.6, 0.45), standMat);
        col.position.set(px, 4.2, -6.4);
        stand.add(col);
      }
      this.scene.add(stand);
    }

    // 4. Instanced stylized coastal cypress & pine trees planted safely outside the barriers
    const trunkGeom = new THREE.CylinderGeometry(0.28, 0.42, 2.8, 6);
    const trunkMat = new THREE.MeshStandardMaterial({ color: '#6b4f3a', roughness: 0.95 });
    const foliageGeom = new THREE.ConeGeometry(2.3, 8.5, 7);
    const foliageMat = new THREE.MeshStandardMaterial({ color: '#2d5a34', roughness: 0.88 });
    const foliageLightMat = new THREE.MeshStandardMaterial({ color: '#3e7340', roughness: 0.88 });

    const treePositions: Array<{ x: number; y: number; z: number; scale: number; alt: boolean }> = [];
    let seed = 9001;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const isFarFromTrack = (px: number, pz: number, minClearance: number): boolean => {
      const minSq = minClearance * minClearance;
      for (let k = 0; k < t.samples.length; k += 4) {
        const s = t.samples[k];
        const dx = px - s.x;
        const dz = pz - s.z;
        if (dx * dx + dz * dz < minSq) return false;
      }
      return true;
    };

    for (let i = 0; i < t.samples.length; i += 4) {
      const s = t.samples[i];
      for (const side of [-1, 1]) {
        if (rand() < 0.28) continue;
        const dist = bw + 10 + rand() * 38;
        const px = s.x + s.rx * side * dist;
        const pz = s.z + s.rz * side * dist;
        // Skip grandstand area on main straight
        if (px < -10 && px > -44 && pz > -45 && pz < 45) continue;
        if (!isFarFromTrack(px, pz, bw + 8)) continue;
        treePositions.push({
          x: px,
          y: Math.max(0.2, s.y - 0.8 - (dist - bw) * 0.08),
          z: pz,
          scale: 0.72 + rand() * 0.95,
          alt: rand() > 0.5,
        });
      }
    }

    const trunkInst = new THREE.InstancedMesh(trunkGeom, trunkMat, treePositions.length);
    const darkTrees = treePositions.filter((p) => !p.alt);
    const lightTrees = treePositions.filter((p) => p.alt);
    const darkInst = new THREE.InstancedMesh(foliageGeom, foliageMat, darkTrees.length);
    const lightInst = new THREE.InstancedMesh(foliageGeom, foliageLightMat, lightTrees.length);
    const dummy = new THREE.Object3D();

    treePositions.forEach((p, idx) => {
      dummy.position.set(p.x, p.y + 1.4 * p.scale, p.z);
      dummy.scale.setScalar(p.scale);
      dummy.rotation.set(0, idx * 1.1, 0);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(idx, dummy.matrix);
    });
    darkTrees.forEach((p, idx) => {
      dummy.position.set(p.x, p.y + 5.6 * p.scale, p.z);
      dummy.scale.set(p.scale, p.scale * (1 + (idx % 3) * 0.14), p.scale);
      dummy.rotation.set(0, idx * 0.7, 0);
      dummy.updateMatrix();
      darkInst.setMatrixAt(idx, dummy.matrix);
    });
    lightTrees.forEach((p, idx) => {
      dummy.position.set(p.x, p.y + 5.4 * p.scale, p.z);
      dummy.scale.set(p.scale * 1.1, p.scale * 0.95, p.scale * 1.1);
      dummy.rotation.set(0, idx * 0.9, 0);
      dummy.updateMatrix();
      lightInst.setMatrixAt(idx, dummy.matrix);
    });
    this.scene.add(trunkInst, darkInst, lightInst);

    // 5. Distant coastal mountain silhouettes framing the horizon
    const mtnMat = new THREE.MeshStandardMaterial({
      color: '#6e8499',
      roughness: 0.96,
      flatShading: true,
    });
    const mtnCount = 22;
    for (let i = 0; i < mtnCount; i++) {
      const ang = (i / mtnCount) * Math.PI * 2;
      const dist = 620 + (i % 3) * 140;
      const radius = 95 + (i % 4) * 38;
      const height = 65 + ((i * 37) % 110);
      const mtn = new THREE.Mesh(new THREE.ConeGeometry(radius, height, 6), mtnMat);
      mtn.position.set(
        135 + Math.cos(ang) * dist,
        height * 0.35 - 6,
        Math.sin(ang) * dist
      );
      mtn.rotation.y = i * 0.8;
      this.scene.add(mtn);
    }

    // 6. Soft stylized low-poly clouds drifting high overhead
    const cloudMat = new THREE.MeshBasicMaterial({
      color: '#fff9f0',
      transparent: true,
      opacity: 0.78,
    });
    for (let i = 0; i < 18; i++) {
      const ang = (i / 18) * Math.PI * 2 + 0.2;
      const r = 340 + (i % 4) * 150;
      const puff = new THREE.Group();
      puff.position.set(135 + Math.cos(ang) * r, 145 + (i % 3) * 28, Math.sin(ang) * r);
      for (let j = 0; j < 3; j++) {
        const b = new THREE.Mesh(
          new THREE.BoxGeometry(46 - j * 9, 10 + (j === 1 ? 6 : 0), 22),
          cloudMat
        );
        b.position.set((j - 1) * 20, j === 1 ? 4 : 0, (j % 2) * 5);
        puff.add(b);
      }
      this.scene.add(puff);
    }
  }

  private buildVehicle(): void {
    this.carRoot.add(this.chassisTilt);

    const paintWhite = new THREE.MeshStandardMaterial({
      color: '#f1f5f9',
      roughness: 0.25,
      metalness: 0.38,
    });
    const paintOrange = new THREE.MeshStandardMaterial({
      color: '#f97316',
      roughness: 0.28,
      metalness: 0.25,
    });
    const carbonMat = new THREE.MeshStandardMaterial({
      color: '#141922',
      roughness: 0.62,
      metalness: 0.18,
    });
    const leatherMat = new THREE.MeshStandardMaterial({
      color: '#1b2028',
      roughness: 0.84,
      metalness: 0.06,
    });
    const metalMat = new THREE.MeshStandardMaterial({
      color: '#94a3b8',
      roughness: 0.3,
      metalness: 0.82,
    });

    // =========================================================================
    // A. FIRST-PERSON 3D COCKPIT (forward = +Z, driver eye at (0, 1.15, -0.18))
    // =========================================================================
    // Visible sculpted hood stretching forward out the windshield
    const hood = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.12, 1.72), paintWhite);
    hood.position.set(0, 0.81, 1.72);
    hood.rotation.x = 0.055;
    this.cockpitGroup.add(hood);

    // Center racing-orange stripe on hood (helps driver line up apexes!)
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.125, 1.73), paintOrange);
    stripe.position.set(0, 0.814, 1.72);
    stripe.rotation.x = 0.055;
    this.cockpitGroup.add(stripe);

    // Subtle hood side fender creases (give clear visual car-width reference!)
    for (const side of [-1, 1]) {
      const fender = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.15, 1.62), paintWhite);
      fender.position.set(side * 0.82, 0.84, 1.64);
      fender.rotation.x = 0.045;
      this.cockpitGroup.add(fender);

      // Side mirror housing
      const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.1, 0.12), paintOrange);
      mirror.position.set(side * 0.99, 0.99, 0.72);
      this.cockpitGroup.add(mirror);
    }

    // Matte dark carbon dashboard deck
    const dashDeck = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.24, 0.66), carbonMat);
    dashDeck.position.set(0, 0.82, 0.68);
    this.cockpitGroup.add(dashDeck);

    // Subtle orange cockpit accent trim strip across dash
    const dashTrim = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.014, 0.02), paintOrange);
    dashTrim.position.set(0, 0.935, 0.36);
    this.cockpitGroup.add(dashTrim);

    // Instrument cluster hood binnacle
    const binnacle = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.2, 0.32), leatherMat);
    binnacle.position.set(0, 1.0, 0.64);
    this.cockpitGroup.add(binnacle);

    // Live 3D in-dash telemetry screen (faces driver -Z, framed right through top of wheel!)
    const screenGeom = new THREE.PlaneGeometry(0.46, 0.165);
    const screenMat = new THREE.MeshBasicMaterial({ map: this.dashTexture });
    const screenMesh = new THREE.Mesh(screenGeom, screenMat);
    screenMesh.position.set(0, 1.005, 0.476);
    screenMesh.rotation.y = Math.PI; // face -Z toward driver eye
    screenMesh.rotation.x = 0.1;
    this.cockpitGroup.add(screenMesh);

    // Slim A-pillars & top windshield visor framing wide panoramic driving sightline
    for (const side of [-1, 1]) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.88, 0.065), carbonMat);
      pillar.position.set(side * 0.9, 1.24, 0.46);
      pillar.rotation.x = -0.58;
      pillar.rotation.z = side * 0.15;
      this.cockpitGroup.add(pillar);
    }
    const header = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.075, 0.12), carbonMat);
    header.position.set(0, 1.54, 0.22);
    this.cockpitGroup.add(header);

    // Compact rearview mirror frame near top center
    const rvMirror = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.06, 0.025), carbonMat);
    rvMirror.position.set(0, 1.47, 0.28);
    const rvGlass = new THREE.Mesh(
      new THREE.PlaneGeometry(0.25, 0.044),
      new THREE.MeshStandardMaterial({ color: '#7ea8cc', roughness: 0.15, metalness: 0.7 })
    );
    rvGlass.position.set(0, 1.47, 0.265);
    rvGlass.rotation.y = Math.PI;
    this.cockpitGroup.add(rvMirror, rvGlass);

    // Steering column shaft
    const column = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.045, 0.26, 12), carbonMat);
    column.rotation.x = Math.PI / 2 - 0.16;
    column.position.set(0, 0.91, 0.44);
    this.cockpitGroup.add(column);

    // Dynamic 3D GT Steering Wheel (rotates around local Z axis in exact sync with phone!)
    this.wheelPivot.position.set(0, 0.93, 0.34);
    this.wheelPivot.rotation.x = -0.16;

    const rimRadius = 0.165;
    const rimTube = 0.0175;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(rimRadius, rimTube, 14, 40), leatherMat);
    this.wheelPivot.add(rim);

    // High-visibility racing-orange 12-o'clock center marker ring on top of wheel rim!
    const topMarker = new THREE.Mesh(
      new THREE.TorusGeometry(rimRadius, rimTube + 0.0022, 10, 12, 0.26),
      paintOrange
    );
    topMarker.rotation.z = Math.PI / 2 - 0.13;
    this.wheelPivot.add(topMarker);

    // Brushed aluminum 3-spoke core + paddle shifters
    const spokeHoriz = new THREE.Mesh(new THREE.BoxGeometry(rimRadius * 1.9, 0.03, 0.015), metalMat);
    spokeHoriz.position.y = -0.015;
    const spokeVert = new THREE.Mesh(new THREE.BoxGeometry(0.038, rimRadius * 0.95, 0.015), metalMat);
    spokeVert.position.y = -rimRadius * 0.48;
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.052, 0.03, 20), carbonMat);
    hub.rotation.x = Math.PI / 2;
    const badge = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.034, 16), paintOrange);
    badge.rotation.x = Math.PI / 2;
    this.wheelPivot.add(spokeHoriz, spokeVert, hub, badge);

    for (const side of [-1, 1]) {
      const paddle = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.078, 0.008), metalMat);
      paddle.position.set(side * 0.095, 0.02, 0.022);
      this.wheelPivot.add(paddle);
    }

    this.cockpitGroup.add(this.wheelPivot);
    this.chassisTilt.add(this.cockpitGroup);

    // =========================================================================
    // B. EXTERIOR GT COUPE (shown in Hood & Chase cameras)
    // =========================================================================
    const bodyBase = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.56, 4.35), paintWhite);
    bodyBase.position.set(0, 0.56, 0);
    bodyBase.castShadow = true;
    this.exteriorGroup.add(bodyBase);

    const extStripe = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.57, 4.36), paintOrange);
    extStripe.position.set(0, 0.565, 0);
    this.exteriorGroup.add(extStripe);

    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.48, 1.92), carbonMat);
    cabin.position.set(0, 1.04, -0.15);
    cabin.castShadow = true;
    this.exteriorGroup.add(cabin);

    const roofCap = new THREE.Mesh(new THREE.BoxGeometry(1.46, 0.06, 1.4), paintWhite);
    roofCap.position.set(0, 1.29, -0.18);
    this.exteriorGroup.add(roofCap);

    // Rear GT wing
    const wingBlade = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.06, 0.34), carbonMat);
    wingBlade.position.set(0, 1.16, -1.96);
    wingBlade.rotation.x = 0.14;
    wingBlade.castShadow = true;
    this.exteriorGroup.add(wingBlade);
    for (const side of [-1, 1]) {
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.34, 0.18), carbonMat);
      strut.position.set(side * 0.54, 0.98, -1.94);
      this.exteriorGroup.add(strut);
      const endplate = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.24, 0.42), paintOrange);
      endplate.position.set(side * 0.94, 1.15, -1.96);
      this.exteriorGroup.add(endplate);
    }

    // Emissive brake tail lights
    for (const side of [-1, 1]) {
      const tlMat = new THREE.MeshStandardMaterial({
        color: '#ef4444',
        emissive: '#ef4444',
        emissiveIntensity: 0.4,
        roughness: 0.2,
      });
      this.brakeLightMats.push(tlMat);
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.12, 0.06), tlMat);
      tl.position.set(side * 0.62, 0.68, -2.17);
      this.exteriorGroup.add(tl);
    }

    // 4 wheels
    const tireGeom = new THREE.CylinderGeometry(0.35, 0.35, 0.26, 18);
    tireGeom.rotateZ(Math.PI / 2);
    const tireMat = new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.9 });
    const rimMeshGeom = new THREE.CylinderGeometry(0.21, 0.21, 0.27, 12);
    rimMeshGeom.rotateZ(Math.PI / 2);

    const wheelCoords: Array<[number, number, boolean]> = [
      [-0.96, 1.34, true],
      [0.96, 1.34, true],
      [-0.96, -1.32, false],
      [0.96, -1.32, false],
    ];
    for (const [wx, wz, isFront] of wheelCoords) {
      const pivot = new THREE.Group();
      pivot.position.set(wx, 0.35, wz);
      pivot.add(new THREE.Mesh(tireGeom, tireMat));
      pivot.add(new THREE.Mesh(rimMeshGeom, metalMat));
      if (isFront) this.frontWheelPivots.push(pivot);
      this.exteriorGroup.add(pivot);
    }

    this.chassisTilt.add(this.exteriorGroup);
    this.drawDashCanvas({
      speedKmh: 0,
      gear: 'N',
      rpm: 1150,
      maxRpm: 7800,
      surface: 'asphalt',
    } as VehicleState);
  }

  public dispose(): void {
    this.disposed = true;
    this.resizeObserver.disconnect();
    this.dashTexture.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
