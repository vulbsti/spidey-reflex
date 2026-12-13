import * as T from 'three';
import { City, box, facadesReady, glow, mesh, shimmer } from './city';
import { characters, type Figure } from './hero';
import { Run, speed, targets, type Beat } from './run';
import { Goblin, Octopus } from './villains';
import { random, paint } from './paint';

const ink = 0x111029,
  magenta = 0xff287e,
  blue = 0x4aeaff;
const shell = new T.OctahedronGeometry(1, 0),
  joint = new T.IcosahedronGeometry(1, 1);
const clamp = (v: number) => Math.min(1, Math.max(0, v));
function drone() {
  const g = new T.Group();
  mesh(g, shell, 0x37224d, 0, 0, 0, 1, 0.62, 1.2);
  mesh(g, joint, ink, 0, 0, 0.42, 0.52, 0.52, 0.62);
  mesh(g, joint, magenta, 0, 0, 0.95, 0.33, 0.21, 0.18);
  glow(g, magenta, 0, 0, 1.15, 2.6);
  for (const k of [-1, 1]) {
    const wing = new T.Group();
    g.add(wing);
    wing.rotation.z = k * 0.31;
    mesh(wing, shell, 0x70336f, k * 1, 0, -0.28, 1.23, 0.29, 0.78);
    mesh(wing, shell, ink, k * 1.55, 0.07, 0, 0.85, 0.21, 0.62);
    box(wing, magenta, k * 1.17, 0.03, 0.43, 1.7, 0.075, 0.085);
    mesh(wing, shell, magenta, k * 2.06, 0.1, 0.36, 0.085, 0.098, 0.65);
  }
  return g;
}
function threat() {
  const g = new T.Group();
  const swarm = [drone(), drone()];
  g.add(...swarm);
  function update(b: Beat, r: Run, goblin: Goblin, ock: Octopus) {
    const z = (r.t - b.at) * speed;
    const safe = targets[b.kind];

    g.position.z = z;
    if (safe !== undefined) {
      const blocked = [-1, 0, 1].filter((l) => l !== safe);
      swarm.forEach((d, i) => {
        const attack = i === 0 && z > -46 && z < 4 && !goblin.root.visible;
        d.visible = !attack;
        if (attack) {
          const o = goblin.root;
          o.visible = true;
          const approach = clamp((-z - 9) / 37);
          o.position.set(blocked[i] * 2.55, 0.74 + approach * 6 + 0.12 * Math.sin(r.t * 4), z);
          o.scale.setScalar(0.75);
          o.rotation.set(0.04, Math.PI, -0.16 * Math.sin(r.t * 3));
          goblin.pose(r.t);
        }
        d.position.set(
          blocked[i] * 2.55,
          1.24 + Math.sin(r.t * 5 + i) * 0.14 + Math.max(0, -z - 14) * 0.12,
          0,
        );
        d.rotation.z = 0.14 * Math.sin(r.t * 4 + i);
        d.scale.setScalar(0.63);
      });
    } else {
      for (const d of swarm) d.visible = false;
      if (z > -48 && z < 5 && !ock.root.visible) {
        const o = ock.root;
        o.visible = true;
        o.position.set(-b.side * 5.9, 2.15 + 0.2 * Math.sin(3 * r.t), z - 0.65);
        o.rotation.set(0, Math.PI + b.side * 0.71, 0);
        o.scale.setScalar(1.48);
        ock.pose(r.t, { side: b.side, height: b.kind === 'slide' ? 1.58 : 0.54, z });
      }
    }
  }
  return { g, update };
}
function rift() {
  const g = new T.Group();
  const rnd = random(8);
  mesh(g, new T.CircleGeometry(15, 60), 0x260e47, 0, 0, 0);
  for (let i = 0; i < 12; i++) {
    const arc = new T.TorusGeometry(14 + rnd() * 4, 0.1 + rnd() * 0.44, 5, 55, 2 + rnd() * 3.5);
    mesh(g, arc, [magenta, 0xff86bd, 0x6d35e9, 0xff3679][i % 4], 0, 0, i * 0.06).rotation.z =
      i * 2.76;
  }
  for (let i = 0; i < 50; i++) {
    const a = rnd() * 6.28,
      rad = 17 + rnd() * 7;
    mesh(
      g,
      shell,
      i % 2 ? magenta : 0xa57aff,
      Math.cos(a) * rad,
      Math.sin(a) * rad,
      1,
      rnd() * 3,
      0.13,
      0.1,
    ).rotation.z = a + 0.75;
  }
  glow(g, magenta, 0, 0, 2, 82);
  glow(g, 0xb244ff, 0, 0, 3, 47);
  return g;
}

function sign(width: number, height: number, word = 'OSCORP') {
  const map = paint(768, 160, (c) => {
    c.fillStyle = '#051c28';
    c.fillRect(0, 0, 768, 160);
    c.fillStyle = '#66ffbf';
    c.font = 'italic 1000 143px Arial';
    c.textAlign = 'center';
    c.fillText(word, 384, 132, 713);
    c.fillRect(0, 154, 768, 6);
  });
  return new T.Mesh(
    new T.PlaneGeometry(width, height),
    new T.MeshBasicMaterial({ map, fog: false }),
  );
}
function tower() {
  const g = new T.Group();
  for (let i = 0; i < 5; i++) {
    const w = 20 - 3 * i,
      y = 5 + i * 7;
    box(g, shimmer, 0, y - 39, 0, w, 78, w);
    for (const k of [-1, 1]) box(g, blue, k * (w / 2 - 0.3), y - 12, w / 2 + 0.1, 0.35, 24, 0.4);
    box(g, 0xabefff, 0, y, w / 2, w, 0.3, 0.4);
  }
  box(g, blue, 0, 39, 0, 0.35, 18, 0.35);
  glow(g, 0x54ffbb, 0, 42, 0, 28);
  const label = sign(18, 2.3);
  label.name = 'tower-sign';
  label.position.set(0, 9.3, 8.64);
  g.add(label);
  return g;
}
function electric() {
  const geom = new T.BufferGeometry();
  geom.setAttribute('position', new T.BufferAttribute(new Float32Array(3 * 121), 3));
  const line = new T.Line(geom, new T.LineBasicMaterial({ color: 0xff4eb8 }));
  line.frustumCulled = false;
  return line;
}
export class Scene {
  renderer: T.WebGLRenderer;
  world = new T.Scene();
  cam = new T.PerspectiveCamera(59, 1, 0.085, 390);
  city = new City();
  portal = rift();
  goal = tower();
  cutoff = new T.Group();
  goblin!: Goblin;
  octopus!: Octopus;
  cable = electric();
  supportWeb = electric();
  partnerShadow = this.shadowCopy();
  private shadowCopy() {
    const shadow = mesh(
      this.world,
      new T.CircleGeometry(1, 20),
      new T.MeshBasicMaterial({ color: 0x06071c, transparent: true, opacity: 0.66 }),
      0,
      0.038,
      0,
      0.36,
      0.25,
      1,
    );
    shadow.rotation.x = -Math.PI / 2;
    return shadow;
  }
  private web(line: ReturnType<typeof electric>, from: T.Vector3, to: T.Vector3) {
    const a = line.geometry.attributes.position;
    line.visible = true;
    for (let i = 0; i <= 120; i++) {
      const q = i / 120;
      a.setXYZ(
        i,
        from.x + (to.x - from.x) * q,
        from.y + (to.y - from.y) * q,
        from.z + (to.z - from.z) * q,
      );
    }
    a.needsUpdate = true;
  }
  wave = [electric(), electric(), electric()];
  threats = Array.from({ length: 4 }, threat);
  shadow = mesh(
    this.world,
    new T.CircleGeometry(1, 24),
    new T.MeshBasicMaterial({ color: 0x06071c, transparent: true, opacity: 0.73 }),
    0,
    0.045,
    0,
    0.47,
    0.91,
    1,
  );
  sky = new T.Texture();
  heroes!: Figure[];
  ready: Promise<void>;
  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new T.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.sky.colorSpace = T.SRGBColorSpace;
    this.world.background = this.sky;
    this.world.backgroundIntensity = 0.43;
    this.world.fog = new T.FogExp2(0x392d71, 0.0073);
    for (const k of [-1, 1]) {
      box(this.cutoff, 0x172654, 4 * k, 3, 0, 0.58, 6, 0.68);
      box(this.cutoff, blue, 4 * k, 3, 0.35, 0.32, 6, 0.05);
      glow(this.cutoff, blue, 4 * k, 5, 0, 6);
    }
    box(this.cutoff, ink, 0, 6, 0, 9, 1, 1);
    box(this.cutoff, blue, 0, 5.8, 0.52, 8, 0.13, 0.09);
    for (let j = 0; j < 5; j++) box(this.cutoff, blue, 0, 0.025, j * 0.38, 6, 0.04, 0.09);
    this.world.add(
      this.cutoff,
      this.city.root,
      this.portal,
      this.goal,

      this.cable,
      this.supportWeb,
      ...this.wave,
      ...this.threats.map((t) => t.g),
    );
    this.cable.material.color.setHex(0xd6ffff);
    this.supportWeb.material.color.setHex(0xd6ffff);
    this.shadow.rotation.x = -Math.PI / 2;
    const rim = new T.DirectionalLight(0x6be6ff, 3.1);
    rim.position.set(4, 5, -4);
    const kick = new T.DirectionalLight(0xff87bd, 2.5);
    kick.position.set(-4, 2, 1);
    this.world.add(rim, kick, new T.HemisphereLight(0xfff1ff, 0xbda2ed, 1.65));
    const gate = sign(5.5, 1.14, 'GRID CUTOFF');
    gate.position.set(0, 6, 0.55);
    this.cutoff.add(gate);
    this.ready = Promise.all([
      characters(),
      new T.ImageLoader().loadAsync('/sky.png'),
      facadesReady,
    ]).then(([[miles, gwen, goblin, ock], sky]) => {
      this.sky.image = sky;
      this.sky.needsUpdate = true;
      this.heroes = [miles, gwen];
      this.goblin = new Goblin(goblin);
      this.octopus = new Octopus(ock);
      this.world.add(miles.root, gwen.root, this.goblin.root, this.octopus.root);
    });
    this.resize();
  }
  resize() {
    const w = innerWidth,
      h = innerHeight;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.65, Math.sqrt(3400000 / (w * h))));
    this.renderer.setSize(w, h, false);
    this.cam.aspect = w / h;
    const crop = Math.min(1, ((w / h) * 9) / 16);
    this.sky.repeat.x = crop;
    this.sky.offset.x = (1 - crop) / 2;
    this.cam.updateProjectionMatrix();
  }
  // A real-time character select keeps the menu and playable costumes identical.
  title(r: Run, chosen: number) {
    this.city.update(r);
    this.goblin.root.visible = this.octopus.root.visible = this.cutoff.visible = false;
    this.partnerShadow.visible = this.cable.visible = this.shadow.visible = false;
    this.world.backgroundIntensity = 0.55;
    this.sky.offset.y = 0;
    for (const t of this.threats) t.g.visible = false;
    for (const w of this.wave) w.visible = false;
    this.portal.visible = false;
    this.goal.visible = false;

    const narrow = this.cam.aspect < 1.12 || innerWidth <= 760;
    const lead = this.heroes[chosen],
      other = this.heroes[1 - chosen];
    lead.root.visible = other.root.visible = true;
    this.cam.fov = 42;
    const depth = narrow ? 3.45 : 2.96;
    const hw = depth * Math.tan((21 * Math.PI) / 180) * this.cam.aspect;
    lead.root.position.set(hw * (narrow ? 0.24 : 0.53), narrow ? 0.69 : 0, 0);
    lead.root.rotation.y = Math.PI + 0.36;
    lead.airborne(-1, -0.25);
    other.root.position.set(hw * (narrow ? -0.39 : 0.25), narrow ? 1.0 : 0.43, -1.13);
    other.root.rotation.y = Math.PI - 0.26;
    other.airborne(1, 0.2);
    this.web(this.supportWeb, other.grip(1), new T.Vector3(-0.18, 7, -1));
    this.web(this.cable, lead.grip(-1), new T.Vector3(hw * 1.4, 5, -1));
    this.cam.position.set(0, 1.1, depth);
    this.cam.lookAt(0, 1.1, 0);
    this.cam.updateProjectionMatrix();
    this.renderer.render(this.world, this.cam);
  }
  render(r: Run, clock: number, intro: number | null, endTime = 0) {
    const opening = intro !== null,
      win = r.victory;
    const t = intro ?? clock;
    this.city.update(r);

    const boss = this.goblin.root,
      doc = this.octopus.root;
    boss.visible = doc.visible = false;
    let used = 0;
    for (const b of r.beats) {
      if (
        opening ||
        win ||
        b.width ||
        b.at < r.t - 0.45 ||
        b.at > r.t + 6 ||
        used >= this.threats.length
      )
        continue;
      const item = this.threats[used++];
      item.g.visible = !opening && !win;
      item.update(b, r, this.goblin, this.octopus);
    }
    for (const q of this.threats.slice(used)) q.g.visible = false;
    this.portal.visible = !win && (opening || r.mode !== 'Workout');
    this.portal.position.set(opening ? -4 : 10 * Math.cos(t * 0.062), 29, opening ? -64 : -96);
    this.portal.scale.setScalar(
      opening
        ? clamp((t - 2.8) / 1.8)
        : (0.46 + 0.055 * Math.sin(t * 4)) * (1 + clamp((r.t - r.duration + 14) / 10)),
    );
    this.portal.rotation.z = t * 0.43;
    const closing = clamp((r.t - r.duration + 25) / 25);
    this.goal.position.set(-2, -4, -163 + 50 * clamp(r.t / r.duration) + closing * 58);
    this.cutoff.visible = !win && r.duration - r.t < 12;
    this.cutoff.position.z = (r.t - r.duration) * speed;
    this.goal.scale.y = 1.9;
    if (opening && t >= 9) {
      this.goal.position.y = 2;
      this.portal.position.y += 4;
    }
    this.goal.visible = !win;
    this.goal.getObjectByName('tower-sign')!.visible = r.duration - r.t > 3;
    this.world.backgroundIntensity = win ? 0.87 : 0.47;
    this.sky.offset.y = opening ? -0.022 : 0;

    for (const [j, w] of this.wave.entries()) {
      w.visible = !win && (!opening || t > 3);
      const a = w.geometry.attributes.position;
      for (let i = 0; i < 121; i++) {
        const f = i / 120;
        const y = Math.sin(f * 30 + t * 3 + j) * 0.62 + Math.cos(i * 74 + t * 11) * 0.26;
        a.setXYZ(
          i,
          (f - 0.5) * 100,
          y + j * 0.48 + (opening ? 10 : 4),
          opening
            ? -84 + (t - 3) * 9
            : 6 - Math.abs(f - 0.5) * (42 + (r.hits % 3) * 16) + Math.sin(f * 44 + t),
        );
      }
      a.needsUpdate = true;
    }
    const lead = this.heroes[r.hero],
      partner = this.heroes[1 - r.hero];
    const swing = r.flight?.kind === 'swing';
    const f = swing ? Math.sin(r.phase * Math.PI) : 0;
    const roll = r.t - r.swap;
    const lean = r.intent?.active ? r.intent.dxNorm * 0.22 : 0;
    const arc = swing ? r.flight!.side * f * 2.18 : 0;
    const x = r.x + lean + arc;
    lead.root.position.set(x, r.y, 0);
    lead.root.rotation.y = win ? Math.PI : 0;
    lead.root.visible = !(r.t - r.miss < 0.6 && Math.floor(t * 14) % 3 === 0);
    // The partner swings in to cover a crossing and leaves on a different line.
    const alongside = r.t % 30;
    const pass = clamp((alongside - 26.5) / 3.5);
    partner.root.visible = win || roll < 1 || pass > 0;
    partner.root.position.set(
      x + (x > 0 ? -1 : 1) * (roll < 1 ? 1 + roll * 6 : 3.5),
      r.y + (roll < 1 ? roll * 6 : 7 - 5 * Math.sin(pass * Math.PI)),
      roll < 1 ? -roll * 6 : -1.5 - pass * 12,
    );
    partner.root.rotation.y = win ? Math.PI : 0;
    if (win) {
      lead.lookout(t, 0);
      partner.lookout(t, 0.25);
    } else {
      lead.pose(r, t, (r.lane * 2.55 - x) * 0.62 + lean);
      if (partner.root.visible) partner.airborne(x > 0 ? -1 : 1, 0);
    }
    this.partnerShadow.visible = false;
    this.supportWeb.visible = false;
    this.shadow.visible = !opening && r.y > -0.1 && !swing && r.flight?.beat === undefined;
    this.shadow.position.set(x, 0.045, 0);
    this.shadow.scale.set(0.34 + r.y * 0.025, 0.59 + r.y * 0.025, 1);
    if (win) this.shadow.visible = false;
    this.cable.visible = swing && !opening;
    if (swing)
      this.web(
        this.cable,
        lead.grip(r.flight!.side),
        new T.Vector3(r.flight!.side * 13, 25, (r.t - r.flight!.beat!.at) * speed - 21),
      );
    if (!opening && !win && partner.root.visible) {
      const side = x > 0 ? -1 : 1;
      this.web(this.supportWeb, partner.grip(side), new T.Vector3(side * 14, 23, -14));
    }
    const impact = Math.max(0, 1 - (r.t - r.miss) * 3);
    const camera = this.cam;
    const portrait = Math.max(0, 1 - this.cam.aspect);
    camera.fov = 59 + f * 13 + portrait * 36;
    camera.position.set(
      x * 0.67 + arc * 0.52 + impact * 0.14 * Math.sin(t * 80),
      2.78 + r.y * (swing ? 0.82 : 0.6) + impact * 0.14 * Math.cos(t * 50),
      4.55 + f * 2.2 + portrait * 2.8,
    );
    camera.lookAt(x * 0.36, 1.5 + r.y * 0.65 - f * 5, -6.5);
    if (opening) {
      lead.root.visible = partner.root.visible = t >= 9;
      camera.fov = 47 + portrait * 42;
      if (t < 3.4) {
        camera.position.set(4 * Math.sin(t * 0.59), 16 - t * 1.4, 8 - t * 4);
        camera.lookAt(-4, 19 + t * 2, -72);
      } else if (t < 6.1) {
        const u = (t - 3.4) / 2.7;
        boss.visible = true;
        boss.scale.setScalar(1.15);
        boss.rotation.set(0.14, Math.PI - 0.23, 0.28 * Math.sin(t * 3));
        boss.position.set(-4 + u * 3, 23 - u * 3, -24 + u * 8.4);
        this.goblin.pose(t);
        camera.position.set(-2, 22 - u * 2, -12 + portrait * 2);
        camera.lookAt(boss.position.x, boss.position.y + 0.66, boss.position.z);
      } else if (t < 9) {
        const u = (t - 6.1) / 2.9;
        doc.visible = true;
        doc.position.set(0, 4 + 0.18 * Math.sin(t * 2), -15);
        doc.rotation.set(0, Math.PI, 0);
        doc.scale.setScalar(1.21);
        this.octopus.pose(t);
        camera.position.set(-1.45 + u * 2.3, 5.4, -9.22 - u * 0.82 + portrait * 1.2);
        camera.lookAt(0, 5.51, -15);
      } else if (t < 13.6) {
        const u = (t - 9) / 4.6;
        // One teammate keeps watch while the other identifies the cutoff.
        lead.root.position.set(0.54, 0, -0.1);
        partner.root.position.set(-0.56, 0, -0.63);
        lead.root.rotation.y = Math.PI + 0.32 - 0.5 * u;
        partner.root.rotation.y = Math.PI - 0.21;
        this.shadow.visible = this.partnerShadow.visible = true;
        this.shadow.scale.set(0.36, 0.25, 1);
        this.shadow.position.set(0.54, 0.04, -0.1);
        this.partnerShadow.position.set(-0.56, 0.04, -0.63);
        lead.lookout(t, 0);
        // Listen in on the emergency channel, then turn toward the tower.
        const listen = clamp((0.86 - u) * 6);
        const turn = clamp((u - 0.52) * 4);
        lead.head.rotation.y = -0.25 - 0.54 * turn;
        lead.chest.rotation.x -= 0.17 * listen;
        lead.chest.rotation.y = -0.14 - 0.19 * turn;
        lead.listen(listen);
        partner.lookout(t, 0);
        partner.head.rotation.y = 0.32 + 0.26 * turn;
        partner.chest.rotation.y = 0.46 + 0.11 * turn;
        partner.limbs[1].arm.rotation.x = -0.53;
        partner.limbs[1].hand.rotation.x = 1.1;
        partner.limbs[0].arm.rotation.set(0.31 + 0.6 * turn, 0, -0.27 - 0.32 * turn);
        partner.limbs[0].hand.rotation.x = 0.64;
        camera.position.set(0.27 - u * 0.48, 1.55, 2.19 - u * 0.31 + portrait * 2.45);
        camera.lookAt(0, 1.4, -0.38);
      } else {
        const u = clamp((t - 13.6) / 2.4);
        const fly = clamp(u * 1.4);
        partner.root.position.set(-1.2 - 5 * fly, 6 * fly, -1 - 14 * fly);
        partner.root.rotation.y = 0.36;
        partner.airborne(-1, 0.3 * fly);
        this.web(this.supportWeb, partner.grip(-1), new T.Vector3(-13, 22, -17));
        const launch = clamp((u - 0.18) / 0.82);
        const arc = Math.sin(launch * Math.PI);
        lead.root.position.set(1 - launch, arc * 2.4, 3 * (1 - launch));
        lead.root.rotation.y = -0.26 * (1 - launch);
        lead.airborne(1, 0.4 * arc);
        if (launch < 0.78) this.web(this.cable, lead.grip(1), new T.Vector3(12, 18, -15));
        if (launch > 0.92) lead.pose(r, t, 0);
        camera.fov += 12 * u;
        camera.position.set((1 - u) * 2, 2.78 + arc * 1.8, 4.55 + (1 - u) * 3);
        camera.lookAt(0, 1.5 + arc * 1.5, -6.5 * u);
      }
    }
    if (win) {
      lead.root.position.set(-0.69, 0, 0);
      partner.root.position.set(0.74, 0, 0);
      this.shadow.visible = this.partnerShadow.visible = true;
      this.shadow.scale.set(0.36, 0.25, 1);
      this.shadow.position.set(-0.69, 0.04, 0);
      this.partnerShadow.position.set(0.74, 0.04, 0);
      camera.position.set(Math.sin(endTime * 0.3) - 1.45, 1.24, 4.3);
      camera.lookAt(-1.45, 1.22, 0);
    }
    camera.rotation.z += f * 0.12 * (r.flight?.side ?? 1);
    camera.updateProjectionMatrix();
    this.renderer.render(this.world, camera);
  }
}
