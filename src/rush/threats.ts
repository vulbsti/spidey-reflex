import * as T from 'three';
import { box, glow, mesh } from './city';
import { speed, targets, type Beat, type Run } from './run';
import type { Goblin, Octopus } from './villains';

const ink = 0x100e27,
  coral = 0xff315f,
  ice = 0x4afaff;
const shell = new T.OctahedronGeometry(1, 0);
const hub = new T.IcosahedronGeometry(1, 1);
const lock = new T.TorusGeometry(0.53, 0.044, 5, 28);
const arc = new T.TorusGeometry(0.73, 0.046, 5, 9, 1.01);
const clamp = (v: number) => Math.min(1, Math.max(0, v));

// The magenta drone always comes straight for the runner. The rider's
// fly-by has a lane-wide hazard instead, with a clear gap to step through.
function drone() {
  const g = new T.Group();
  mesh(g, shell, 0x432055, 0, 0, 0, 1, 0.62, 1.2);
  mesh(g, hub, ink, 0, 0, 0.48, 0.65, 0.65, 0.65);
  mesh(g, hub, ice, 0, 0, 1, 0.27, 0.27, 0.18);
  mesh(g, lock, 0xffffff, 0, 0, 1.1);
  glow(g, ice, 0, 0, 1.22, 1.9);
  const reticle = new T.Group();
  g.add(reticle);
  for (let i = 0; i < 4; i++) mesh(reticle, arc, ice, 0, 0, 1.15).rotation.z = (i * Math.PI) / 2;
  const wings = [-1, 1].map((k) => {
    const wing = new T.Group();
    g.add(wing);
    wing.rotation.z = k * 0.31;
    mesh(wing, shell, 0x872756, k, 0, -0.28, 1.23, 0.29, 0.78);
    mesh(wing, shell, ink, k * 1.55, 0.07, 0, 0.85, 0.21, 0.62);
    box(wing, coral, k * 1.17, 0.03, 0.43, 1.7, 0.075, 0.085);
    mesh(wing, shell, coral, k * 2.06, 0.1, 0.36, 0.085, 0.098, 0.65);
    return wing;
  });
  const burst = new T.Group();
  const flash = glow(burst, 0xffdb6a, 0, 0, 0.5, 3);
  const ring = mesh(burst, lock, 0xffef55, 0, 0, 0.5);
  const fragments = Array.from({ length: 14 }, (_, i) =>
    mesh(burst, shell, [ice, 0xffef55, coral, 0xffffff][i % 4], 0, 0, 0),
  );
  g.add(burst);
  g.scale.setScalar(0.61);
  function update(r: Run, b: Beat) {
    const hit = r.strike?.beat === b ? r.strike : undefined;
    const elapsed = hit ? r.t - hit.time : 0;
    const eta = b.at - r.t;
    const closing = clamp((eta - 0.52) / 1.5);
    const distance = 1.35 + 1.7 * eta + 9 * Math.max(0, eta - 0.55) ** 2;
    const snap = hit ? clamp(elapsed / 0.08) : 0;
    g.position.set(
      (hit?.x ?? r.x) + b.side * closing * 3.6,
      1.36 + closing * 3.2 + 0.06 * Math.sin(r.t * 8),
      hit ? -distance * (1 - snap) - 1.42 * snap : -distance + Math.max(0, -eta) * 16,
    );
    g.rotation.z = b.side * closing * 0.55 + 0.06 * Math.sin(r.t * 5);
    reticle.rotation.z = r.t * 2.8;
    reticle.scale.setScalar(1 + clamp(eta - 0.7) * 0.85);
    const age = elapsed - 0.075;
    const exploded = !!hit && age >= 0;
    for (const child of g.children) child.visible = !exploded;
    burst.visible = exploded && age < 0.4;
    for (let i = 0; i < wings.length; i++) {
      const k = i ? 1 : -1;
      const wing = wings[i];
      wing.visible = age < 0.4;
      const t = Math.max(0, age);
      wing.position.set(k * t * 12, t * (4 - 18 * t), -t * 5);
      wing.rotation.set(t * 11, -k * t * 7, k * (0.31 + t * 8));
      wing.scale.setScalar(1 - clamp(t / 0.4));
    }
    if (!burst.visible) return;
    flash.material.opacity = 1 - clamp(age / 0.16);
    ring.visible = age < 0.16;
    ring.scale.setScalar(1 + age * 26);
    fragments.forEach((part, i) => {
      const theta = i * 2.4;
      const radius = 0.48 + age * (9 + (i % 5) * 2);
      part.position.set(
        radius * Math.cos(theta),
        radius * Math.sin(theta) - 13 * age ** 2,
        age * ((i % 3) - 1) * 5,
      );
      part.rotation.z = theta;
      part.scale.set(0.5 * (1 - age / 0.4), 0.075, 0.1);
    });
  }
  return { g, update };
}

// The low rail has a solid top edge and upward chevrons. The rider's
// crossed red beams stay at torso height, even before he comes into view.
function laneBlock() {
  const root = new T.Group();
  const beams = new T.Group();
  const rail = new T.Group();
  root.add(beams, rail);
  for (const y of [0.48, 1.35]) {
    box(beams, coral, 0, y, 0, 2.45, 0.07, 0.06);
    box(beams, 0xffbfd4, 0, y, 0.04, 2.45, 0.024, 0.02);
  }
  for (const k of [-1, 1]) box(beams, coral, 0, 0.9, 0, 0.85, 0.11, 0.08).rotation.z = k * 0.8;

  const amber = 0xffae24;
  box(rail, ink, 0, 0.31, 0, 2.49, 0.5, 0.24);
  box(rail, amber, 0, 0.56, 0, 2.49, 0.09, 0.28);
  box(rail, 0xffec90, 0, 0.61, 0, 2.49, 0.025, 0.27);
  for (const k of [-1, 1]) {
    box(rail, 0x302541, k * 1.08, 0.16, 0, 0.22, 0.32, 0.56);
    for (const x of [0.6, 0.92])
      box(rail, amber, k * x, 0.31, 0.13, 0.14, 0.39, 0.02).rotation.z = k * 0.56;
    box(rail, 0xfff8c7, k * 0.14, 0.3, 0.14, 0.4, 0.1, 0.04).rotation.z = -k * 0.65;
  }
  return { root, beams, rail };
}

export function threat() {
  const g = new T.Group();
  const bot = drone();
  const sweep = new T.Group();
  const danger = [laneBlock(), laneBlock()];
  for (const gate of danger) sweep.add(gate.root);
  const opening = new T.Group();
  for (const k of [-1, 1])
    box(opening, ice, 0.34 * k, 0.06, 0, 0.95, 0.028, 0.19).rotation.y = -k * 0.65;
  sweep.add(opening);
  g.add(bot.g, sweep);
  function update(b: Beat, r: Run, goblin: Goblin, ock: Octopus) {
    const z = (r.t - b.at) * speed;
    const safe = targets[b.kind];
    sweep.visible = safe !== undefined;
    bot.g.visible = b.kind === 'punch' && z > -37;
    if (b.kind === 'punch') {
      if (bot.g.visible) bot.update(r, b);
    } else if (safe !== undefined) {
      const blocked = [-1, 0, 1].filter((l) => l !== safe);
      sweep.position.z = z;
      opening.position.x = safe * 2.55;
      danger.forEach(({ root, beams, rail }, i) => {
        root.position.x = blocked[i] * 2.55;
        beams.visible = !b.low;
        rail.visible = !!b.low;
      });
      if (!b.low && z > -46 && z < 4 && !goblin.root.visible) {
        const o = goblin.root;
        o.visible = true;
        const approach = clamp((-z - 9) / 37);
        o.position.set(
          blocked.includes(0) ? 0 : -b.side * 2.55,
          0.84 + approach * 6 + 0.12 * Math.sin(r.t * 4),
          z + 0.15,
        );
        o.scale.setScalar(0.75);
        o.rotation.set(0.04, Math.PI, -0.16 * Math.sin(r.t * 3));
        goblin.pose(r.t);
      }
    } else if (z > -48 && z < 5 && !ock.root.visible) {
      const o = ock.root;
      o.visible = true;
      o.position.set(-b.side * 5.9, 2.15 + 0.2 * Math.sin(3 * r.t), z - 0.65);
      o.rotation.set(0, Math.PI + b.side * 0.71, 0);
      o.scale.setScalar(1.48);
      ock.pose(r.t, { side: b.side, height: b.kind === 'slide' ? 1.58 : 0.54, z });
    }
  }
  return { g, update };
}
