/**
 * The 3D world for Solar Sprint (three.js): sky, land, solarpunk scenery,
 * the glowing track, rings and obstacles, both drones with light trails,
 * and a chase camera. Built once per race; the React layer calls
 * `frame()` every animation frame with the latest positions.
 */

import * as THREE from 'three';
import {
  BIOMES, DRONES, TUBE, frameAt, terrainHeight, worldAt, type Obstacle, type Track,
} from './race-core';
import { buildDrone, spinRotors, type DroneModel } from './drone-models';

export interface RacerView { d: number; x: number; y: number; speed: number; boost: boolean; wobble: number }

const tmpM = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion();
const tmpS = new THREE.Vector3();
const tmpP = new THREE.Vector3();
const v3 = (a: [number, number, number]) => new THREE.Vector3(a[0], a[1], a[2]);

/** A basis matrix (right, up, forward) at a point of the track, so things face along it. */
function trackBasis(track: Track, d: number): THREE.Matrix4 {
  const f = frameAt(track, d);
  const m = new THREE.Matrix4();
  // Our drones and gates face +Z, so the forward axis goes into Z.
  m.makeBasis(v3(f.right).negate(), v3(f.up), v3(f.fwd));
  return m;
}

class Trail {
  mesh: THREE.Mesh;
  private pts: THREE.Vector3[] = [];
  private geo = new THREE.BufferGeometry();
  private n = 22;
  constructor(color: THREE.Color) {
    const pos = new Float32Array(this.n * 2 * 3);
    const alpha = new Float32Array(this.n * 2);
    for (let i = 0; i < this.n; i += 1) { alpha[i * 2] = alpha[i * 2 + 1] = 1 - i / this.n; }
    this.geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.geo.setAttribute('alpha', new THREE.BufferAttribute(alpha, 1));
    const idx: number[] = [];
    for (let i = 0; i < this.n - 1; i += 1) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    this.geo.setIndex(idx);
    const mat = new THREE.ShaderMaterial({
      uniforms: { color: { value: color } },
      vertexShader: 'attribute float alpha; varying float vA; void main(){ vA = alpha; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'uniform vec3 color; varying float vA; void main(){ gl_FragColor = vec4(color, vA * vA * 0.45); }',
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
  }
  push(p: THREE.Vector3, right: THREE.Vector3, width: number) {
    this.pts.unshift(p.clone());
    if (this.pts.length > this.n) this.pts.pop();
    const arr = this.geo.attributes.position.array as Float32Array;
    for (let i = 0; i < this.n; i += 1) {
      const q = this.pts[Math.min(i, this.pts.length - 1)];
      const w = width * (1 - i / this.n);
      arr.set([q.x - right.x * w, q.y - right.y * w, q.z - right.z * w, q.x + right.x * w, q.y + right.y * w, q.z + right.z * w], i * 6);
    }
    this.geo.attributes.position.needsUpdate = true;
  }
  reset() { this.pts = []; }
  dispose() { this.geo.dispose(); (this.mesh.material as THREE.Material).dispose(); }
}

function nameTag(text: string, color: string): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = 'rgba(15, 23, 32, 0.75)';
  ctx.beginPath();
  ctx.roundRect(4, 8, 248, 48, 24);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.arc(34, 32, 9, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 28px system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText(text.slice(0, 14), 54, 33);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  s.scale.set(4, 1, 1);
  s.renderOrder = 10;
  return s;
}

export interface WorldOptions {
  canvas: HTMLCanvasElement;
  track: Track;
  myDrone: string;
  otherDrone: string | null;
  otherName: string;
  reducedMotion: boolean;
}

export class RaceWorld {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(70, 1, 0.3, 2400);
  private track: Track;
  private me: DroneModel;
  private other: DroneModel | null = null;
  private myTrail: Trail;
  private otherTrail: Trail | null = null;
  private tag: THREE.Sprite | null = null;
  private disposables: { dispose: () => void }[] = [];
  private blades: { mesh: THREE.InstancedMesh; hubs: THREE.Vector3[]; yaw: number[]; scale: number[] } | null = null;
  private islands: { mesh: THREE.InstancedMesh[]; base: { x: number; y: number; z: number; s: number; r: number }[] } | null = null;
  private rings: THREE.InstancedMesh;
  private ringPop = new Map<number, number>();
  private time = 0;
  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  private camReady = false;
  private reduced: boolean;

  constructor(o: WorldOptions) {
    this.track = o.track;
    this.reduced = o.reducedMotion;
    const biome = BIOMES.find((b) => b.id === o.track.biome) ?? BIOMES[0];
    this.renderer = new THREE.WebGLRenderer({ canvas: o.canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.6));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    const sunDir = new THREE.Vector3(-0.45, 0.35, -0.82).normalize();
    this.scene.fog = new THREE.Fog(biome.fog, 260, 1500);
    this.addSky(biome.sky[0], biome.sky[1], biome.sun, sunDir);
    this.scene.add(new THREE.HemisphereLight(biome.sky[0], biome.ground[0], 1.15));
    const sun = new THREE.DirectionalLight(biome.sun, 1.9);
    sun.position.copy(sunDir).multiplyScalar(500);
    this.scene.add(sun);

    this.addGround(biome.ground[0], biome.ground[1], biome.water);
    this.addProps();
    this.addTrackGuides();
    this.rings = this.addRings();
    this.addObstacles();

    this.me = buildDrone(DRONES.find((d) => d.id === o.myDrone) ?? DRONES[0]);
    this.me.group.scale.setScalar(1.25);
    this.scene.add(this.me.group);
    this.myTrail = new Trail(this.me.glow);
    this.scene.add(this.myTrail.mesh);
    if (o.otherDrone) {
      const spec = DRONES.find((d) => d.id === o.otherDrone) ?? DRONES[1];
      this.other = buildDrone(spec);
      this.other.group.scale.setScalar(1.25);
      this.scene.add(this.other.group);
      this.otherTrail = new Trail(this.other.glow);
      this.scene.add(this.otherTrail.mesh);
      this.tag = nameTag(o.otherName, spec.glow);
      this.scene.add(this.tag);
    }
  }

  // ── Building ──────────────────────────────────────────────────────────

  private keep<T extends { dispose: () => void }>(x: T): T { this.disposables.push(x); return x; }

  private addSky(top: string, horizon: string, sunColor: string, sunDir: THREE.Vector3) {
    const geo = this.keep(new THREE.SphereGeometry(2000, 32, 16));
    const mat = this.keep(new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: new THREE.Color(top) }, horizon: { value: new THREE.Color(horizon) }, sun: { value: new THREE.Color(sunColor) }, sunDir: { value: sunDir } },
      vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform vec3 top; uniform vec3 horizon; uniform vec3 sun; uniform vec3 sunDir; varying vec3 vDir;
        void main(){ float h = clamp(vDir.y * 1.6, 0.0, 1.0); vec3 c = mix(horizon, top, pow(h, 0.7));
          float s = max(dot(normalize(vDir), normalize(sunDir)), 0.0);
          c += sun * (pow(s, 600.0) * 2.0 + pow(s, 24.0) * 0.35);
          gl_FragColor = vec4(c, 1.0); }`,
    }));
    this.scene.add(new THREE.Mesh(geo, mat));
  }

  private addGround(c1: string, c2: string, water: boolean) {
    const size = 2800, seg = 140;
    const geo = this.keep(new THREE.PlaneGeometry(size, size, seg, seg));
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const a = new THREE.Color(c1), b = new THREE.Color(c2), c = new THREE.Color();
    for (let i = 0; i < pos.count; i += 1) {
      const x = pos.getX(i), z = pos.getZ(i);
      const h = terrainHeight(this.track.seed, x, z) - (water ? 6 : 0);
      pos.setY(i, h);
      c.copy(a).lerp(b, THREE.MathUtils.clamp(0.5 + h / 18, 0, 1));
      colors.set([c.r, c.g, c.b], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const mat = this.keep(new THREE.MeshLambertMaterial({ vertexColors: true }));
    this.scene.add(new THREE.Mesh(geo, mat));
    if (water) {
      const wg = this.keep(new THREE.PlaneGeometry(size, size));
      wg.rotateX(-Math.PI / 2);
      const wm = this.keep(new THREE.MeshStandardMaterial({ color: '#3FA9C4', roughness: 0.15, metalness: 0.2, transparent: true, opacity: 0.88 }));
      const w = new THREE.Mesh(wg, wm);
      w.position.y = -0.5;
      this.scene.add(w);
    }
  }

  /** One InstancedMesh per part, filled from a list of transforms. */
  private instanced(geo: THREE.BufferGeometry, mat: THREE.Material, items: { p: THREE.Vector3; s: THREE.Vector3; r?: number; q?: THREE.Quaternion; color?: THREE.Color }[]) {
    if (items.length === 0) return null;
    const mesh = new THREE.InstancedMesh(this.keep(geo), this.keep(mat), items.length);
    items.forEach((it, i) => {
      const q = it.q ?? tmpQ.setFromAxisAngle(new THREE.Vector3(0, 1, 0), it.r ?? 0);
      tmpM.compose(it.p, q, it.s);
      mesh.setMatrixAt(i, tmpM);
      if (it.color) mesh.setColorAt(i, it.color);
    });
    mesh.instanceMatrix.needsUpdate = true;
    this.scene.add(mesh);
    return mesh;
  }

  private addProps() {
    const seed = this.track.seed;
    const water = this.track.biome === 'coral-coast';
    const ground = (x: number, z: number) => (water ? Math.max(-0.5, terrainHeight(seed, x, z) - 6) : terrainHeight(seed, x, z));
    const by = (k: string) => this.track.props.filter((p) => p.kind === k);
    const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    const col = (h: string) => new THREE.Color(h);
    const pick = (arr: string[], i: number) => col(arr[i % arr.length]);

    // Green towers with roof gardens, planted ledges and solar roofs.
    const towers = by('tower');
    const body: Parameters<RaceWorld['instanced']>[2] = [], roof: typeof body = [], ledge: typeof body = [], panel: typeof body = [];
    towers.forEach((t, i) => {
      const w = 14 + (i % 4) * 3, dpt = 14 + ((i * 7) % 5) * 2, h = 26 + ((i * 13) % 6) * 9;
      const g = ground(t.x, t.z);
      body.push({ p: V(t.x, g + h / 2, t.z), s: V(w, h, dpt), r: t.r, color: pick(['#F1ECE2', '#E7EEF0', '#F4E7D6', '#E9F1E6'], i) });
      roof.push({ p: V(t.x, g + h + 1, t.z), s: V(w * 0.96, 2, dpt * 0.96), r: t.r });
      for (let k = 1; k <= Math.floor(h / 12); k += 1) ledge.push({ p: V(t.x, g + k * 12, t.z), s: V(w + 2, 1.3, dpt + 2), r: t.r });
      panel.push({ p: V(t.x, g + h + 3, t.z), s: V(w * 0.7, 0.4, dpt * 0.5), q: new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.4, t.r, 0, 'YXZ')) });
    });
    this.instanced(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ roughness: 0.8 }), body);
    this.instanced(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: '#4E9F45' }), roof);
    this.instanced(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: '#6CBF55' }), ledge);
    this.instanced(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: '#1E3466', metalness: 0.7, roughness: 0.25 }), panel);

    // Wind turbines (and tidal turbines on the coast): blades spin.
    const turbines = [...by('turbine'), ...by('tidal-turbine')];
    const poles: typeof body = [], hubs: THREE.Vector3[] = [], yaw: number[] = [], scale: number[] = [];
    turbines.forEach((t) => {
      const tall = t.kind === 'tidal-turbine' ? 26 : 48;
      const g = ground(t.x, t.z);
      poles.push({ p: V(t.x, g + (tall * t.s) / 2, t.z), s: V(t.s, tall * t.s, t.s) });
      hubs.push(V(t.x, g + tall * t.s, t.z));
      yaw.push(t.r);
      scale.push(t.s);
    });
    this.instanced(new THREE.CylinderGeometry(0.7, 1.4, 1, 10), new THREE.MeshStandardMaterial({ color: '#F4F6F8', roughness: 0.5 }), poles);
    this.instanced(new THREE.BoxGeometry(3, 2.4, 5), new THREE.MeshStandardMaterial({ color: '#E9EDF1', roughness: 0.5 }), hubs.map((h, i) => ({ p: h, s: V(scale[i], scale[i], scale[i]), r: yaw[i] })));
    if (hubs.length) {
      const blade = new THREE.BoxGeometry(1.4, 22, 0.4);
      blade.translate(0, 11, 0);
      const mesh = new THREE.InstancedMesh(this.keep(blade), this.keep(new THREE.MeshStandardMaterial({ color: '#FFFFFF', roughness: 0.45 })), hubs.length * 3);
      this.scene.add(mesh);
      this.blades = { mesh, hubs, yaw, scale };
    }

    // Trees, palms and desert shrubs.
    const trees = [...by('tree'), ...by('palm'), ...by('cactus-tree')];
    const trunks: typeof body = [], crowns: typeof body = [];
    trees.forEach((t, i) => {
      const g = ground(t.x, t.z);
      const palm = t.kind === 'palm', shrub = t.kind === 'cactus-tree';
      const h = (palm ? 9 : shrub ? 3 : 6) * t.s;
      trunks.push({ p: V(t.x, g + h / 2, t.z), s: V(t.s * (palm ? 0.6 : 0.8), h, t.s * (palm ? 0.6 : 0.8)) });
      crowns.push({
        p: V(t.x, g + h + (palm ? 0.5 : 2.4 * t.s), t.z),
        s: palm ? V(4.5 * t.s, 1.2 * t.s, 4.5 * t.s) : shrub ? V(2 * t.s, 2.6 * t.s, 2 * t.s) : V(3.6 * t.s, 4.2 * t.s, 3.6 * t.s),
        r: t.r,
        color: shrub ? pick(['#7A8F4A', '#8FA35A'], i) : palm ? pick(['#3E9B55', '#4FAF62'], i) : pick(['#3E8E46', '#55A84B', '#2F7A47', '#79B957', '#E9A3B8'], i),
      });
    });
    this.instanced(new THREE.CylinderGeometry(0.35, 0.5, 1, 6), new THREE.MeshLambertMaterial({ color: '#7A5638' }), trunks);
    this.instanced(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshLambertMaterial({ flatShading: true }), crowns);

    // Solar fields: rows of tilted panels (on posts, or floating on the sea).
    const fields = [...by('solar-field'), ...by('float-solar')];
    const panels: typeof body = [];
    fields.forEach((f) => {
      const g = ground(f.x, f.z) + (f.kind === 'float-solar' ? 0.2 : 1.6);
      const cos = Math.cos(f.r), sin = Math.sin(f.r);
      for (let a = -2; a <= 2; a += 1) for (let b = -1; b <= 1; b += 1) {
        const lx = a * f.s * 1.3, lz = b * f.s * 1.1;
        panels.push({ p: V(f.x + lx * cos - lz * sin, g, f.z + lx * sin + lz * cos), s: V(f.s, 0.2, f.s * 0.6), q: new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.5, f.r, 0, 'YXZ')) });
      }
    });
    this.instanced(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: '#21407A', metalness: 0.75, roughness: 0.2, emissive: '#06122A' }), panels);

    // Sun Canyon: mesas, heliostat mirrors and a glowing solar tower.
    this.instanced(new THREE.CylinderGeometry(1, 1.2, 1, 7), new THREE.MeshLambertMaterial({ color: '#C8693E', flatShading: true }),
      by('mesa').map((m) => ({ p: V(m.x, ground(m.x, m.z) + m.s * 0.45, m.z), s: V(m.s, m.s * 0.9, m.s * 1.1), r: m.r })));
    this.instanced(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: '#CFE6F7', metalness: 1, roughness: 0.08 }),
      by('mirror').map((m) => ({ p: V(m.x, ground(m.x, m.z) + 2.2, m.z), s: V(m.s * 1.4, 0.12, m.s), q: new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.7, Math.atan2(-m.x, -m.z), 0, 'YXZ')) })));
    by('solar-tower').forEach((t) => {
      const g = ground(t.x, t.z);
      const pole = new THREE.Mesh(this.keep(new THREE.CylinderGeometry(3, 5, 90, 12)), this.keep(new THREE.MeshStandardMaterial({ color: '#E8E1D6' })));
      pole.position.set(t.x, g + 45, t.z);
      const top = new THREE.Mesh(this.keep(new THREE.SphereGeometry(7, 16, 12)), this.keep(new THREE.MeshBasicMaterial({ color: '#FFF4C2', toneMapped: false })));
      top.position.set(t.x, g + 92, t.z);
      this.scene.add(pole, top);
    });

    // Floating garden islands.
    const isl = by('island');
    if (isl.length) {
      const rock = new THREE.InstancedMesh(this.keep(new THREE.ConeGeometry(1, 1.4, 8)), this.keep(new THREE.MeshLambertMaterial({ color: '#8A7360', flatShading: true })), isl.length);
      const lawn = new THREE.InstancedMesh(this.keep(new THREE.CylinderGeometry(1.05, 1, 0.25, 8)), this.keep(new THREE.MeshLambertMaterial({ color: '#69B85A' })), isl.length);
      const bush = new THREE.InstancedMesh(this.keep(new THREE.IcosahedronGeometry(1, 0)), this.keep(new THREE.MeshLambertMaterial({ color: '#3F8F4B', flatShading: true })), isl.length);
      this.scene.add(rock, lawn, bush);
      this.islands = { mesh: [rock, lawn, bush], base: isl.map((i) => ({ x: i.x, y: 55 + (i.s * 3) % 40, z: i.z, s: i.s, r: i.r })) };
    }

    // Sailboats.
    const boats = by('sailboat');
    this.instanced(new THREE.BoxGeometry(2.2, 1, 6), new THREE.MeshStandardMaterial({ color: '#FFFFFF' }), boats.map((b) => ({ p: V(b.x, 0, b.z), s: V(b.s, b.s, b.s), r: b.r })));
    const sail = new THREE.BufferGeometry();
    sail.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 1, -2, 0, 9, 0, 0, 1, 2]), 3));
    sail.computeVertexNormals();
    this.instanced(sail, new THREE.MeshLambertMaterial({ color: '#F6C453', side: THREE.DoubleSide }), boats.map((b) => ({ p: V(b.x, 0, b.z), s: V(b.s, b.s, b.s), r: b.r })));
  }

  private addTrackGuides() {
    // Soft holo chevrons below the flight line, and beacons on each side.
    const t = this.track;
    const shape = new THREE.Shape();
    shape.moveTo(-1.6, 0); shape.lineTo(0, 1.4); shape.lineTo(1.6, 0); shape.lineTo(1.6, -0.6); shape.lineTo(0, 0.8); shape.lineTo(-1.6, -0.6); shape.closePath();
    const chevron = new THREE.ShapeGeometry(shape);
    chevron.rotateX(-Math.PI / 2);
    chevron.rotateY(Math.PI);
    const chev: { p: THREE.Vector3; s: THREE.Vector3; q: THREE.Quaternion }[] = [];
    const beacons: typeof chev = [];
    for (let d = 0; d < t.length; d += 14) {
      const basis = trackBasis(t, d);
      const q = new THREE.Quaternion().setFromRotationMatrix(basis);
      chev.push({ p: v3(worldAt(t, d, 0, TUBE.yMin - 3)), s: new THREE.Vector3(0.8, 0.8, 0.8), q });
      if (Math.round(d / 14) % 3 === 0) {
        beacons.push({ p: v3(worldAt(t, d, -TUBE.x - 1.5, 0.5)), s: new THREE.Vector3(1, 1, 1), q });
        beacons.push({ p: v3(worldAt(t, d, TUBE.x + 1.5, 0.5)), s: new THREE.Vector3(1, 1, 1), q });
      }
    }
    this.instanced(chevron, new THREE.MeshBasicMaterial({ color: '#7FF7FF', transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }), chev);
    this.instanced(new THREE.SphereGeometry(0.35, 8, 6), new THREE.MeshBasicMaterial({ color: '#FFE08A', toneMapped: false }), beacons);
  }

  private addRings(): THREE.InstancedMesh {
    const t = this.track;
    const mesh = new THREE.InstancedMesh(this.keep(new THREE.TorusGeometry(2.6, 0.2, 10, 44)), this.keep(new THREE.MeshBasicMaterial({ color: '#FFD54A', toneMapped: false })), t.rings.length);
    t.rings.forEach((r, i) => {
      tmpM.copy(trackBasis(t, r.d)).setPosition(v3(worldAt(t, r.d, r.x, r.y)));
      mesh.setMatrixAt(i, tmpM);
    });
    mesh.instanceMatrix.needsUpdate = true;
    this.scene.add(mesh);
    // A soft halo inside each ring so they read from far away.
    const halo = new THREE.InstancedMesh(this.keep(new THREE.CircleGeometry(2.4, 32)), this.keep(new THREE.MeshBasicMaterial({ color: '#FFF3B0', transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide, toneMapped: false })), t.rings.length);
    t.rings.forEach((r, i) => {
      tmpM.copy(trackBasis(t, r.d)).setPosition(v3(worldAt(t, r.d, r.x, r.y)));
      halo.setMatrixAt(i, tmpM);
    });
    this.scene.add(halo);
    return mesh;
  }

  private addObstacles() {
    const t = this.track;
    const glass = this.keep(new THREE.MeshStandardMaterial({ color: '#2B4D8F', emissive: '#0C1E44', metalness: 0.6, roughness: 0.25, transparent: true, opacity: 0.82 }));
    const frame = this.keep(new THREE.MeshBasicMaterial({ color: '#FF9F43', toneMapped: false }));
    const lantern = this.keep(new THREE.MeshBasicMaterial({ color: '#FFB25E', toneMapped: false }));
    const box = this.keep(new THREE.BoxGeometry(1, 1, 1));
    const ball = this.keep(new THREE.SphereGeometry(1, 18, 14));
    const place = (o: Obstacle, mesh: THREE.Mesh, x: number, y: number, sx: number, sy: number, sz: number) => {
      mesh.matrixAutoUpdate = false;
      tmpM.copy(trackBasis(t, o.d));
      tmpM.setPosition(v3(worldAt(t, o.d, x, y)));
      mesh.matrix.copy(tmpM).multiply(new THREE.Matrix4().makeScale(sx, sy, sz));
      this.scene.add(mesh);
    };
    const W = TUBE.x * 2 + 2, Ymid = (TUBE.yMin + TUBE.yMax) / 2, H = TUBE.yMax - TUBE.yMin + 2;
    for (const o of t.obstacles) {
      switch (o.kind) {
        case 'lantern': {
          place(o, new THREE.Mesh(ball, lantern), o.x, o.y, 1.5, 1.5, 1.5);
          place(o, new THREE.Mesh(ball, this.keep(new THREE.MeshBasicMaterial({ color: '#FFD9A3', transparent: true, opacity: 0.25, depthWrite: false, toneMapped: false }))), o.x, o.y, 2.6, 2.6, 2.6);
          break;
        }
        case 'beam-high': {
          const lo = 0.4;
          place(o, new THREE.Mesh(box, glass), 0, (lo + TUBE.yMax + 1) / 2, W, TUBE.yMax + 1 - lo, 1.2);
          place(o, new THREE.Mesh(box, frame), 0, lo, W, 0.3, 1.4);
          break;
        }
        case 'beam-low': {
          const hi = 2.2;
          place(o, new THREE.Mesh(box, glass), 0, (TUBE.yMin - 1 + hi) / 2, W, hi - TUBE.yMin + 1, 1.2);
          place(o, new THREE.Mesh(box, frame), 0, hi, W, 0.3, 1.4);
          break;
        }
        case 'wall-left':
        case 'wall-right': {
          const s = o.kind === 'wall-left' ? -1 : 1;
          const inner = s * -1.4;
          const outer = s * (TUBE.x + 1);
          place(o, new THREE.Mesh(box, glass), (inner + outer) / 2, Ymid, Math.abs(outer - inner), H, 1.2);
          place(o, new THREE.Mesh(box, frame), inner, Ymid, 0.3, H, 1.4);
          break;
        }
      }
    }
  }

  // ── Every frame ───────────────────────────────────────────────────────

  resize(w: number, h: number) {
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }

  /** A ring I flew through: give it a little pop. */
  popRing(index: number) { this.ringPop.set(index, 0); }

  private placeDrone(model: DroneModel, trail: Trail, v: RacerView, dt: number) {
    const t = this.track;
    const f = frameAt(t, v.d);
    const p = v3(worldAt(t, v.d, v.x, v.y));
    const basis = trackBasis(t, v.d);
    const q = new THREE.Quaternion().setFromRotationMatrix(basis);
    // Lean into steering, and a little wobble after a bump.
    const lean = THREE.MathUtils.clamp(-(v.x - (model.group.userData.lastX ?? v.x)) / Math.max(dt, 0.001) * 0.05, -0.6, 0.6);
    model.group.userData.lastX = v.x;
    const wob = this.reduced ? 0 : Math.sin(this.time * 30) * v.wobble * 0.5;
    q.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.18 - v.speed * 0.004, 0, lean + wob)));
    model.group.position.copy(p);
    model.group.quaternion.slerp(q, Math.min(1, dt * 10));
    spinRotors(model, dt, 0.6 + v.speed / 40);
    trail.push(p.clone().addScaledVector(v3(f.fwd), -0.9), v3(f.right), v.boost ? 0.16 : 0.08);
    return { p, f };
  }

  frame(dt: number, me: RacerView, other: RacerView | null) {
    this.time += dt;
    const { p, f } = this.placeDrone(this.me, this.myTrail, me, dt);
    if (this.other && this.otherTrail) {
      if (other) {
        this.other.group.visible = this.otherTrail.mesh.visible = true;
        const o = this.placeDrone(this.other, this.otherTrail, other, dt);
        this.tag!.visible = true;
        this.tag!.position.copy(o.p).addScaledVector(v3(o.f.up), 2.2);
      } else {
        this.other.group.visible = this.otherTrail.mesh.visible = this.tag!.visible = false;
      }
    }

    // Chase camera: behind and a little above, looking ahead along the track.
    const ahead = frameAt(this.track, me.d + 14);
    const want = p.clone().addScaledVector(v3(f.fwd), -9).addScaledVector(v3(f.up), 3.1);
    const look = v3(worldAt(this.track, me.d + 14, me.x * 0.6, me.y * 0.6)).addScaledVector(v3(ahead.up), 0.5);
    if (!this.camReady) { this.camPos.copy(want); this.camLook.copy(look); this.camReady = true; }
    const k = 1 - Math.exp(-dt * 6);
    this.camPos.lerp(want, k);
    this.camLook.lerp(look, Math.min(1, k * 1.4));
    this.camera.position.copy(this.camPos);
    this.camera.up.copy(v3(f.up));
    this.camera.lookAt(this.camLook);
    const fov = this.reduced ? 70 : 68 + Math.min(14, Math.max(0, me.speed - 26) * 0.9);
    if (Math.abs(this.camera.fov - fov) > 0.05) { this.camera.fov += (fov - this.camera.fov) * k; this.camera.updateProjectionMatrix(); }

    // Spinning turbine blades.
    if (this.blades) {
      const { mesh, hubs, yaw, scale } = this.blades;
      hubs.forEach((h, i) => {
        for (let b = 0; b < 3; b += 1) {
          const a = this.time * 0.9 + (b * Math.PI * 2) / 3 + i;
          tmpQ.setFromEuler(new THREE.Euler(0, yaw[i], a, 'YXZ'));
          tmpP.copy(h).add(new THREE.Vector3(0, 0, 3).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw[i]).multiplyScalar(scale[i]));
          tmpM.compose(tmpP, tmpQ, tmpS.setScalar(scale[i]));
          mesh.setMatrixAt(i * 3 + b, tmpM);
        }
      });
      mesh.instanceMatrix.needsUpdate = true;
    }
    // Islands bob gently.
    if (this.islands) {
      const [rock, lawn, bush] = this.islands.mesh;
      this.islands.base.forEach((b, i) => {
        const y = b.y + (this.reduced ? 0 : Math.sin(this.time * 0.5 + i) * 1.5);
        tmpQ.setFromAxisAngle(new THREE.Vector3(0, 1, 0), b.r);
        tmpM.compose(tmpP.set(b.x, y - b.s * 0.7, b.z), tmpQ.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI)), tmpS.set(b.s, b.s, b.s));
        rock.setMatrixAt(i, tmpM);
        tmpM.compose(tmpP.set(b.x, y, b.z), tmpQ, tmpS.set(b.s, b.s, b.s));
        lawn.setMatrixAt(i, tmpM);
        tmpM.compose(tmpP.set(b.x + b.s * 0.3, y + b.s * 0.35, b.z), tmpQ, tmpS.set(b.s * 0.35, b.s * 0.45, b.s * 0.35));
        bush.setMatrixAt(i, tmpM);
      });
      rock.instanceMatrix.needsUpdate = lawn.instanceMatrix.needsUpdate = bush.instanceMatrix.needsUpdate = true;
    }
    // Ring pops: grow and come back.
    if (this.ringPop.size) {
      for (const [i, age] of this.ringPop) {
        const a = age + dt;
        const r = this.track.rings[i];
        const s = a < 0.35 ? 1 + a * 2.2 : a < 1.6 ? 0.0001 : Math.min(1, (a - 1.6) * 2);
        tmpM.copy(trackBasis(this.track, r.d)).setPosition(v3(worldAt(this.track, r.d, r.x, r.y))).multiply(new THREE.Matrix4().makeScale(s, s, s));
        this.rings.setMatrixAt(i, tmpM);
        if (a > 2.2) this.ringPop.delete(i); else this.ringPop.set(i, a);
      }
      this.rings.instanceMatrix.needsUpdate = true;
    }
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.me.dispose();
    this.other?.dispose();
    this.myTrail.dispose();
    this.otherTrail?.dispose();
    if (this.tag) { (this.tag.material as THREE.SpriteMaterial).map?.dispose(); this.tag.material.dispose(); }
    this.disposables.forEach((d) => d.dispose());
    this.renderer.dispose();
  }
}

/** A turntable preview of one drone, for the hangar. */
export class DronePreview {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(32, 1, 0.1, 50);
  private model: DroneModel | null = null;
  private time = 0;
  private reduced: boolean;
  constructor(canvas: HTMLCanvasElement, reducedMotion: boolean) {
    this.reduced = reducedMotion;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene.add(new THREE.HemisphereLight('#DDEFFF', '#3A2E25', 1.6));
    const key = new THREE.DirectionalLight('#FFFFFF', 2.2);
    key.position.set(3, 4, 5);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight('#9BD8FF', 1.2);
    rim.position.set(-4, 2, -4);
    this.scene.add(rim);
    this.camera.position.set(0, 1.05, 3.3);
    this.camera.lookAt(0, 0, 0);
  }
  show(droneId: string) {
    if (this.model) { this.scene.remove(this.model.group); this.model.dispose(); }
    this.model = buildDrone(DRONES.find((d) => d.id === droneId) ?? DRONES[0]);
    this.scene.add(this.model.group);
  }
  resize(w: number, h: number) {
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }
  frame(dt: number) {
    this.time += dt;
    if (this.model) {
      this.model.group.rotation.y = this.reduced ? 0.6 : this.time * 0.6;
      this.model.group.position.y = this.reduced ? 0 : Math.sin(this.time * 1.6) * 0.08;
      spinRotors(this.model, dt, 0.8);
    }
    this.renderer.render(this.scene, this.camera);
  }
  dispose() { this.model?.dispose(); this.renderer.dispose(); }
}
