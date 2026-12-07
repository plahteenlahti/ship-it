// The 3D board: a ring of wedge tiles around a dice arena, with a block tower
// growing in the middle. The pieces walk around the outside of the ring.
// It keeps its own small view model so events can be animated one by one,
// and `sync` snaps it to the server state afterwards.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { GROUPS, GROUP_TILES, MAX_LEVEL, N, PLAYER_STYLES, TILES } from '../game/board';
import { rentOf } from '../game/engine';
import type { Ev, GameState } from '../game/types';
import { ARENA_R, BASE_R, GAP, R_IN, R_OUT, SPAN, TRACK_R } from './layout';
import { makePiece } from './pieces';
import {
  DEEP,
  TEAL,
  arenaTexture,
  diceTextures,
  dotTexture,
  drawTileLabel,
  gradientTexture,
  groundShadow,
  makeTileLabel,
  nameTag,
  pinTexture,
  siteFace,
  siteTexture,
  type Fonts,
  type SiteRef,
} from './textures';

export type Sfx = 'dice' | 'hop' | 'coin' | 'pay' | 'buy' | 'build' | 'card' | 'whoosh' | 'snow' | 'win' | 'out';

/** follow: tracks whoever's turn it is. free: the player steers. top: straight down, then free. */
export type CameraMode = 'follow' | 'free' | 'top';

export interface SceneHooks {
  onSelect(tile: number | null): void;
  /** The player took over the camera by dragging. */
  onCamera(mode: CameraMode): void;
  /** Where a picture from Netlify (a site's screenshot, a profile picture) can be loaded from, or null. */
  shotUrl(shot: string | null): string | null;
  sfx(name: Sfx, n?: number): void;
  showCard(card: number, pid: string): Promise<void>;
}

const TILE_Y = 0.12;
const TILE_H = 0.44;
const TILE_TOP = TILE_Y + TILE_H;
/** Tiles nobody owns lie almost flush with the board. Buying one raises it. */
const FLAT_DROP = 0.4;
const PAD_R = R_IN + 0.92;
const ARENA_TOP = 0.24;
const DIE = 1.02;
const DICE_R = ARENA_R - 2.3;
const GROUND = -0.62;
/** Pieces are a little larger than life, so they read from across the board. */
const PIECE_SCALE = 1.4;
/** How high the pin floats above a piece. */
const PIN_Y = 2.45;
const UP = new THREE.Vector3(0, 1, 0);
const SIDE_IDLE = new THREE.Color('#e3dfd6');
const PALETTE = ['#ff3d9c', '#ff7542', '#fdcb65', '#bbee3c', '#10ddc4', '#01d4e5', '#4e49ff', '#c1b5ff'];

const angleOf = (i: number) => -Math.PI / 2 + i * SPAN;
const polar = (r: number, a: number, y = 0) => new THREE.Vector3(r * Math.cos(a), y, -r * Math.sin(a));
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const easeInOut = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
const easeOut = (k: number) => 1 - Math.pow(1 - k, 3);
const easeOutBack = (k: number) => 1 + 2.4 * Math.pow(k - 1, 3) + 1.4 * Math.pow(k - 1, 2);
const linear = (k: number) => k;

function wedgeGeometry(a: number): THREE.ExtrudeGeometry {
  const a0 = a - SPAN / 2 + GAP;
  const a1 = a + SPAN / 2 - GAP;
  const c = 0.16;
  const bevel = 0.05;
  const ro = R_OUT - bevel;
  const ri = R_IN + bevel;
  const P = (r: number, t: number) => new THREE.Vector2(r * Math.cos(t), r * Math.sin(t));
  const s = new THREE.Shape();
  const start = P(ro, a0 + c / ro);
  s.moveTo(start.x, start.y);
  s.absarc(0, 0, ro, a0 + c / ro, a1 - c / ro, false);
  let k = P(ro, a1);
  let e = P(ro - c, a1);
  s.quadraticCurveTo(k.x, k.y, e.x, e.y);
  e = P(ri + c, a1);
  s.lineTo(e.x, e.y);
  k = P(ri, a1);
  e = P(ri, a1 - c / ri);
  s.quadraticCurveTo(k.x, k.y, e.x, e.y);
  s.absarc(0, 0, ri, a1 - c / ri, a0 + c / ri, true);
  k = P(ri, a0);
  e = P(ri + c, a0);
  s.quadraticCurveTo(k.x, k.y, e.x, e.y);
  e = P(ro - c, a0);
  s.lineTo(e.x, e.y);
  k = P(ro, a0);
  s.quadraticCurveTo(k.x, k.y, start.x, start.y);

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: TILE_H - bevel * 2,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 3,
    curveSegments: 10,
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, TILE_Y + bevel, 0);
  // Wrap the label canvas onto the wedge: u follows the arc, v runs from the outer edge inwards.
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let v = 0; v < pos.count; v++) {
    const x = pos.getX(v);
    const z = pos.getZ(v);
    const da = wrap(Math.atan2(-z, x) - a);
    uv.setXY(v, 0.5 + da / (a1 - a0), (R_OUT - Math.hypot(x, z)) / (R_OUT - R_IN));
  }
  uv.needsUpdate = true;
  return geo;
}

/** Where each block of the centre tower goes: rings that step inwards as they rise. */
function towerSlots(): { pos: THREE.Vector3; rot: number }[] {
  const slots: { pos: THREE.Vector3; rot: number }[] = [];
  [3.6, 3.15, 2.7, 2.25, 1.8, 1.35].forEach((r, k) => {
    const n = Math.floor((Math.PI * 2 * r) / 1.6);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + (k % 2 ? Math.PI / n : 0);
      slots.push({ pos: polar(r, a, ARENA_TOP + 0.33 + k * 0.66), rot: a + Math.PI / 2 });
    }
  });
  return slots;
}

interface TileView {
  group: THREE.Group;
  mesh: THREE.Mesh;
  side: THREE.MeshStandardMaterial;
  label: { canvas: HTMLCanvasElement; texture: THREE.CanvasTexture };
  pad: THREE.Group;
  blocks: THREE.Mesh[];
  spark: THREE.Mesh | null;
  bump: number;
  lift: number;
  baseY: number;
  flip: boolean;
  tag: THREE.Sprite | null;
  face: THREE.Material | null;
}

interface TokenView {
  id: string;
  /** Colour, piece, name and picture. When any of them changes the piece is rebuilt. */
  look: string;
  group: THREE.Group;
  pin: THREE.Sprite;
  tile: number;
  hop: number;
  spin: number;
  busy: boolean;
  target: THREE.Vector3;
  gone: boolean;
}

interface Tween {
  start: number;
  dur: number;
  fn: (k: number) => void;
  resolve: () => void;
}

export class BoardScene {
  fast = false;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(36, 1, 0.5, 500);
  private controls: OrbitControls;
  private root = new THREE.Group();
  private tiles: TileView[] = [];
  private tokens = new Map<string, TokenView>();
  private order: string[] = [];
  private styles = new Map<string, number>();
  private owners: (string | null)[] = TILES.map(() => null);
  private levels: number[] = TILES.map(() => 0);
  private sites: (SiteRef | null)[] = TILES.map(() => null);
  private dice: THREE.Mesh[] = [];
  private tweens = new Set<Tween>();
  private raf = 0;
  private last = 0;
  private now = 0;
  private time = 0;
  private selected: number | null = null;
  private hover: number | null = null;
  private activeId: string | null = null;
  private marker = new THREE.Group();
  private lights!: THREE.InstancedMesh;
  private lightColors: THREE.Color[] = [];
  private snow!: THREE.Points;
  private spinners: THREE.Object3D[] = [];
  private gifts = new Map<number, THREE.Object3D>();
  private confetti!: THREE.InstancedMesh;
  private bits: { p: THREE.Vector3; v: THREE.Vector3; r: THREE.Vector3; life: number }[] = [];
  private bitCursor = 0;
  private mode: 'attract' | 'play' | 'ended' = 'attract';
  private userMoved = false;
  private flying = false;
  private lift = 1; // menus on small screens: picture slid up, clear of the menu card
  private liftGoal = 1;
  private home = { dist: 40, polar: 0.86, target: new THREE.Vector3(0, 0, 0) };
  private camMode: CameraMode = 'follow';
  /**
   * The follow camera. It always stands outside the ring, on the side of the player
   * whose turn it is, and looks in towards the middle.
   * zoom: -1 far away, 0 the whole board, 1 right behind the piece.
   */
  private follow = {
    az: 0,
    zoom: 0,
    zoomNow: 0,
    swing: null as { from: number; to: number | null; t0: number; dur: number; lift: number } | null,
    blend: null as { pos: THREE.Vector3; target: THREE.Vector3; az: number; t0: number; dur: number } | null,
  };
  private rigPos = new THREE.Vector3();
  private rigTarget = new THREE.Vector3();
  private rigTmp = new THREE.Vector3();
  private calm = false; // the player asked for less motion
  private pointers = new Map<number, { x: number; y: number }>();
  private pinch: { d0: number; z0: number } | null = null;
  private zoomSave: ReturnType<typeof setTimeout> | null = null;
  private party: ReturnType<typeof setInterval> | null = null;
  private ro: ResizeObserver;
  private small: boolean;
  private disposed = false;
  private raycaster = new THREE.Raycaster();
  private down: { x: number; y: number } | null = null;
  private blockGeos: RoundedBoxGeometry[] = [];
  private blockMats = new Map<string, THREE.Material[]>();
  private gemGeo = new THREE.OctahedronGeometry(0.13);
  private coinMat = new THREE.MeshStandardMaterial({ color: '#fbb13d', roughness: 0.25, metalness: 0.6 });
  // Centre tower: one block for every site level anyone has built.
  private slots = towerSlots();
  private towerGeo = new RoundedBoxGeometry(1.5, 0.62, 0.86, 3, 0.07);
  private tower: { tile: number; mesh: THREE.Mesh | null }[] = [];
  private ghost!: THREE.Mesh;
  constructor(
    private host: HTMLElement,
    private overlay: HTMLElement,
    private fonts: Fonts,
    private hooks: SceneHooks,
  ) {
    this.small = Math.min(window.innerWidth, window.innerHeight) < 620;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setClearColor(0x000000, 0);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1;
    this.renderer = renderer;
    renderer.domElement.setAttribute('aria-label', 'Game board');
    host.appendChild(renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.16;
    pmrem.dispose();
    this.scene.add(this.root);

    // These go on before the orbit controls so they can keep an event to themselves:
    // the wheel and a two-finger pinch zoom the follow camera without ending the follow.
    const dom = renderer.domElement;
    dom.addEventListener('wheel', this.onWheel, { passive: false });
    dom.addEventListener('pointerdown', this.onDown);

    this.controls = new OrbitControls(this.camera, dom);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.enablePan = false;
    this.controls.rotateSpeed = 0.55;
    this.controls.zoomSpeed = 0.7;
    this.controls.minDistance = 9;
    this.controls.maxDistance = 110;
    this.controls.minPolarAngle = 0.01;
    this.controls.maxPolarAngle = 1.32;
    this.controls.autoRotate = true;
    this.controls.autoRotateSpeed = 0.55;
    this.controls.addEventListener('start', () => {
      if (!this.flying) this.userMoved = true;
    });

    this.buildLights();
    this.buildBase();
    this.buildTiles();
    this.buildDice();
    this.buildMarker();
    this.buildSnow();
    this.buildConfetti();
    this.calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    try {
      const saved = localStorage.getItem('shipit:zoom');
      const z = saved === null ? 0 : Number(saved);
      if (Number.isFinite(z)) this.follow.zoom = this.follow.zoomNow = Math.min(1, Math.max(-1, z));
    } catch {}

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();
    this.applyHome(1.25, 0.5);

    dom.addEventListener('pointerup', this.onUp);
    dom.addEventListener('pointercancel', this.onUp);
    dom.addEventListener('pointermove', this.onMove);
    dom.addEventListener('pointerleave', this.onLeave);

    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  // ---------- construction ----------

  private buildLights() {
    this.scene.add(new THREE.HemisphereLight('#ffffff', '#f0e6dc', 0.24));
    const sun = new THREE.DirectionalLight('#fff6ea', 2.7);
    sun.position.set(-14, 28, 16);
    sun.castShadow = true;
    sun.shadow.mapSize.set(this.small ? 1024 : 2048, this.small ? 1024 : 2048);
    const cam = sun.shadow.camera;
    cam.left = -26;
    cam.right = 26;
    cam.top = 26;
    cam.bottom = -26;
    cam.near = 2;
    cam.far = 80;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.03;
    sun.shadow.radius = 4;
    this.scene.add(sun);
    const rim = new THREE.DirectionalLight('#ff9fc3', 0.45);
    rim.position.set(16, 9, -14);
    this.scene.add(rim);
    const fill = new THREE.DirectionalLight('#8ae7f1', 0.3);
    fill.position.set(-8, 6, -18);
    this.scene.add(fill);
  }

  private buildBase() {
    const profile = [
      [0, GROUND], [BASE_R - 0.33, GROUND], [BASE_R - 0.06, -0.48], [BASE_R, -0.14], [BASE_R - 0.14, 0], [0, 0],
    ].map(([x, y]) => new THREE.Vector2(x, y));
    const base = new THREE.Mesh(
      new THREE.LatheGeometry(profile, 128),
      new THREE.MeshStandardMaterial({ color: DEEP, roughness: 0.42, metalness: 0.1 }),
    );
    base.receiveShadow = true;
    base.castShadow = true;
    this.root.add(base);

    const plinth = new THREE.Mesh(
      new THREE.CylinderGeometry(ARENA_R + 0.2, ARENA_R + 0.34, ARENA_TOP, 96),
      new THREE.MeshStandardMaterial({ color: '#f3f1ea', roughness: 0.5 }),
    );
    plinth.position.y = ARENA_TOP / 2;
    plinth.receiveShadow = true;
    plinth.castShadow = true;
    this.root.add(plinth);

    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(ARENA_R, 96),
      new THREE.MeshStandardMaterial({ map: arenaTexture(), roughness: 0.7 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = ARENA_TOP + 0.004;
    floor.receiveShadow = true;
    this.root.add(floor);

    const rail = new THREE.Mesh(
      new THREE.TorusGeometry(ARENA_R + 0.05, 0.17, 18, 128),
      new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.3 }),
    );
    rail.rotation.x = Math.PI / 2;
    rail.position.y = ARENA_TOP + 0.08;
    rail.castShadow = true;
    this.root.add(rail);

    const pool = new THREE.Mesh(
      new THREE.PlaneGeometry(BASE_R * 2.85, BASE_R * 2.85),
      new THREE.MeshBasicMaterial({ map: groundShadow(), transparent: true, depthWrite: false, toneMapped: false }),
    );
    pool.rotation.x = -Math.PI / 2;
    pool.position.y = GROUND - 0.04;
    pool.renderOrder = -1;
    this.root.add(pool);

    // The path the pieces walk on, just outside the tiles.
    const track = new THREE.Mesh(
      new THREE.RingGeometry(TRACK_R - 1.12, TRACK_R + 1.12, 128),
      new THREE.MeshStandardMaterial({ color: '#134543', roughness: 0.62 }),
    );
    track.rotation.x = -Math.PI / 2;
    track.position.y = 0.006;
    track.receiveShadow = true;
    this.root.add(track);

    // String lights around the rim.
    const count = 72;
    const ringR = BASE_R - 0.42;
    const bulbs = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.15, 14, 10),
      new THREE.MeshBasicMaterial({ toneMapped: false }),
      count,
    );
    const m = new THREE.Matrix4();
    for (let i = 0; i < count; i++) {
      const p = polar(ringR, (i / count) * Math.PI * 2, 0.13);
      m.makeTranslation(p.x, p.y, p.z);
      bulbs.setMatrixAt(i, m);
      this.lightColors.push(new THREE.Color(PALETTE[i % PALETTE.length]));
      bulbs.setColorAt(i, this.lightColors[i]);
    }
    this.lights = bulbs;
    this.root.add(bulbs);
    const wire = new THREE.Mesh(
      new THREE.TorusGeometry(ringR, 0.025, 6, 180),
      new THREE.MeshBasicMaterial({ color: '#06393a' }),
    );
    wire.rotation.x = Math.PI / 2;
    wire.position.y = 0.06;
    this.root.add(wire);

    // A faint outline of where the next tower block will go.
    this.ghost = new THREE.Mesh(
      this.towerGeo,
      new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.35, depthWrite: false }),
    );
    this.root.add(this.ghost);
    this.placeGhost();
  }

  private buildTiles() {
    for (let i = 0; i < N; i++) {
      const a = angleOf(i);
      const group = new THREE.Group();
      group.position.y = -FLAT_DROP;
      const label = makeTileLabel(i, this.fonts, this.small);
      label.texture.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
      const top = new THREE.MeshStandardMaterial({ map: label.texture, roughness: 0.66 });
      const side = new THREE.MeshStandardMaterial({ color: SIDE_IDLE.clone(), roughness: 0.5 });
      const mesh = new THREE.Mesh(wedgeGeometry(a), [top, side]);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.tile = i;
      group.add(mesh);
      const pad = new THREE.Group();
      pad.position.copy(polar(PAD_R, a, TILE_TOP));
      pad.rotation.y = a + Math.PI / 2;
      group.add(pad);
      this.root.add(group);
      this.tiles.push({
        group, mesh, side, label, pad, blocks: [], spark: null, bump: 0, lift: 0, baseY: -FLAT_DROP, flip: false, tag: null, face: null,
      });
      const prop = this.makeProp(i);
      if (prop) pad.add(prop);
    }
  }

  private std(color: string, roughness = 0.45, extra: THREE.MeshStandardMaterialParameters = {}) {
    return new THREE.MeshStandardMaterial({ color, roughness, ...extra });
  }

  private part(geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0) {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    return mesh;
  }

  /** Small props that sit on the special tiles. */
  private makeProp(i: number): THREE.Object3D | null {
    const kind = TILES[i].kind;
    const g = new THREE.Group();
    if (kind === 'gift') {
      const looks = [['#ff3d9c', '#fdcb65'], ['#4e49ff', '#bbee3c'], ['#10ddc4', '#ff7542'], ['#f84747', '#ffffff']];
      const [box, ribbon] = looks[this.gifts.size % looks.length];
      const boxMat = this.std(box, 0.4);
      const ribMat = this.std(ribbon, 0.35);
      g.add(this.part(new RoundedBoxGeometry(0.92, 0.66, 0.92, 3, 0.06), boxMat, 0, 0.33, 0));
      g.add(this.part(new THREE.BoxGeometry(0.2, 0.67, 0.94), ribMat, 0, 0.33, 0));
      g.add(this.part(new THREE.BoxGeometry(0.94, 0.67, 0.2), ribMat, 0, 0.33, 0));
      const lid = new THREE.Group();
      lid.add(this.part(new RoundedBoxGeometry(1.02, 0.2, 1.02, 3, 0.06), boxMat));
      lid.add(this.part(new THREE.BoxGeometry(0.22, 0.21, 1.04), ribMat));
      lid.add(this.part(new THREE.BoxGeometry(1.04, 0.21, 0.22), ribMat));
      const bowGeo = new THREE.TorusGeometry(0.15, 0.055, 10, 20);
      const b1 = this.part(bowGeo, ribMat, -0.15, 0.2, 0);
      b1.rotation.set(0, 0, 0.5);
      const b2 = this.part(bowGeo, ribMat, 0.15, 0.2, 0);
      b2.rotation.set(0, 0, -0.5);
      lid.add(b1, b2);
      lid.position.y = 0.75;
      lid.name = 'lid';
      g.add(lid);
      g.userData.bob = Math.random() * 6;
      this.gifts.set(i, g);
    } else if (kind === 'edge') {
      const glow = new THREE.MeshStandardMaterial({ color: TEAL, emissive: TEAL, emissiveIntensity: 0.9, roughness: 0.3 });
      g.add(this.part(new THREE.CylinderGeometry(0.42, 0.5, 0.16, 28), this.std(DEEP, 0.4), 0, 0.08, 0));
      g.add(this.part(new THREE.TorusGeometry(0.62, 0.1, 14, 48), glow, 0, 0.92, 0));
      const disc = new THREE.Mesh(
        new THREE.CircleGeometry(0.54, 40),
        new THREE.MeshBasicMaterial({ color: '#a7fffd', transparent: true, opacity: 0.45, side: THREE.DoubleSide, toneMapped: false }),
      );
      disc.position.y = 0.92;
      g.add(disc);
      const core = this.part(new THREE.OctahedronGeometry(0.2), this.std('#ffffff', 0.2, { emissive: '#ffffff', emissiveIntensity: 0.4 }), 0, 0.92, 0);
      g.add(core);
      this.spinners.push(core);
    } else if (kind === 'start') {
      g.add(this.part(new THREE.CylinderGeometry(0.62, 0.7, 0.14, 32), this.std(DEEP, 0.4), 0, 0.07, 0));
      const rocket = new THREE.Group();
      rocket.add(this.part(new THREE.CapsuleGeometry(0.25, 0.55, 8, 20), this.std('#ffffff', 0.3), 0, 0.72, 0));
      rocket.add(this.part(new THREE.ConeGeometry(0.25, 0.42, 20), this.std('#ff3d9c', 0.35), 0, 1.36, 0));
      rocket.add(this.part(new THREE.SphereGeometry(0.11, 16, 12), this.std(TEAL, 0.2), 0, 0.86, 0.22));
      for (let f = 0; f < 3; f++) {
        const fin = this.part(new THREE.BoxGeometry(0.06, 0.34, 0.3), this.std('#ff7542', 0.4));
        const fa = (f / 3) * Math.PI * 2 + 0.5;
        fin.position.set(Math.sin(fa) * 0.3, 0.38, Math.cos(fa) * 0.3);
        fin.rotation.y = fa;
        rocket.add(fin);
      }
      rocket.rotation.z = -0.14;
      g.add(rocket);
    } else if (kind === 'santa') {
      const hat = new THREE.Group();
      hat.add(this.part(new THREE.ConeGeometry(0.46, 0.92, 28), this.std('#f84747', 0.55), 0, 0.6, 0));
      hat.add(this.part(new THREE.TorusGeometry(0.44, 0.14, 12, 32), this.std('#ffffff', 0.9), 0, 0.16, 0));
      hat.children[1].rotation.x = Math.PI / 2;
      hat.add(this.part(new THREE.SphereGeometry(0.15, 16, 12), this.std('#ffffff', 0.9), 0, 1.08, 0));
      hat.rotation.z = 0.16;
      g.add(hat);
    } else if (kind === 'bill') {
      const gold = this.std('#fbb13d', 0.28, { metalness: 0.65 });
      const coin = new THREE.CylinderGeometry(0.36, 0.36, 0.09, 28);
      for (let c = 0; c < 4; c++) g.add(this.part(coin, gold, Math.sin(c * 2.1) * 0.05, 0.05 + c * 0.1, Math.cos(c * 1.7) * 0.05));
      const leaning = this.part(coin, gold, 0.5, 0.26, 0.1);
      leaning.rotation.z = 1.15;
      g.add(leaning);
    } else if (kind === 'cocoa') {
      g.add(this.part(new THREE.CylinderGeometry(0.4, 0.34, 0.62, 28), this.std('#ff7542', 0.4), 0, 0.31, 0));
      g.add(this.part(new THREE.CylinderGeometry(0.34, 0.34, 0.02, 28), this.std('#5c381a', 0.7), 0, 0.625, 0));
      g.add(this.part(new THREE.TorusGeometry(0.19, 0.06, 10, 24), this.std('#ff7542', 0.4), 0.42, 0.32, 0));
      const mallow = new RoundedBoxGeometry(0.14, 0.11, 0.14, 2, 0.03);
      const white = this.std('#ffffff', 0.8);
      g.add(this.part(mallow, white, -0.1, 0.67, 0.06), this.part(mallow, white, 0.11, 0.67, -0.04), this.part(mallow, white, 0.02, 0.67, 0.16));
    } else if (kind === 'snow') {
      const white = this.std('#ffffff', 0.85);
      g.add(this.part(new THREE.SphereGeometry(0.44, 24, 18), white, 0, 0.38, 0));
      g.add(this.part(new THREE.SphereGeometry(0.31, 24, 18), white, 0, 0.98, 0));
      g.add(this.part(new THREE.SphereGeometry(0.21, 20, 16), white, 0, 1.42, 0));
      const nose = this.part(new THREE.ConeGeometry(0.05, 0.22, 10), this.std('#ff7542'), 0, 1.42, 0.28);
      nose.rotation.x = Math.PI / 2;
      g.add(nose);
      const dark = this.std(DEEP);
      g.add(this.part(new THREE.SphereGeometry(0.03, 8, 8), dark, -0.08, 1.49, 0.185), this.part(new THREE.SphereGeometry(0.03, 8, 8), dark, 0.08, 1.49, 0.185));
      const scarf = this.part(new THREE.TorusGeometry(0.22, 0.07, 10, 24), this.std('#ff3d9c', 0.6), 0, 1.22, 0);
      scarf.rotation.x = Math.PI / 2;
      g.add(scarf);
    } else return null;
    return g;
  }

  private buildDice() {
    const tex = diceTextures();
    // BoxGeometry material order: +x, -x, +y, -y, +z, -z. Opposite faces sum to seven.
    const faces = [3, 4, 1, 6, 2, 5];
    const mats = faces.map((n) => new THREE.MeshStandardMaterial({ map: tex[n - 1], roughness: 0.28 }));
    const geo = new RoundedBoxGeometry(DIE, DIE, DIE, 5, 0.15);
    for (let i = 0; i < 2; i++) {
      const die = new THREE.Mesh(geo, mats);
      die.castShadow = true;
      die.position.copy(this.diceSpot(i));
      die.quaternion.copy(this.faceUp(1, i ? 0.5 : -0.3));
      this.root.add(die);
      this.dice.push(die);
    }
  }

  /** The dice land between the tower and whoever is rolling. */
  private diceSpot(i: number): THREE.Vector3 {
    const tk = this.activeId ? this.tokens.get(this.activeId) : undefined;
    const dir = tk ? new THREE.Vector3(tk.group.position.x, 0, tk.group.position.z).normalize() : new THREE.Vector3(0, 0, 1);
    const side = new THREE.Vector3(dir.z, 0, -dir.x);
    return dir.multiplyScalar(DICE_R).addScaledVector(side, i ? 0.8 : -0.8).setY(ARENA_TOP + DIE / 2);
  }

  private faceUp(value: number, yaw: number): THREE.Quaternion {
    const normals: Record<number, [number, number, number]> = {
      1: [0, 1, 0], 6: [0, -1, 0], 2: [0, 0, 1], 5: [0, 0, -1], 3: [1, 0, 0], 4: [-1, 0, 0],
    };
    const n = new THREE.Vector3(...normals[value]);
    const q = new THREE.Quaternion().setFromUnitVectors(n, new THREE.Vector3(0, 1, 0));
    return new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw).multiply(q);
  }

  private buildMarker() {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.6, 0.76, 48),
      new THREE.MeshBasicMaterial({ color: TEAL, transparent: true, opacity: 0.95, side: THREE.DoubleSide, toneMapped: false }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.02;
    this.marker.add(ring);
    this.marker.visible = false;
    this.root.add(this.marker);
  }

  private buildSnow() {
    const n = this.small ? 260 : 520;
    const posArr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const r = Math.sqrt(Math.random()) * 34;
      const a = Math.random() * Math.PI * 2;
      posArr[i * 3] = Math.cos(a) * r;
      posArr[i * 3 + 1] = Math.random() * 24;
      posArr[i * 3 + 2] = Math.sin(a) * r;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    this.snow = new THREE.Points(
      geo,
      new THREE.PointsMaterial({ map: dotTexture(), size: 0.3, transparent: true, opacity: 0.95, depthWrite: false, color: '#ffffff', toneMapped: false }),
    );
    this.snow.frustumCulled = false;
    this.root.add(this.snow);
  }

  private buildConfetti() {
    const count = 320;
    this.confetti = new THREE.InstancedMesh(
      new THREE.OctahedronGeometry(0.11),
      new THREE.MeshBasicMaterial({ toneMapped: false }),
      count,
    );
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < count; i++) {
      this.confetti.setMatrixAt(i, zero);
      this.confetti.setColorAt(i, new THREE.Color('#ffffff'));
      this.bits.push({ p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Vector3(), life: 0 });
    }
    this.confetti.frustumCulled = false;
    this.root.add(this.confetti);
  }

  // ---------- frame loop ----------

  private frame = (ms: number) => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.frame);
    const dt = Math.min(0.05, (ms - this.last) / 1000);
    this.last = ms;
    this.now = ms;
    this.time += dt;
    const t = this.time;

    for (const tw of this.tweens) {
      const k = Math.min(1, (ms - tw.start) / tw.dur);
      tw.fn(k);
      if (k >= 1) {
        this.tweens.delete(tw);
        tw.resolve();
      }
    }

    const ease = Math.min(1, dt * 14);
    this.tiles.forEach((tile, i) => {
      // Owned domains stand proud of the board. Everything else lies flat.
      tile.baseY += ((this.owners[i] ? 0 : -FLAT_DROP) - tile.baseY) * Math.min(1, dt * 6);
      const lift = (i === this.selected ? 0.22 : i === this.hover ? 0.1 : 0) + tile.bump;
      tile.lift += (lift - tile.lift) * ease;
      tile.group.position.y = tile.baseY + tile.lift;
      if (tile.spark) {
        tile.spark.rotation.y = t * 1.8;
        tile.spark.position.y = tile.spark.userData.y + Math.sin(t * 2.2 + i) * 0.08;
      }
    });

    const live = this.mode === 'play';
    for (const tk of this.tokens.values()) {
      const g = tk.group;
      if (!tk.busy) {
        g.position.x += (tk.target.x - g.position.x) * ease;
        g.position.z += (tk.target.z - g.position.z) * ease;
      }
      g.position.y = tk.hop;
      // Pieces look out from the board, towards whoever is watching their side.
      g.rotation.y = Math.atan2(g.position.x, g.position.z) + tk.spin;
      const mine = live && tk.id === this.activeId;
      tk.pin.visible = g.visible && this.mode !== 'attract';
      tk.pin.position.set(g.position.x, g.position.y + PIN_Y + (mine ? 0.2 + Math.sin(t * 3.2) * 0.1 : 0), g.position.z);
      // A pin is a label, so it should not grow huge when the camera comes close.
      const near = Math.min(1, Math.max(0.42, this.camera.position.distanceTo(tk.pin.position) / 36));
      const size = (mine ? 1.25 : 0.95) * near;
      tk.pin.scale.set(size * 0.8, size, 1);
      tk.pin.position.y -= (1 - near) * 0.5;
    }

    const active = this.activeId ? this.tokens.get(this.activeId) : undefined;
    this.marker.visible = !!active && !active.gone && live;
    if (active) {
      this.marker.position.set(active.group.position.x, 0, active.group.position.z);
      this.marker.children[0].scale.setScalar(1 + Math.sin(t * 4.5) * 0.09);
    }

    (this.ghost.material as THREE.MeshBasicMaterial).opacity = 0.2 + Math.sin(t * 2.6) * 0.12;

    for (const [, gift] of this.gifts) gift.position.y = Math.sin(t * 1.6 + gift.userData.bob) * 0.03 + 0.03;
    for (const s of this.spinners) {
      s.rotation.y = t * 2.4;
      s.rotation.x = t * 1.3;
    }

    const c = new THREE.Color();
    for (let i = 0; i < this.lightColors.length; i++) {
      const pulse = 0.62 + 0.38 * Math.sin(t * 2.2 + i * 2.4);
      this.lights.setColorAt(i, c.copy(this.lightColors[i]).multiplyScalar(pulse));
    }
    if (this.lights.instanceColor) this.lights.instanceColor.needsUpdate = true;

    const sp = this.snow.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < sp.count; i++) {
      let y = sp.getY(i) - dt * (0.9 + (i % 5) * 0.16);
      if (y < -0.5) y = 24;
      sp.setY(i, y);
      sp.setX(i, sp.getX(i) + Math.sin(t * 0.6 + i) * dt * 0.25);
    }
    sp.needsUpdate = true;

    if (Math.abs(this.liftGoal - this.lift) > 0.001) {
      this.lift += (this.liftGoal - this.lift) * Math.min(1, dt * 3);
      this.applyLift();
    }

    this.updateConfetti(dt);
    if (this.following()) this.updateFollow(dt);
    else {
      // The free and top views always turn around the middle of the board.
      if (this.mode !== 'attract' && !this.flying) this.controls.target.lerp(this.home.target, Math.min(1, dt * 5));
      this.controls.update();
    }
    this.updateFlips();
    this.renderer.render(this.scene, this.camera);
  };

  private instant() {
    return this.fast || document.hidden || this.disposed;
  }

  private tween(dur: number, fn: (k: number) => void, ease: (k: number) => number = easeInOut): Promise<void> {
    if (this.instant()) {
      fn(1);
      return Promise.resolve();
    }
    return new Promise((resolve) => this.tweens.add({ start: this.now, dur, fn: (k) => fn(ease(k)), resolve }));
  }

  private wait(ms: number): Promise<void> {
    if (this.instant()) return Promise.resolve();
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  // ---------- camera ----------

  private resize() {
    const w = this.host.clientWidth || 1;
    const h = this.host.clientHeight || 1;
    this.renderer.setSize(w, h);
    const portrait = w < h * 0.9;
    this.camera.aspect = w / h;
    this.camera.fov = portrait ? 46 : 36;
    this.camera.updateProjectionMatrix();
    const tan = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const R = BASE_R + 1;
    this.home.polar = portrait ? 0.6 : 0.86;
    const dH = R / (tan * this.camera.aspect * (portrait ? 0.98 : 0.9));
    const dV = (R * (Math.cos(this.home.polar) + 0.16)) / (tan * 0.8);
    this.home.dist = Math.max(dH, dV);
    this.applyLift();
    if (!this.userMoved && !this.flying) this.applyHome(this.mode === 'attract' ? 1.25 : 1, this.mode === 'attract' ? 0.5 : 0);
  }

  /**
   * The board stays in the middle of the screen. The one exception: on a narrow
   * screen a menu card covers the lower half, so the picture slides up above it.
   */
  private applyLift() {
    const w = this.host.clientWidth || 1;
    const h = this.host.clientHeight || 1;
    const y = w > 860 ? 0 : h * 0.26 * this.lift;
    if (y < 1) return this.camera.clearViewOffset();
    this.camera.setViewOffset(w, h, 0, y, w, h);
  }

  private following() {
    return this.camMode === 'follow' && this.mode === 'play' && !this.flying;
  }

  /** Start following from wherever the camera is now, so the hand-over is smooth. */
  private startFollow() {
    const f = this.follow;
    f.az = Math.atan2(this.camera.position.x, this.camera.position.z);
    f.blend = { pos: this.camera.position.clone(), target: this.controls.target.clone(), az: f.az, t0: this.now, dur: 900 };
    f.swing = null;
    this.startSwing();
  }

  /**
   * Sweep round the outside of the board to the side of the player whose turn it is.
   * `to` fixes where the sweep ends, for a piece that is about to fly across the board.
   */
  private startSwing(to: number | null = null) {
    const f = this.follow;
    const tk = this.activeId ? this.tokens.get(this.activeId) : undefined;
    if (!tk || tk.gone) return;
    const goal = to ?? Math.atan2(tk.group.position.x, tk.group.position.z);
    const delta = Math.abs(wrap(goal - f.az));
    if (delta < 0.06) return;
    // A longer way round takes longer, and the camera pulls back further on the way.
    f.swing = { from: f.az, to, t0: this.now, dur: 800 + 700 * (delta / Math.PI), lift: this.calm ? 0 : Math.min(1, delta / 1.4) };
  }

  private setActive(id: string | null) {
    if (id === this.activeId) return;
    this.activeId = id;
    if (id && this.following()) this.startSwing();
  }

  private updateFollow(dt: number) {
    const f = this.follow;
    const tk = this.activeId ? this.tokens.get(this.activeId) : undefined;
    let lift = 0;
    if (tk && !tk.gone) {
      const at = Math.atan2(tk.group.position.x, tk.group.position.z);
      if (f.swing) {
        const k = Math.min(1, (this.now - f.swing.t0) / f.swing.dur);
        f.az = f.swing.from + wrap((f.swing.to ?? at) - f.swing.from) * easeInOut(k);
        lift = Math.sin(Math.PI * k) * f.swing.lift;
        if (k >= 1) f.swing = null;
      } else if (!tk.busy || tk.spin === 0) {
        // Walk round with the piece as it moves along the rim.
        f.az += wrap(at - f.az) * Math.min(1, dt * 3.2);
      }
    }
    f.zoomNow += (f.zoom - f.zoomNow) * Math.min(1, dt * 7);
    const z = f.zoomNow;
    const portrait = this.camera.aspect < 0.9;
    // near 0: the whole board, seen from this side. near 1: right behind the piece.
    // A sweep to another player pulls back and up on the way, then settles again.
    const near = Math.max(0, z) * (1 - 0.4 * lift);
    const c = near * near * (3 - 2 * near);
    const wide = this.home.dist * (z < 0 ? 1 - z * 0.45 : 1);
    const dist = lerp(wide, portrait ? 13 : 10.5, c) * (1 + 0.07 * lift);
    const tilt = lerp(this.home.polar, portrait ? 0.92 : 1.04, c) - 0.1 * lift * (1 - c * 0.5);
    // What it looks at slides out to the piece faster than the camera closes in,
    // so the piece stays clear of the action bar at the bottom of the screen.
    const focus = (TRACK_R - 1.6) * (1 - (1 - c) * (1 - c));
    const target = this.rigTarget.set(Math.sin(f.az) * focus, 0.5 * c, Math.cos(f.az) * focus);
    // The camera is always further out than what it looks at, so it never ends up inside the ring.
    const pos = this.rigPos
      .set(Math.sin(tilt) * Math.sin(f.az), Math.cos(tilt), Math.sin(tilt) * Math.cos(f.az))
      .multiplyScalar(dist)
      .add(target);
    if (f.blend) {
      // Coming from another view: carry that view round with us and ease out of it.
      const e = easeInOut(Math.min(1, (this.now - f.blend.t0) / f.blend.dur));
      const turn = f.az - f.blend.az;
      const from = this.rigTmp.copy(f.blend.pos).applyAxisAngle(UP, turn);
      pos.sub(from).multiplyScalar(e).add(from);
      from.copy(f.blend.target).applyAxisAngle(UP, turn);
      target.sub(from).multiplyScalar(e).add(from);
      if (e >= 1) f.blend = null;
    }
    this.camera.position.copy(pos);
    this.camera.lookAt(target);
    this.controls.target.copy(target);
  }

  private setZoom(z: number) {
    this.follow.zoom = Math.min(1, Math.max(-1, z));
    if (this.zoomSave) clearTimeout(this.zoomSave);
    this.zoomSave = setTimeout(() => {
      try {
        localStorage.setItem('shipit:zoom', this.follow.zoom.toFixed(2));
      } catch {}
    }, 600);
  }

  setCamera(mode: CameraMode) {
    const was = this.camMode;
    this.camMode = mode;
    if (this.mode === 'attract') return;
    if (mode === 'follow' && was !== 'follow') this.startFollow();
    if (mode === 'top') this.flyTo(0.02, this.topDistance());
  }

  private topDistance() {
    const tan = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    // A little spare room so the toolbar and the action bar do not cover the rim.
    return ((BASE_R + 0.6) * 1.16) / (tan * Math.min(1, this.camera.aspect));
  }

  /** Glide to a tilt and distance around the centre, keeping the current heading. */
  private flyTo(polarAngle: number, dist: number, dur = 900) {
    const offset = this.camera.position.clone().sub(this.controls.target);
    const from = new THREE.Spherical().setFromVector3(offset);
    const fromTarget = this.controls.target.clone();
    const sph = new THREE.Spherical();
    this.flying = true;
    void this.tween(dur, (k) => {
      sph.set(lerp(from.radius, dist, k), lerp(from.phi, polarAngle, k), from.theta);
      this.controls.target.lerpVectors(fromTarget, this.home.target, k);
      this.camera.position.setFromSpherical(sph).add(this.controls.target);
      this.camera.lookAt(this.controls.target);
    }).then(() => {
      this.flying = false;
    });
  }

  /** Turn each tile's lettering to face the camera once it is on the far side of the board. */
  private updateFlips() {
    const cam = this.camera.position;
    const az = Math.atan2(cam.x, cam.z);
    for (let i = 0; i < N; i++) {
      const a = angleOf(i);
      const facing = Math.cos(Math.atan2(Math.cos(a), -Math.sin(a)) - az);
      const tile = this.tiles[i];
      const flip = tile.flip ? facing < 0.14 : facing < -0.14;
      if (flip !== tile.flip) {
        tile.flip = flip;
        this.refreshTile(i);
      }
    }
  }

  private onWheel = (e: WheelEvent) => {
    if (!this.following()) return;
    // While following, the wheel only zooms. It does not hand the camera to the player.
    e.preventDefault();
    e.stopImmediatePropagation();
    const dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
    // A pinch on a trackpad arrives as a wheel event with the control key set.
    const step = e.ctrlKey ? dy * 0.012 : Math.sign(dy) * Math.min(0.16, Math.abs(dy) * 0.0022);
    this.setZoom(this.follow.zoom - step);
  };

  private applyHome(distScale: number, azimuth: number) {
    const d = this.home.dist * distScale;
    const p = this.home.polar;
    this.controls.target.copy(this.home.target);
    this.camera.position.set(d * Math.sin(p) * Math.sin(azimuth), d * Math.cos(p), d * Math.sin(p) * Math.cos(azimuth));
    this.camera.lookAt(this.home.target);
  }

  /** Sweep the camera to the playing view. */
  flyHome(dur = 2200) {
    const offset = this.camera.position.clone().sub(this.controls.target);
    const from = new THREE.Spherical().setFromVector3(offset);
    const fromTarget = this.controls.target.clone();
    const dTheta = wrap(-from.theta);
    this.flying = true;
    this.userMoved = false;
    this.controls.enabled = false;
    const s = new THREE.Spherical();
    void this.tween(dur, (k) => {
      s.set(lerp(from.radius, this.home.dist, k), lerp(from.phi, this.home.polar, k), from.theta + dTheta * k);
      this.controls.target.lerpVectors(fromTarget, this.home.target, k);
      this.camera.position.setFromSpherical(s).add(this.controls.target);
      this.camera.lookAt(this.controls.target);
    }).then(() => {
      this.flying = false;
      this.controls.enabled = true;
    });
  }

  /** attract: behind a menu. play: the game view. ended: the results are showing. */
  setMode(mode: 'attract' | 'play' | 'ended') {
    if (this.mode === mode) return;
    const was = this.mode;
    this.mode = mode;
    this.liftGoal = mode === 'attract' ? 1 : 0;
    if (mode !== 'ended') this.controls.autoRotate = mode === 'attract';
    if (mode !== 'attract' && was === 'attract') {
      if (this.camMode === 'follow') this.startFollow();
      else if (this.camMode === 'top') this.setCamera('top');
      else this.flyHome();
    }
    if (mode === 'attract') {
      this.userMoved = false;
      this.stopParty();
    }
  }

  // ---------- pointer ----------

  private ray(e: PointerEvent) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const v = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(v, this.camera);
    return this.raycaster.ray;
  }

  private pick(e: PointerEvent): number | null {
    this.ray(e);
    const hit = this.raycaster.intersectObjects(this.tiles.map((t) => t.mesh), false)[0];
    return hit ? (hit.object.userData.tile as number) : null;
  }

  private onDown = (e: PointerEvent) => {
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pointers.size === 2 && this.following()) {
      // Two fingers while following: pinch to zoom, and keep following.
      const [a, b] = [...this.pointers.values()];
      this.pinch = { d0: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)), z0: this.follow.zoom };
      this.down = null;
      e.stopImmediatePropagation();
      return;
    }
    this.down = { x: e.clientX, y: e.clientY };
  };

  private onUp = (e: PointerEvent) => {
    this.pointers.delete(e.pointerId);
    if (this.pinch) {
      if (this.pointers.size < 2) this.pinch = null;
      this.down = null;
      return;
    }
    if (!this.down || this.mode === 'attract') return;
    const moved = Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y);
    this.down = null;
    if (moved > 7) return;
    this.hooks.onSelect(this.pick(e));
  };

  private onMove = (e: PointerEvent) => {
    const at = this.pointers.get(e.pointerId);
    if (at) {
      at.x = e.clientX;
      at.y = e.clientY;
    }
    if (this.pinch) {
      if (this.pointers.size >= 2) {
        const [a, b] = [...this.pointers.values()];
        const d = Math.max(20, Math.hypot(a.x - b.x, a.y - b.y));
        this.setZoom(this.pinch.z0 + Math.log2(d / this.pinch.d0) * 0.85);
      }
      // The camera controls must not turn the pinch into a drag.
      e.stopPropagation();
      return;
    }
    if (this.down && e.buttons && this.mode !== 'attract' && this.camMode !== 'free' && !this.flying) {
      // A drag takes the camera over. Fingers wobble more than a mouse, so they get more slack.
      if (Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) > (e.pointerType === 'touch' ? 12 : 7)) {
        this.camMode = 'free';
        this.hooks.onCamera('free');
      }
    }
    if (e.pointerType !== 'mouse' || this.mode === 'attract' || e.buttons) return;
    this.hover = this.pick(e);
    this.renderer.domElement.style.cursor = this.hover === null ? '' : 'pointer';
  };

  private onLeave = () => {
    this.hover = null;
  };

  select(tile: number | null) {
    this.selected = tile;
  }

  // ---------- view model ----------

  private refreshTile(i: number) {
    const tile = this.tiles[i];
    if (TILES[i].kind !== 'domain') {
      drawTileLabel(tile.label.canvas, i, { owner: null, level: 0, rent: 0, flip: tile.flip, site: null }, this.fonts);
      tile.label.texture.needsUpdate = true;
      return;
    }
    const owner = this.owners[i];
    const style = owner ? PLAYER_STYLES[this.styles.get(owner) ?? 0] : null;
    drawTileLabel(
      tile.label.canvas,
      i,
      {
        owner: style,
        level: this.levels[i],
        rent: rentOf({ owners: this.owners, levels: this.levels }, i),
        flip: tile.flip,
        site: this.sites[i],
      },
      this.fonts,
    );
    tile.label.texture.needsUpdate = true;
    tile.side.color.set(style ? style.color : SIDE_IDLE);
  }

  private refreshGroupOf(i: number) {
    const g = TILES[i].group;
    if (g === undefined) return;
    GROUP_TILES[g].forEach((t) => this.refreshTile(t));
  }

  private blockParts(group: number, level: number) {
    const k = level - 1;
    if (!this.blockGeos[k]) this.blockGeos[k] = new RoundedBoxGeometry(1.24 - 0.13 * k, 0.58, 1.0 - 0.1 * k, 3, 0.07);
    const key = `${group}-${level}`;
    let mats = this.blockMats.get(key);
    if (!mats) {
      const g = GROUPS[group];
      const face = new THREE.MeshStandardMaterial({ map: siteTexture(group, level), roughness: 0.42 });
      const body = new THREE.MeshStandardMaterial({ map: gradientTexture(g.color, g.to), roughness: 0.42 });
      mats = [body, body, body, body, face, face];
      this.blockMats.set(key, mats);
    }
    return { geo: this.blockGeos[k], mats };
  }

  private setLevel(i: number, level: number, animate: boolean) {
    const tile = this.tiles[i];
    const group = TILES[i].group;
    if (group === undefined) return;
    this.levels[i] = level;
    while (tile.blocks.length > level) tile.pad.remove(tile.blocks.pop()!);
    while (tile.blocks.length < level) {
      const k = tile.blocks.length;
      const { geo, mats } = this.blockParts(group, k + 1);
      const mesh = new THREE.Mesh(geo, mats);
      const y = 0.29 + k * 0.58;
      mesh.position.set([0, 0.1, -0.08, 0.05][k], y, 0);
      mesh.rotation.y = [0, 0.16, -0.12, 0.07][k];
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      tile.pad.add(mesh);
      tile.blocks.push(mesh);
      if (animate) {
        mesh.scale.setScalar(0.01);
        void this.tween(520, (q) => {
          mesh.position.y = y + (1 - q) * 2.6;
          mesh.scale.setScalar(Math.max(0.01, Math.min(1, q * 1.6)));
        }, easeOutBack);
      }
    }
    if (level >= MAX_LEVEL && !tile.spark) {
      const spark = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.2),
        new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: TEAL, emissiveIntensity: 0.9, roughness: 0.2 }),
      );
      spark.userData.y = 0.58 * MAX_LEVEL + 0.42;
      spark.position.y = spark.userData.y;
      spark.castShadow = true;
      tile.pad.add(spark);
      tile.spark = spark;
    } else if (level < MAX_LEVEL && tile.spark) {
      tile.pad.remove(tile.spark);
      tile.spark = null;
    }
    this.dressSite(i);
    this.refreshTile(i);
  }

  /** Show the real site deployed on a tile: its screenshot on the top block and a name sign above. */
  private dressSite(i: number) {
    const tile = this.tiles[i];
    const group = TILES[i].group;
    if (group === undefined) return;
    const site = this.sites[i];
    tile.blocks.forEach((mesh, k) => {
      const { mats } = this.blockParts(group, k + 1);
      const top = k === tile.blocks.length - 1;
      mesh.material = site && top && tile.face ? [mats[0], mats[1], mats[2], mats[3], tile.face, tile.face] : mats;
    });
    if (tile.tag) tile.tag.visible = !!site && tile.blocks.length > 0;
    if (tile.tag) tile.tag.position.y = tile.blocks.length * 0.58 + (tile.spark ? 0.95 : 0.4);
  }

  private setSite(i: number, site: SiteRef | null) {
    const tile = this.tiles[i];
    const group = TILES[i].group;
    if (group === undefined) return;
    this.sites[i] = site;
    if (tile.tag) {
      tile.pad.remove(tile.tag);
      tile.tag.material.map?.dispose();
      tile.tag.material.dispose();
      tile.tag = null;
    }
    tile.face = null;
    if (site) {
      tile.face = new THREE.MeshStandardMaterial({
        map: siteFace(site, group, this.fonts, this.hooks.shotUrl(site.shot)),
        roughness: 0.4,
      });
      const owner = this.owners[i];
      const { texture, aspect } = nameTag(site.name, owner ? this.color(owner) : DEEP, this.fonts);
      const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, toneMapped: false, depthWrite: false }));
      tag.scale.set(0.34 * aspect, 0.34, 1);
      tile.pad.add(tag);
      tile.tag = tag;
    }
    this.dressSite(i);
    this.refreshTile(i);
  }

  // ---------- centre tower ----------

  private placeGhost() {
    const slot = this.slots[this.tower.length];
    this.ghost.visible = !!slot;
    if (!slot) return;
    this.ghost.position.copy(slot.pos);
    this.ghost.rotation.y = slot.rot;
  }

  /** Add the block for one site level. It flies in from the tile it was built on. */
  private addTowerBlock(tile: number, animate: boolean) {
    const slot = this.slots[this.tower.length];
    const group = TILES[tile].group;
    if (!slot || group === undefined) {
      // The tower is full: keep counting, but there is nowhere left to put a block.
      this.tower.push({ tile, mesh: null });
      return;
    }
    const { mats } = this.blockParts(group, (this.tower.length % MAX_LEVEL) + 1);
    const mesh = new THREE.Mesh(this.towerGeo, mats);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.position.copy(slot.pos);
    mesh.rotation.y = slot.rot;
    this.root.add(mesh);
    this.tower.push({ tile, mesh });
    this.placeGhost();
    if (!animate || this.instant()) return;
    const from = polar(PAD_R, angleOf(tile), TILE_TOP + 1.2);
    const spin = slot.rot + Math.PI * 2;
    mesh.position.copy(from);
    void this.tween(820, (k) => {
      mesh.position.lerpVectors(from, slot.pos, k);
      mesh.position.y += Math.sin(Math.PI * k) * 3.4;
      mesh.rotation.y = lerp(spin, slot.rot, k);
      mesh.scale.setScalar(0.5 + 0.5 * k);
    }).then(() => {
      this.hooks.sfx('build');
      this.burst(slot.pos.clone().setY(slot.pos.y + 0.5), [GROUPS[group].color, GROUPS[group].to, '#ffffff'], 14, 3);
    });
  }

  private syncTower(tiles: number[]) {
    const same = tiles.length >= this.tower.length && this.tower.every((b, i) => b.tile === tiles[i]);
    if (!same) {
      for (const b of this.tower) if (b.mesh) this.root.remove(b.mesh);
      this.tower = [];
    }
    for (let i = this.tower.length; i < tiles.length; i++) this.addTowerBlock(tiles[i], false);
    this.placeGhost();
  }

  // ---------- pieces ----------

  /**
   * Where a piece stands: on the path outside its tile. Pieces that share a tile
   * line up along the rim, and a fourth starts a second row behind them.
   */
  private slot(tile: number, index: number, count: number): THREE.Vector3 {
    const perRow = 3;
    const rows = Math.ceil(count / perRow);
    const row = Math.floor(index / perRow);
    const inRow = row < rows - 1 ? perRow : count - perRow * (rows - 1);
    const col = index - row * perRow;
    const r = TRACK_R + (rows === 1 ? 0 : (row - 0.5) * 1.08);
    const off = (col - (inRow - 1) / 2) * 1.1;
    return polar(r, angleOf(tile) + off / r);
  }

  private dropToken(tk: TokenView) {
    this.root.remove(tk.group, tk.pin);
    tk.pin.material.map?.dispose();
    tk.pin.material.dispose();
  }

  private layout() {
    const byTile = new Map<number, TokenView[]>();
    for (const id of this.order) {
      const tk = this.tokens.get(id);
      if (!tk || tk.gone) continue;
      if (!byTile.has(tk.tile)) byTile.set(tk.tile, []);
      byTile.get(tk.tile)!.push(tk);
    }
    for (const [tile, list] of byTile) list.forEach((tk, i) => tk.target.copy(this.slot(tile, i, list.length)));
  }

  /** Snap the board to a state. Safe to call at any time. */
  sync(s: GameState) {
    this.order = s.players.map((p) => p.id);
    s.players.forEach((p) => this.styles.set(p.id, p.style));
    const lookOf = (p: GameState['players'][number]) => `${p.style}:${p.piece ?? 0}:${p.name}:${p.avatar ?? ''}`;
    for (const [id, tk] of this.tokens) {
      const p = s.players.find((q) => q.id === id);
      if (!p || lookOf(p) !== tk.look) {
        this.dropToken(tk);
        this.tokens.delete(id);
      }
    }
    for (const p of s.players) {
      let tk = this.tokens.get(p.id);
      if (!tk) {
        const st = PLAYER_STYLES[p.style];
        const group = makePiece(p.piece ?? 0, st.color);
        const at = polar(TRACK_R, angleOf(p.pos));
        group.position.set(at.x, 0, at.z);
        group.scale.setScalar(PIECE_SCALE);
        this.root.add(group);
        const letter = (p.name.trim()[0] ?? '?').toUpperCase();
        const pin = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: pinTexture(st.color, st.ink, letter, this.fonts, this.hooks.shotUrl(p.avatar ?? null)),
            toneMapped: false,
            depthWrite: false,
          }),
        );
        pin.visible = false;
        this.root.add(pin);
        tk = { id: p.id, look: lookOf(p), group, pin, tile: p.pos, hop: 0, spin: 0, busy: false, target: at.clone(), gone: false };
        this.tokens.set(p.id, tk);
        if (!this.instant()) {
          group.scale.setScalar(0.01);
          void this.tween(420, (k) => group.scale.setScalar(Math.max(0.01, k) * PIECE_SCALE), easeOutBack);
        }
      }
      if (tk.tile !== p.pos && !tk.busy) {
        tk.tile = p.pos;
        const at = polar(TRACK_R, angleOf(p.pos));
        tk.group.position.x = at.x;
        tk.group.position.z = at.z;
      }
      tk.gone = p.out;
      tk.group.visible = !p.out;
    }
    for (let i = 0; i < N; i++) {
      this.owners[i] = s.owners[i];
      if (this.levels[i] !== s.levels[i] || this.tiles[i].blocks.length !== s.levels[i]) this.setLevel(i, s.levels[i], false);
    }
    const incoming = s.sites ?? [];
    for (let i = 0; i < N; i++) {
      const next = incoming[i] ?? null;
      if (JSON.stringify(next) !== JSON.stringify(this.sites[i])) this.setSite(i, next);
    }
    // Rent on a label depends on the whole TLD, so redraw every tile once per sync.
    for (let i = 0; i < N; i++) this.refreshTile(i);
    this.syncTower(s.tower ?? []);
    this.layout();
    this.setActive(s.phase === 'playing' ? s.players[s.turn]?.id ?? null : null);
    if (s.phase !== 'ended') this.stopParty();
    if (!this.tweens.size) {
      this.dice.forEach((die, i) => {
        if (die.userData.value !== s.dice[i]) {
          die.userData.value = s.dice[i];
          die.quaternion.copy(this.faceUp(s.dice[i], i ? 0.5 : -0.3));
        }
      });
    }
  }

  // ---------- effects ----------

  private above(id: string, dy = 3.1): THREE.Vector3 {
    const tk = this.tokens.get(id);
    return tk ? tk.group.position.clone().add(new THREE.Vector3(0, dy, 0)) : new THREE.Vector3(0, 2, 0);
  }

  private float(world: THREE.Vector3, text: string, tone: 'good' | 'bad' | 'note') {
    if (this.instant()) return;
    const v = world.clone().project(this.camera);
    if (v.z > 1) return;
    const el = document.createElement('div');
    el.className = `float float-${tone}`;
    el.textContent = text;
    el.style.left = `${(v.x * 0.5 + 0.5) * 100}%`;
    el.style.top = `${(-v.y * 0.5 + 0.5) * 100}%`;
    this.overlay.appendChild(el);
    setTimeout(() => el.remove(), 1700);
  }

  private burst(origin: THREE.Vector3, colors: string[], count: number, power = 4.5) {
    if (this.instant()) return;
    const c = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const idx = this.bitCursor++ % this.bits.length;
      const b = this.bits[idx];
      b.p.copy(origin);
      const a = Math.random() * Math.PI * 2;
      const up = rand(0.5, 1) * power;
      const out = rand(0.2, 0.75) * power;
      b.v.set(Math.cos(a) * out, up, Math.sin(a) * out);
      b.r.set(rand(-6, 6), rand(-6, 6), rand(-6, 6));
      b.life = rand(0.9, 1.6);
      this.confetti.setColorAt(idx, c.set(colors[i % colors.length]));
    }
    if (this.confetti.instanceColor) this.confetti.instanceColor.needsUpdate = true;
  }

  private bitMatrix = new THREE.Matrix4();
  private bitQuat = new THREE.Quaternion();
  private bitEuler = new THREE.Euler();
  private bitScale = new THREE.Vector3();
  private updateConfetti(dt: number) {
    let dirty = false;
    this.bits.forEach((b, i) => {
      if (b.life <= 0) return;
      dirty = true;
      b.life -= dt;
      b.v.y -= 9.5 * dt;
      b.v.multiplyScalar(1 - dt * 0.8);
      b.p.addScaledVector(b.v, dt);
      const s = b.life <= 0 ? 0 : Math.min(1, b.life * 2.5);
      this.bitEuler.set(b.r.x * b.life, b.r.y * b.life, b.r.z * b.life);
      this.bitMatrix.compose(b.p, this.bitQuat.setFromEuler(this.bitEuler), this.bitScale.setScalar(s));
      this.confetti.setMatrixAt(i, this.bitMatrix);
    });
    if (dirty) this.confetti.instanceMatrix.needsUpdate = true;
  }

  private bump(i: number) {
    const tile = this.tiles[i];
    tile.bump = -0.09;
    void this.tween(260, (k) => (tile.bump = -0.09 * (1 - k)), easeOut);
  }

  private async rollDice(d: [number, number]) {
    const dur = 1250;
    const bounce = (k: number) => {
      if (k < 0.42) return 1 - Math.pow(k / 0.42, 2);
      if (k < 0.7) return 0.26 * (1 - Math.pow((k - 0.56) / 0.14, 2));
      if (k < 0.88) return 0.09 * (1 - Math.pow((k - 0.79) / 0.09, 2));
      return 0.025 * (1 - Math.pow((k - 0.94) / 0.06, 2));
    };
    if (!this.instant()) [0.42, 0.7, 0.88].forEach((k, i) => setTimeout(() => this.hooks.sfx('dice', i), dur * k));
    await Promise.all(
      this.dice.map((die, i) => {
        // Thrown in from the roller's side of the table.
        const spot = this.diceSpot(i);
        const out = new THREE.Vector3(spot.x, 0, spot.z).normalize();
        const side = new THREE.Vector3(out.z, 0, -out.x);
        const end = spot.clone().addScaledVector(side, rand(-0.2, 0.2)).addScaledVector(out, rand(-0.5, 0.3));
        const start = end.clone().addScaledVector(out, rand(1.2, 1.9)).addScaledVector(side, rand(-2, 2));
        const qEnd = this.faceUp(d[i], rand(-Math.PI, Math.PI));
        const axis = new THREE.Vector3(rand(-1, 1), rand(-0.3, 0.3), rand(-1, 1)).normalize();
        const turns = rand(4.5, 6.5) * Math.PI;
        const spin = new THREE.Quaternion();
        die.userData.value = d[i];
        return this.tween(dur, (k) => {
          const e = easeOut(k);
          die.position.set(lerp(start.x, end.x, e), end.y + bounce(k) * 5.6, lerp(start.z, end.z, e));
          spin.setFromAxisAngle(axis, turns * Math.pow(1 - k, 2));
          die.quaternion.copy(qEnd).multiply(spin);
        }, linear);
      }),
    );
  }

  private async hopTo(tk: TokenView, to: number, dur: number) {
    const from = tk.group.position.clone();
    const dest = polar(TRACK_R, angleOf(to));
    tk.busy = true;
    await this.tween(dur, (k) => {
      tk.group.position.x = lerp(from.x, dest.x, k);
      tk.group.position.z = lerp(from.z, dest.z, k);
      const arc = Math.sin(Math.PI * k);
      tk.hop = arc * 0.85;
      tk.group.scale.set(1 - arc * 0.08, 1 + arc * 0.16, 1 - arc * 0.08).multiplyScalar(PIECE_SCALE);
    }, linear);
    tk.tile = to;
    tk.hop = 0;
    tk.group.scale.setScalar(PIECE_SCALE);
    tk.target.copy(dest);
    tk.busy = false;
    // The tile dips as the piece passes, which ties the piece on the path to its tile.
    this.bump(to);
  }

  private async coins(from: THREE.Vector3, to: THREE.Vector3) {
    if (this.instant()) return;
    const meshes = Array.from({ length: 5 }, () => {
      const m = new THREE.Mesh(this.gemGeo, this.coinMat);
      m.visible = false;
      this.root.add(m);
      return m;
    });
    await Promise.all(
      meshes.map(async (m, i) => {
        await this.wait(i * 70);
        m.visible = true;
        await this.tween(540, (k) => {
          m.position.lerpVectors(from, to, k);
          m.position.y += Math.sin(Math.PI * k) * 2.4;
          m.rotation.y = k * 9;
        });
        this.root.remove(m);
      }),
    );
  }

  private color(id: string) {
    return PLAYER_STYLES[this.styles.get(id) ?? 0].color;
  }

  /** Animate one event. Resolves when the board is ready for the next one. */
  async play(ev: Ev): Promise<void> {
    const sfx = (name: Sfx, n?: number) => {
      if (!this.instant()) this.hooks.sfx(name, n);
    };
    switch (ev.k) {
      case 'turn':
        // The camera sweeps round to the next player while this waits.
        this.setActive(ev.p);
        await this.wait(650);
        break;
      case 'roll':
        this.setActive(ev.p);
        await this.rollDice(ev.d);
        await this.wait(320);
        break;
      case 'move': {
        const tk = this.tokens.get(ev.p);
        if (!tk) break;
        const n = Math.abs(ev.steps);
        const dir = Math.sign(ev.steps);
        const dur = n > 7 ? 140 : 170;
        let at = ev.from;
        tk.tile = at;
        for (let i = 0; i < n; i++) {
          at = (at + dir + N) % N;
          await this.hopTo(tk, at, dur);
          sfx('hop', i);
        }
        tk.tile = ev.to;
        this.layout();
        await this.wait(180);
        break;
      }
      case 'hop': {
        const tk = this.tokens.get(ev.p);
        if (!tk) break;
        sfx('whoosh');
        const from = tk.group.position.clone();
        const dest = polar(TRACK_R, angleOf(ev.to));
        tk.busy = true;
        // The piece flies over the middle. The camera goes round the outside to meet it.
        if (ev.p === this.activeId && this.following()) this.startSwing(Math.atan2(dest.x, dest.z));
        this.burst(from.clone().setY(1.4), [TEAL, '#ffffff', '#a7fffd'], 18, 3.5);
        await this.tween(1150, (k) => {
          tk.group.position.x = lerp(from.x, dest.x, k);
          tk.group.position.z = lerp(from.z, dest.z, k);
          tk.hop = Math.sin(Math.PI * k) * 8.5;
          tk.spin = k * Math.PI * 4 || 0.0001;
        });
        tk.spin = 0;
        tk.hop = 0;
        tk.tile = ev.to;
        tk.target.copy(dest);
        tk.busy = false;
        this.bump(ev.to);
        this.burst(dest.clone().setY(1.4), [TEAL, '#ffffff', '#a7fffd'], 18, 3.5);
        this.layout();
        await this.wait(260);
        break;
      }
      case 'cash':
        sfx('coin');
        this.float(this.above(ev.p), `+${ev.amt}`, 'good');
        this.burst(this.above(ev.p, 1.1), ['#fbb13d', '#fdcb65', '#ffffff'], 12, 3.2);
        await this.wait(520);
        break;
      case 'pay': {
        sfx('pay');
        this.float(this.above(ev.from), `-${ev.amt}`, 'bad');
        if (ev.to) {
          await this.coins(this.above(ev.from, 1), this.above(ev.to, 1));
          this.float(this.above(ev.to), `+${ev.amt}`, 'good');
          sfx('coin');
        }
        await this.wait(ev.to ? 260 : 560);
        break;
      }
      case 'offer':
        await this.wait(160);
        break;
      case 'buy': {
        // The tile rises out of the board as it changes hands.
        this.owners[ev.tile] = ev.p;
        this.refreshGroupOf(ev.tile);
        sfx('buy');
        const at = polar((R_IN + R_OUT) / 2, angleOf(ev.tile), 1.2);
        this.burst(at, [this.color(ev.p), '#ffffff', GROUPS[TILES[ev.tile].group ?? 0].color], 30);
        this.float(this.above(ev.p), `-${ev.price}`, 'bad');
        await this.wait(720);
        break;
      }
      case 'build': {
        sfx('build');
        this.setLevel(ev.tile, ev.level, true);
        this.refreshGroupOf(ev.tile);
        const g = GROUPS[TILES[ev.tile].group ?? 0];
        const at = polar(PAD_R, angleOf(ev.tile), TILE_TOP + ev.level * 0.58 + 0.3);
        await this.wait(300);
        this.burst(at, [g.color, g.to, '#ffffff'], ev.level === MAX_LEVEL ? 46 : 22);
        this.float(at, `-${ev.cost}`, 'bad');
        // Every site level also adds a block to the tower in the middle.
        this.addTowerBlock(ev.tile, true);
        await this.wait(520);
        break;
      }
      case 'card': {
        sfx('card');
        const gift = this.gifts.get(ev.tile);
        const lid = gift?.getObjectByName('lid');
        if (lid) {
          this.burst(polar(PAD_R, angleOf(ev.tile), 1.6), PALETTE, 26, 4);
          void this.tween(900, (k) => {
            const arc = Math.sin(Math.PI * k);
            lid.position.y = 0.75 + arc * 1.3;
            lid.rotation.z = arc * 0.7;
          });
        }
        await this.wait(380);
        if (!this.instant()) await this.hooks.showCard(ev.card, ev.p);
        break;
      }
      case 'snow':
        sfx('snow');
        this.float(this.above(ev.p), 'Snowed in', 'note');
        this.burst(this.above(ev.p, 1.2), ['#ffffff', '#cbf5fa'], 28, 3.4);
        await this.wait(700);
        break;
      case 'skipped':
        this.float(this.above(ev.p), 'Misses a turn', 'note');
        await this.wait(650);
        break;
      case 'again':
        this.float(this.above(ev.p), 'Rolls again', 'note');
        await this.wait(420);
        break;
      case 'broke':
      case 'pass':
        await this.wait(220);
        break;
      case 'site': {
        this.setSite(ev.tile, ev.site);
        if (ev.site) {
          sfx('buy');
          this.burst(polar(PAD_R, angleOf(ev.tile), TILE_TOP + 1.6), [this.color(ev.p), '#ffffff', TEAL], 26);
          this.float(polar(PAD_R, angleOf(ev.tile), TILE_TOP + 2.2), `${ev.site.name} is live`, 'note');
        }
        await this.wait(ev.site ? 620 : 120);
        break;
      }
      case 'bankrupt': {
        sfx('out');
        const tk = this.tokens.get(ev.p);
        this.float(this.above(ev.p), 'Out of credits', 'bad');
        if (tk) {
          await this.tween(600, (k) => tk.group.scale.setScalar(Math.max(0.01, 1 - k) * PIECE_SCALE));
          tk.gone = true;
          tk.group.visible = false;
          tk.group.scale.setScalar(PIECE_SCALE);
        }
        this.layout();
        await this.wait(400);
        break;
      }
      case 'win':
        this.setActive(null);
        sfx('win');
        this.startParty();
        await this.wait(900);
        break;
    }
  }

  private startParty() {
    this.stopParty();
    if (this.instant()) return;
    const fire = () => this.burst(new THREE.Vector3(rand(-10, 10), rand(5, 9), rand(-10, 10)), PALETTE, 40, 6);
    fire();
    fire();
    this.party = setInterval(fire, 420);
    this.controls.autoRotate = true;
    this.controls.autoRotateSpeed = 1.1;
    setTimeout(() => this.party && this.stopParty(true), 9000);
  }

  private stopParty(keepSpin = false) {
    if (this.party) clearInterval(this.party);
    this.party = null;
    this.controls.autoRotateSpeed = 0.55;
    if (!keepSpin) this.controls.autoRotate = this.mode === 'attract';
    else this.controls.autoRotateSpeed = 0.4;
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.stopParty();
    if (this.zoomSave) clearTimeout(this.zoomSave);
    this.ro.disconnect();
    for (const tw of this.tweens) tw.resolve();
    this.tweens.clear();
    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.onDown);
    dom.removeEventListener('pointerup', this.onUp);
    dom.removeEventListener('pointercancel', this.onUp);
    dom.removeEventListener('pointermove', this.onMove);
    dom.removeEventListener('pointerleave', this.onLeave);
    dom.removeEventListener('wheel', this.onWheel);
    this.controls.dispose();
    this.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      mesh.geometry?.dispose?.();
    });
    this.renderer.dispose();
    dom.remove();
  }
}
