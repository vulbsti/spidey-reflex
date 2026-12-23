import * as T from 'three';
import { random, facade, poster, halo, roofMap, paint } from './paint';
import { speed, type Run } from './run';

const cube = new T.BoxGeometry(),
  plane = new T.PlaneGeometry();
const solid = new Map<number, T.MeshBasicMaterial>();
export function flat(color: number) {
  if (!solid.has(color)) solid.set(color, new T.MeshBasicMaterial({ color }));
  return solid.get(color)!;
}
type Surface = number | T.Material;
export function mesh(
  p: T.Object3D,
  geo: T.BufferGeometry,
  m: Surface,
  x: number,
  y: number,
  z: number,
  w = 1,
  h = 1,
  d = 1,
) {
  const o = new T.Mesh(geo, typeof m === 'number' ? flat(m) : m);
  o.position.set(x, y, z);
  o.scale.set(w, h, d);
  p.add(o);
  return o;
}
export function box(
  p: T.Object3D,
  m: Surface,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
) {
  return mesh(p, cube, m, x, y, z, w, h, d);
}
const glowMap = halo();
export function glow(
  p: T.Object3D,
  color: number,
  x: number,
  y: number,
  z: number,
  w: number,
  h = w,
) {
  const s = new T.Sprite(
    new T.SpriteMaterial({
      map: glowMap,
      color,
      blending: T.AdditiveBlending,
      opacity: 0.72,
      depthWrite: false,
    }),
  );
  s.position.set(x, y, z);
  s.scale.set(w, h, 1);
  p.add(s);
  return s;
}
const cyan = 0x42ebff,
  pink = 0xff3999,
  ink = 0x0c1231;
// Batch static architecture by material in local coordinates.
function batch(root: T.Group) {
  const groups = new Map<T.Material, T.Mesh[]>();
  for (const o of root.children) {
    if (!(o instanceof T.Mesh) || o.geometry !== cube) continue;
    if (!groups.has(o.material)) groups.set(o.material, []);
    groups.get(o.material)!.push(o);
  }
  for (const [mat, list] of groups) {
    if (list.length < 2) continue;
    const instances = new T.InstancedMesh(cube, mat, list.length);
    list.forEach((m, i) => {
      m.updateMatrix();
      instances.setMatrixAt(i, m.matrix);
      root.remove(m);
    });
    root.add(instances);
  }
}
const distant = [0, 1, 2, 3].map((id) => new T.MeshBasicMaterial({ map: facade(id) }));
const atlas = new T.Texture();
export const facadesReady = new T.ImageLoader().loadAsync('/facades.webp').then((image) => {
  atlas.image = image;
  for (const w of walls) w.map!.needsUpdate = true;
});
const walls = distant.map((_, i) => {
  const tex = atlas.clone();
  tex.wrapT = T.MirroredRepeatWrapping;
  tex.colorSpace = T.SRGBColorSpace;
  tex.repeat.set(0.24, 1.85);
  tex.offset.set(0.25 * i + 0.005, 0.32 * i);
  tex.anisotropy = 4;
  return new T.MeshBasicMaterial({ map: tex });
});

export const shimmer = new T.MeshBasicMaterial({ map: walls[0].map, color: 0x93bcf4 });
const ads = [0, 1, 2, 3, 4].map((id) => new T.MeshBasicMaterial({ map: poster(id) }));
const roof = roofMap();
const aura = new T.MeshBasicMaterial({
  map: glowMap,
  transparent: true,
  depthWrite: false,
  blending: T.AdditiveBlending,
});
function district(seed: number) {
  const g = new T.Group(),
    rand = random(seed * 153 + 54);
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const z = -i * 16 + rand() * 4;
      const w = 12 + rand() * 9,
        d = 11 + rand() * 4;
      const id = Math.floor(rand() * 4),
        col = [0x379aff, pink, cyan, 0xaa76ff][id];
      const inner = 10 + rand() * 14,
        x = s * (inner + w / 2);
      const h = i === 1 || seed % 4 === 2 ? rand() * 22 - 16 : rand() * 48 + 7;
      box(g, walls[id], x, h - 60, z, w, 120, d);
      box(g, ink, x, h, z, w + 0.3, 0.65, d + 0.3);
      box(g, col, x, h - 0.4, z, w + 0.4, 0.1, d + 0.4);
      box(g, ink, x, h + 1, z, w * 0.62, 2, d * 0.72);
      for (const k of [-1, 1]) {
        box(g, ink, s * inner, h - 46, z + (k * d) / 2, 0.46, 93, 0.46);
        box(g, col, s * (inner - 0.26), h - 24, z + (k * d) / 2, 0.09, 48, 0.13);
      }
      if (rand() > 0.51) {
        const a = rand() * 5 + 2;
        box(g, ink, x, h + a / 2, z, 0.14, a, 0.14);
        box(g, 0xff334e, x, h + a, z, 0.28, 0.3, 0.28);
        glow(g, 0xff2b65, x, h + a, z, 2);
      }
      if (rand() > 0.74) {
        const y = rand() * 14 - 3;
        const id = Math.floor(rand() * ads.length);
        const panel = mesh(g, plane, ads[id], s * (inner - 0.73), y, z, 10, 15);
        panel.rotation.y = -s * 1.46;
        box(g, ink, s * (inner - 0.31), y, z, 0.42, 15.4, 10.4);
        glow(g, id === 0 ? pink : cyan, s * (inner - 1.6), y, z, 21, 23).material.opacity = 0.25;
      }
      const bx = s * (39 + rand() * 15),
        bh = rand() * 65 - 20;
      box(g, distant[(id + 1) % 4], bx, bh - 72, z - 8, 18, 144, 19);
      box(g, distant[id], bx, bh, z - 8, 13, 8, 13);
      box(g, cyan, bx, bh + 4, z - 8, 13, 0.32, 13);
    }
    // Tiny traffic way below the gaps.
    box(g, 0x0e1230, s * 6, -64, -16, 12, 1, 48);
    for (let j = 0; j < 17; j++)
      box(
        g,
        j % 3 ? 0xffca68 : 0xfd417f,
        s * (2 + rand() * 7),
        -63,
        -rand() * 48 + 8,
        0.18,
        0.12,
        1 + rand() * 3,
      );
  }
  if (seed % 3 === 0) {
    const s = seed % 2 ? 1 : -1;
    box(g, ink, s * 11, 9, -12, 0.32, 22, 0.32);
    box(g, 0xd07644, s * 9, 19, -12, 17, 0.39, 0.54);
    for (let i = 0; i < 17; i++)
      box(g, ink, s * (i + 0.8), 19.64, -12, 0.12, 1.65, 0.13).rotation.z = i % 2 ? 0.68 : -0.68;
    box(g, 0xffb655, s * 9, 20.2, -12, 17, 0.11, 0.24);
    box(g, ink, s * 4, 16, -12, 0.055, 6, 0.055);
  }
  batch(g);
  return g;
}
const cylinder = new T.CylinderGeometry(1, 1, 1, 14);
const tank = new T.MeshBasicMaterial({
  map: paint(256, 128, (c) => {
    for (let i = 0; i < 32; i++) {
      c.fillStyle = ['#835867', '#654653', '#4b3650'][i % 3];
      c.fillRect(i * 8, 0, 7, 128);
    }
    const gradient = c.createLinearGradient(0, 0, 256, 0);
    gradient.addColorStop(0, '#20173455');
    gradient.addColorStop(0.2, '#01052bde');
    gradient.addColorStop(0.44, '#62438040');
    gradient.addColorStop(0.62, '#c74e5850');
    gradient.addColorStop(1, '#20173455');
    c.fillStyle = gradient;
    c.fillRect(0, 0, 256, 128);
  }),
});
const cap = new T.ConeGeometry(1, 1, 14);
const material = (color: number) => new T.MeshBasicMaterial({ color, map: roof.clone() });
const deckLabel = paint(256, 256, (c) => {
  c.strokeStyle = '#b9b9cb88';
  c.lineWidth = 9;
  c.beginPath();
  c.arc(128, 128, 108, 0, 7);
  c.stroke();
  c.font = 'bold 142px sans-serif';
  c.fillStyle = '#b9b9cb88';
  c.fillText('H', 75, 177);
});
const landing = new T.MeshBasicMaterial({ map: deckLabel, transparent: true, depthWrite: false });
function building(from: number, to: number, stage: number) {
  const g = new T.Group(),
    rnd = random(9 + Math.floor(to * 37));
  const length = to - from,
    rail = stage === 3;
  const w = rail ? 9.4 : 11 + rnd() * 7,
    x = rail ? 0 : (rnd() - 0.5) * 1.6;
  const m = material(rail ? 0xd9e9ff : 0xffffff);
  m.map!.repeat.set(1.12, length / 9);
  m.map!.needsUpdate = true;
  mesh(g, plane, m, x, 0, 0, w, length).rotation.x = -Math.PI / 2;
  box(g, walls[Math.floor(rnd() * 4)], x, rail ? -2.5 : -51, 0, w, rail ? 4.9 : 101.9, length);
  for (const s of [-1, 1]) {
    const edge = x + s * w * 0.5;
    box(g, ink, edge, 0.12, 0, 0.23, 0.35, length);
    box(g, 0x66698a, edge, 0.31, 0, 0.26, 0.065, length);
    box(g, 0x151738, x, -0.34, (s * length) / 2, w, 0.64, 0.14);
    box(g, 0xffb257, x, -0.08, (s * length) / 2, w, 0.1, 0.18);
    const light = aura.clone();
    light.color.setHex(s === 1 ? 0x08537d : 0x811247);
    mesh(g, plane, light, edge - s * 1.4, 0.016, 0, 6.6, length).rotation.x = -Math.PI / 2;
    if (rail) {
      for (let z = 9; z < length; z += 18) {
        box(g, 0x53617a, edge, 0.86, z, 0.08, 1.72, 0.1);
        box(g, 0xe99636, edge, 1.72, z, 0.24, 0.08, 0.2);
      }
      box(g, ink, edge, -4.5, 0, 0.36, 3, length);
      box(g, 0xffc977, edge, -1.5, 0, 0.42, 1.3, length);
      for (let z = 7; z < length; z += 10)
        box(g, 0x181935, x, 0.032, z - length / 2, w, 0.07, 0.31);
      continue;
    }
    for (let j = 4 + rnd() * 8; j < length - 3; j += 5 + rnd() * 13) {
      const z = j - length / 2;
      const px = edge - s * 0.95;
      if (rnd() > 0.78 && Math.abs(px) > 5.38) {
        for (const b of [-1, 1]) box(g, ink, px + b * 0.82, 1.03, z, 0.17, 2.1, 0.25);
        mesh(g, cylinder, tank, px, 3.13, z, 1.25, 2.48, 1.25);
        for (const k of [-1, 1])
          box(g, ink, px, 1, z + k * 0.68, 0.095, 2.55, 0.095).rotation.z = k * 0.69;
        for (let k = 0; k < 4; k++) mesh(g, cylinder, ink, px, 2 + k * 0.69, z, 1.3, 0.08, 1.3);
        mesh(g, cap, 0x22213a, px, 4.78, z, 1.37, 1, 1.37);
      } else if (rnd() > 0.4) {
        box(g, 0x232641, px, 0.62, z, 1.52, 1.26, 3);
        box(g, 0x606085, px, 1.29, z, 1.62, 0.11, 3.1);
        for (let k = 0; k < 5; k++) box(g, ink, px, 0.32 + k * 0.17, z + 1.515, 1.26, 0.09, 0.04);
        box(g, s === 1 ? cyan : pink, px, 1.15, z + 1.52, 1.32, 0.043, 0.07);
      } else {
        for (let k = 0; k < 3; k++)
          mesh(
            g,
            cylinder,
            k === 0 ? 0x636687 : ink,
            px + s * 0.29 * k,
            0.22,
            z,
            0.136,
            5.5,
            0.136,
          ).rotation.x = Math.PI / 2;
        box(g, ink, px, 0.14, z, 1.3, 0.27, 0.26);
        if (rnd() > 0.65) {
          box(g, ink, px, 2.3, z, 0.09, 4.6, 0.09);
          box(g, pink, px, 4.6, z, 0.12, 0.18, 0.12);
          for (let i = 0; i < 5; i++) box(g, ink, px, 3.2 + i * 0.24, z, 1 - i * 0.12, 0.045, 0.04);
        }
      }
    }
  }
  if (!rail && length > 14 && rnd() > 0.46)
    mesh(g, plane, landing, x, 0.02, 0, 7, 7).rotation.x = -Math.PI / 2;
  batch(g);
  return g;
}
export class City {
  root = new T.Group();
  blocks = Array.from({ length: 7 }, (_, i) => district(i));
  train = express();
  roofs = new Map<number, T.Group>();
  constructor() {
    this.root.add(...this.blocks, this.train);
  }
  update(r: Run) {
    const d = r.distance;
    this.train.visible = r.stage === 3;
    this.train.position.set(-7.6, -1.3, ((r.t * 26) % 17) - 22);
    // Sequential loss of power along the chase, and restoration on arrival.
    for (const [i, m] of ads.entries()) {
      const lit = r.victory || Math.sin(r.t * 0.83 + i * 2) > -0.66;
      m.color.setScalar(lit ? 1.05 : 0.045);
      m.map!.offset.y = 0.003 * Math.sin(r.t * 3 + i);
    }
    for (const [i, b] of this.blocks.entries()) {
      b.position.z = ((d - i * 48 + 230) % (48 * this.blocks.length)) - 230;
    }
    const active = new Set<number>();
    let from = -24;
    for (const b of r.beats) {
      if (!b.width) continue;
      const to = b.at * speed;
      if (to >= d - 22 && from < d + 192) this.deck(from, to, r, active);
      from = to + b.width;
      if (from > d + 192) break;
    }
    if (from < d + 192) this.deck(from, Math.max(from + 215, r.duration * speed + 25), r, active);
    for (const [key, g] of this.roofs)
      if (!active.has(key)) {
        this.root.remove(g);
        this.roofs.delete(key);
        for (const o of g.children) {
          if (o instanceof T.InstancedMesh) o.dispose();
          if (o instanceof T.Mesh && o.geometry === plane && o.material !== landing) {
            if (o.material.map !== glowMap) o.material.map.dispose();
            o.material.dispose();
          }
        }
      }
  }
  deck(from: number, to: number, r: Run, active: Set<number>) {
    if (!Number.isFinite(to)) to = from + 260;
    active.add(to);
    if (!this.roofs.has(to)) {
      const g = building(from, to, Math.floor((from + 5) / speed / 60) % 6);
      this.root.add(g);
      this.roofs.set(to, g);
    }
    const block = this.roofs.get(to)!;
    block.position.z = r.distance - (from + to) / 2;
    // Independent roof heights across jumps. The chase camera and character
    // share a local origin while adjacent buildings rise or drop away.
    const incoming = from >= 0;
    const height = (d: number) => (d < 0 ? 0 : 1.4 * Math.sin(d * 0.079));
    let ground = 0;
    for (const gap of r.beats) {
      if (!gap.width) continue;
      const start = gap.at * speed;
      if (start > r.distance) break;
      const a = Math.min(1, (r.distance - start) / gap.width);
      ground += (height(start + gap.width) - ground) * a * a * (3 - 2 * a);
    }
    block.position.y = (incoming ? height(from) : 0) - ground;
  }
}

// The express runs one storey below the jumping surface. Its independent
// speed and lit windows provide parallax when the route moves onto trains.
export function express() {
  const g = new T.Group();
  for (let car = -2; car <= 4; car++) {
    const z = -car * 17;
    box(g, 0x8890b3, 0, 0, z, 3.3, 3.6, 16.6);
    box(g, ink, 0, -1.88, z, 3.24, 0.45, 16.6);
    box(g, 0x303b6d, 0, 1.81, z, 3.38, 0.16, 16.7);
    box(g, 0x373055, 0, 2, z, 2.6, 0.22, 5);
    for (const s of [-1, 1]) {
      box(g, 0xff4f5d, s * 1.66, -0.6, z, 0.03, 0.22, 16.4);
      for (let i = -4; i <= 4; i++) {
        box(g, ink, s * 1.665, 0.44, z + i * 1.75, 0.04, 1.45, 1.52);
        box(g, i % 3 === 0 ? 0xffbd77 : 0x8fc8e6, s * 1.69, 0.46, z + i * 1.75, 0.04, 1.22, 1.35);
      }
    }
    box(g, 0x10132d, 0, 0.49, z + 8.35, 3, 1.48, 0.12);
    for (const k of [-1, 1]) box(g, 0xffeaab, k, -0.85, z + 8.35, 0.4, 0.3, 0.12);
  }
  batch(g);
  return g;
}
