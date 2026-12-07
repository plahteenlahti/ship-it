// The playing pieces, built from simple shapes. Each one stands on a round
// base and takes its player's colour. The front of a piece faces +z.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { PIECES } from '../game/pieces';

const DEEP = '#0c2a2a';

function part(geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  return mesh;
}

/** A flat outline pushed out into a slab, centred on its depth. */
function slab(points: [number, number][], depth: number, bevel = 0.03): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: depth - bevel * 2,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -(depth - bevel * 2) / 2);
  return geo;
}

/** A bar from one point to another, for strokes like < and /. */
function stroke(mat: THREE.Material, x0: number, y0: number, x1: number, y1: number, thick: number, depth: number) {
  const len = Math.hypot(x1 - x0, y1 - y0) + thick;
  const bar = part(new RoundedBoxGeometry(len, thick, depth, 2, thick * 0.3), mat, (x0 + x1) / 2, (y0 + y1) / 2, 0);
  bar.rotation.z = Math.atan2(y1 - y0, x1 - x0);
  return bar;
}

export function makePiece(piece: number, color: string): THREE.Group {
  const body = new THREE.MeshPhysicalMaterial({ color, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.18 });
  const white = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.4 });
  const dark = new THREE.MeshStandardMaterial({ color: DEEP, roughness: 0.45 });
  const g = new THREE.Group();
  g.add(part(new THREE.CylinderGeometry(0.36, 0.4, 0.12, 32), body, 0, 0.06, 0));
  // Everything else sits on top of the base.
  const top = new THREE.Group();
  top.position.y = 0.12;
  g.add(top);

  switch (PIECES[piece]?.id) {
    case 'terminal': {
      const screen = new THREE.Group();
      screen.add(part(new RoundedBoxGeometry(0.84, 0.62, 0.14, 3, 0.06), body));
      screen.add(part(new RoundedBoxGeometry(0.7, 0.48, 0.03, 2, 0.02), dark, 0, 0, 0.065));
      const z = 0.09;
      const a = stroke(white, -0.24, 0.1, -0.1, 0, 0.05, 0.03);
      const b = stroke(white, -0.24, -0.1, -0.1, 0, 0.05, 0.03);
      const c = stroke(white, 0.0, -0.1, 0.16, -0.1, 0.05, 0.03);
      for (const m of [a, b, c]) m.position.z = z;
      screen.add(a, b, c);
      screen.position.y = 0.45;
      screen.rotation.x = -0.14;
      top.add(part(new THREE.CylinderGeometry(0.07, 0.1, 0.14, 16), body, 0, 0.07, -0.02), screen);
      break;
    }
    case 'rocket': {
      const rocket = new THREE.Group();
      rocket.add(part(new THREE.CapsuleGeometry(0.2, 0.42, 8, 20), white, 0, 0.5, 0));
      rocket.add(part(new THREE.ConeGeometry(0.2, 0.36, 20), body, 0, 1.02, 0));
      rocket.add(part(new THREE.SphereGeometry(0.085, 16, 12), dark, 0, 0.62, 0.17));
      for (let f = 0; f < 3; f++) {
        const fin = part(new THREE.BoxGeometry(0.05, 0.3, 0.26), body);
        const fa = (f / 3) * Math.PI * 2 + Math.PI;
        fin.position.set(Math.sin(fa) * 0.24, 0.2, Math.cos(fa) * 0.24);
        fin.rotation.y = fa;
        rocket.add(fin);
      }
      rocket.rotation.z = -0.1;
      top.add(rocket);
      break;
    }
    case 'cloud': {
      top.add(part(new THREE.CylinderGeometry(0.06, 0.09, 0.2, 16), body, 0, 0.1, 0));
      const puffs: [number, number, number, number][] = [
        [0, 0.46, 0, 0.27], [-0.26, 0.4, 0, 0.2], [0.27, 0.39, 0, 0.19], [0.1, 0.62, 0, 0.2], [-0.12, 0.58, 0.02, 0.18],
      ];
      for (const [x, y, z, r] of puffs) top.add(part(new THREE.SphereGeometry(r, 24, 18), body, x, y, z));
      break;
    }
    case 'robot': {
      top.add(part(new THREE.CylinderGeometry(0.11, 0.14, 0.14, 20), dark, 0, 0.07, 0));
      top.add(part(new RoundedBoxGeometry(0.6, 0.48, 0.5, 4, 0.1), body, 0, 0.38, 0));
      for (const x of [-0.14, 0.14]) {
        top.add(part(new THREE.SphereGeometry(0.085, 18, 14), white, x, 0.43, 0.22));
        top.add(part(new THREE.SphereGeometry(0.04, 12, 10), dark, x, 0.43, 0.29));
        const ear = part(new THREE.CylinderGeometry(0.09, 0.09, 0.07, 18), white, x < 0 ? -0.33 : 0.33, 0.38, 0);
        ear.rotation.z = Math.PI / 2;
        top.add(ear);
      }
      top.add(part(new RoundedBoxGeometry(0.22, 0.045, 0.03, 2, 0.015), dark, 0, 0.25, 0.25));
      top.add(part(new THREE.CylinderGeometry(0.02, 0.02, 0.18, 8), dark, 0, 0.71, 0));
      top.add(part(new THREE.SphereGeometry(0.06, 14, 10), white, 0, 0.82, 0));
      break;
    }
    case 'gift': {
      top.add(part(new RoundedBoxGeometry(0.58, 0.46, 0.58, 3, 0.05), body, 0, 0.23, 0));
      top.add(part(new THREE.BoxGeometry(0.14, 0.47, 0.6), white, 0, 0.23, 0));
      top.add(part(new THREE.BoxGeometry(0.6, 0.47, 0.14), white, 0, 0.23, 0));
      top.add(part(new RoundedBoxGeometry(0.66, 0.15, 0.66, 3, 0.05), body, 0, 0.52, 0));
      top.add(part(new THREE.BoxGeometry(0.15, 0.16, 0.68), white, 0, 0.52, 0));
      top.add(part(new THREE.BoxGeometry(0.68, 0.16, 0.15), white, 0, 0.52, 0));
      const bow = new THREE.TorusGeometry(0.11, 0.045, 10, 20);
      const b1 = part(bow, white, -0.11, 0.68, 0);
      b1.rotation.z = 0.5;
      const b2 = part(bow, white, 0.11, 0.68, 0);
      b2.rotation.z = -0.5;
      top.add(b1, b2);
      break;
    }
    case 'snowman': {
      top.add(part(new THREE.SphereGeometry(0.31, 24, 18), white, 0, 0.27, 0));
      top.add(part(new THREE.SphereGeometry(0.23, 24, 18), white, 0, 0.69, 0));
      top.add(part(new THREE.SphereGeometry(0.17, 20, 16), white, 0, 1.0, 0));
      const scarf = part(new THREE.TorusGeometry(0.17, 0.06, 10, 24), body, 0, 0.86, 0);
      scarf.rotation.x = Math.PI / 2;
      top.add(scarf);
      const nose = part(new THREE.ConeGeometry(0.04, 0.18, 10), new THREE.MeshStandardMaterial({ color: '#ff7542', roughness: 0.5 }), 0, 1.0, 0.24);
      nose.rotation.x = Math.PI / 2;
      top.add(nose);
      for (const x of [-0.065, 0.065]) top.add(part(new THREE.SphereGeometry(0.026, 8, 8), dark, x, 1.06, 0.15));
      top.add(part(new THREE.CylinderGeometry(0.2, 0.2, 0.03, 20), body, 0, 1.15, 0));
      top.add(part(new THREE.CylinderGeometry(0.12, 0.13, 0.17, 20), body, 0, 1.24, 0));
      break;
    }
    case 'plug': {
      const metal = new THREE.MeshStandardMaterial({ color: '#dfe3e8', roughness: 0.28, metalness: 0.85 });
      top.add(part(new THREE.CylinderGeometry(0.075, 0.075, 0.2, 14), dark, 0, 0.1, 0));
      top.add(part(new THREE.CylinderGeometry(0.2, 0.13, 0.14, 24), body, 0, 0.25, 0));
      top.add(part(new RoundedBoxGeometry(0.5, 0.42, 0.34, 4, 0.1), body, 0, 0.5, 0));
      for (const x of [-0.11, 0.11]) top.add(part(new RoundedBoxGeometry(0.075, 0.3, 0.05, 2, 0.02), metal, x, 0.84, 0));
      break;
    }
    case 'brackets': {
      const t = 0.11;
      const d = 0.2;
      top.add(stroke(body, -0.44, 0.4, -0.22, 0.7, t, d), stroke(body, -0.44, 0.4, -0.22, 0.1, t, d));
      top.add(stroke(body, 0.44, 0.4, 0.22, 0.7, t, d), stroke(body, 0.44, 0.4, 0.22, 0.1, t, d));
      top.add(stroke(white, -0.07, 0.06, 0.07, 0.76, t, d));
      break;
    }
    case 'bolt': {
      const glow = new THREE.MeshPhysicalMaterial({ color, roughness: 0.3, clearcoat: 1, emissive: color, emissiveIntensity: 0.25 });
      const pts: [number, number][] = [[0.06, 1.0], [0.34, 1.0], [0.12, 0.62], [0.36, 0.62], [-0.14, 0], [0, 0.46], [-0.26, 0.46]];
      const bolt = part(slab(pts.map(([x, y]) => [(x - 0.05) * 1.05, y * 1.05]), 0.18), glow, 0, 0.03, 0);
      top.add(bolt);
      break;
    }
    case 'bug': {
      const bug = new THREE.Group();
      const shell = part(new THREE.SphereGeometry(0.31, 28, 20), body);
      shell.scale.set(1, 0.66, 1.2);
      bug.add(shell);
      bug.add(part(new THREE.SphereGeometry(0.16, 20, 14), dark, 0, -0.03, 0.36));
      for (const x of [-0.07, 0.07]) bug.add(part(new THREE.SphereGeometry(0.04, 10, 8), white, x, 0.03, 0.47));
      bug.add(part(new THREE.BoxGeometry(0.025, 0.02, 0.62), dark, 0, 0.2, -0.02));
      const spots: [number, number, number][] = [[-0.14, 0.16, 0.1], [0.14, 0.16, 0.1], [-0.16, 0.13, -0.16], [0.16, 0.13, -0.16]];
      for (const [x, y, z] of spots) {
        const spot = part(new THREE.SphereGeometry(0.055, 12, 10), dark, x, y, z);
        spot.scale.y = 0.5;
        bug.add(spot);
      }
      for (const side of [-1, 1]) {
        for (const z of [-0.18, 0.02, 0.2]) {
          const leg = part(new THREE.CylinderGeometry(0.022, 0.022, 0.26, 6), dark, side * 0.32, -0.12, z);
          leg.rotation.z = side * 0.9;
          bug.add(leg);
        }
        const feeler = part(new THREE.CylinderGeometry(0.014, 0.014, 0.2, 6), dark, side * 0.08, 0.12, 0.5);
        feeler.rotation.set(0.9, 0, side * -0.4);
        bug.add(feeler);
      }
      bug.position.y = 0.26;
      bug.rotation.x = -0.12;
      top.add(bug);
      break;
    }
    case 'star': {
      const shine = new THREE.MeshPhysicalMaterial({ color, roughness: 0.25, clearcoat: 1, emissive: color, emissiveIntensity: 0.2 });
      const pts: [number, number][] = [];
      for (let i = 0; i < 10; i++) {
        const r = i % 2 ? 0.2 : 0.46;
        const a = Math.PI / 2 + (i * Math.PI) / 5;
        pts.push([Math.cos(a) * r, Math.sin(a) * r]);
      }
      top.add(part(new THREE.CylinderGeometry(0.06, 0.09, 0.14, 14), body, 0, 0.07, 0));
      top.add(part(slab(pts, 0.2, 0.04), shine, 0, 0.52, 0));
      break;
    }
    default: {
      // 'pointer': the arrow you click with.
      const pts: [number, number][] = [[0, 1.0], [0, 0.14], [0.21, 0.33], [0.36, 0], [0.5, 0.07], [0.36, 0.39], [0.66, 0.39]];
      const arrow = part(slab(pts.map(([x, y]) => [(x - 0.28) * 1.02, y * 1.02]), 0.18), body, 0, 0.02, 0);
      arrow.rotation.z = 0.1;
      top.add(arrow);
    }
  }
  return g;
}

// ---------- small pictures of the pieces, for menus and player lists ----------

let rig: { renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera } | null | undefined;
const thumbs = new Map<string, string>();

/** A picture of a piece in a colour, as a data URL. Empty when the browser cannot draw it. */
export function pieceThumb(piece: number, color: string): string {
  const key = `${piece}:${color}`;
  const hit = thumbs.get(key);
  if (hit !== undefined) return hit;
  if (typeof document === 'undefined' || rig === null) return '';
  try {
    if (!rig) {
      const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
      renderer.setPixelRatio(1);
      renderer.setSize(192, 192, false);
      renderer.setClearColor(0x000000, 0);
      renderer.toneMapping = THREE.NeutralToneMapping;
      const scene = new THREE.Scene();
      const pmrem = new THREE.PMREMGenerator(renderer);
      scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      scene.environmentIntensity = 0.35;
      pmrem.dispose();
      scene.add(new THREE.HemisphereLight('#ffffff', '#e8dccf', 0.9));
      const sun = new THREE.DirectionalLight('#fff6ea', 2.4);
      sun.position.set(-2.5, 4, 3.5);
      scene.add(sun);
      const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 50);
      camera.position.set(0, 1.35, 3.95);
      camera.lookAt(0, 0.7, 0);
      rig = { renderer, scene, camera };
    }
    const model = makePiece(piece, color);
    model.rotation.y = -0.45;
    rig.scene.add(model);
    rig.renderer.render(rig.scene, rig.camera);
    const url = rig.renderer.domElement.toDataURL('image/png');
    rig.scene.remove(model);
    model.traverse((o) => {
      const mesh = o as THREE.Mesh;
      mesh.geometry?.dispose?.();
      const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
      for (const m of mats) m.dispose();
    });
    thumbs.set(key, url);
    return url;
  } catch {
    rig = null;
    return '';
  }
}
