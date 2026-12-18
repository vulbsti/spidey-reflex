import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Run } from './run';

const loader = new GLTFLoader();
const cast = ['miles', 'gwen', 'goblin', 'octopus'] as const;
export function characters() {
  return Promise.all(
    cast.map(async (name) => new Figure((await loader.loadAsync('/' + name + '.glb')).scene, name)),
  );
}
export class Figure {
  root = new T.Group();
  body = new T.Group();
  chest: T.Object3D;
  head: T.Object3D;
  limbs;
  constructor(
    meshes: T.Group,
    readonly name: (typeof cast)[number],
  ) {
    this.root.add(this.body);
    meshes.traverse((m) => {
      if (!(m instanceof T.Mesh)) return;
      const mat = m.material as T.MeshStandardMaterial;
      const light: Record<string, number> = {
        lens: 1,
        red: 0.46,
        berry: 0.32,
        turquoise: 0.64,
        teal: 0.35,
        moss: 0.25,
      };
      mat.emissive.copy(mat.color).multiplyScalar(light[mat.name] ?? 0.095);
      mat.side = T.DoubleSide;
    });
    const attach = (name: string, parent: T.Object3D, x = 0, y = 0, z = 0) => {
      const part = meshes.getObjectByName(name)!.clone();
      part.position.set(x, y, z);
      parent.add(part);
      return part;
    };
    attach('Hip', this.body);
    this.chest = attach('Chest', this.body);
    this.head = attach('Mask', this.chest, 0, 0.71, -0.021);
    this.limbs = [-1, 1].map((k) => {
      const arm = attach('Arm', this.chest, k * (name === 'gwen' ? 0.191 : 0.213), 0.46);
      const hand = attach('Sleeve', arm, 0, -0.303);
      const leg = attach('Thigh', this.body, k * 0.088, -0.035);
      const shin = attach('Shin', leg, 0, -0.43);
      const boot = attach('Boot', shin, 0, -0.42);
      return { k, arm, hand, leg, shin, boot };
    });
    if (name === 'gwen') this.root.scale.set(0.96, 1, 0.96);
  }
  // Separate upper body, gaze, and weight-bearing leg. A rooftop lookout can
  // gesture toward Oscorp without disturbing planted feet.
  lookout(t: number, signal: number) {
    const gwen = this.name === 'gwen';
    const breath = 0.016 * Math.sin(t * 2 + (gwen ? 1 : 0));
    this.body.position.y = 0.992;
    this.body.rotation.set(0, 0, 0);
    this.chest.rotation.set(-0.06 + breath, gwen ? -0.14 : 0.18, -0.045);
    this.head.rotation.set(
      0.14 + breath,
      (gwen ? 0.29 : -0.24) + 0.35 * signal,
      0.075 * Math.sin(t),
    );
    for (const { k, arm, hand, leg, shin, boot } of this.limbs) {
      const point = k === -1 ? signal : 0;
      arm.rotation.set(-0.09 + 1.52 * point, 0, k * (0.19 + 0.44 * point + breath));
      hand.rotation.set(0.28 - 0.16 * point, 0, 0);
      leg.rotation.set(0.07 + k * 0.15, k * 0.07, k * 0.18);
      shin.rotation.x = -0.16;
      boot.rotation.x = 0.09 - k * 0.15;
    }
  }
  // Keep the fingertips on the side of the mask as the head turns.
  listen(amount: number) {
    const { arm, hand } = this.limbs[0];
    const down = new T.Vector3(0, -1, 0);
    const target = new T.Vector3(this.name === 'gwen' ? -0.19 : -0.125, 0.018, -0.024)
      .applyQuaternion(this.head.quaternion)
      .add(this.head.position)
      .sub(arm.position);
    const distance = target.length();
    const axis = target.clone().normalize();
    const upper = -hand.position.y,
      lower = 0.377;
    const along = (upper ** 2 - lower ** 2 + distance ** 2) / (2 * distance);
    const elbow = new T.Vector3(-0.68, 0, -1);
    elbow
      .addScaledVector(axis, -elbow.dot(axis))
      .setLength(Math.sqrt(Math.max(0, upper ** 2 - along ** 2)));
    elbow.addScaledVector(axis, along);
    const reach = new T.Quaternion().setFromUnitVectors(down, elbow.clone().normalize());
    const bend = new T.Quaternion().setFromUnitVectors(down, target.sub(elbow).normalize());
    arm.quaternion.slerp(reach, amount);
    hand.quaternion.slerp(reach.invert().multiply(bend), amount);
  }
  airborne(side: number, twist: number) {
    this.body.position.y = 0.96;
    this.body.rotation.set(-0.58, side * 0.25, side * 0.37 + twist);
    this.chest.rotation.set(-0.35, side * 0.2, 0);
    this.head.rotation.set(0.82, -side * 0.25, 0);
    for (const { k, arm, hand, leg, shin, boot } of this.limbs) {
      const reach = k === side;
      arm.rotation.set(reach ? 2.76 : -0.5, 0, k * (reach ? 0.61 : 1.28));
      hand.rotation.set(reach ? 0.17 : 0.32, 0, 0);
      leg.rotation.set(reach ? -0.41 : 1.93, 0, k * (reach ? 0.31 : 0.57));
      shin.rotation.x = reach ? -0.45 : -1.95;
      boot.rotation.x = -0.42;
    }
  }
  pose(r: Run, time: number, lean: number) {
    const gwen = this.name === 'gwen';
    const p = time * (gwen ? 15.5 : 14.7);
    const swing = r.flight?.kind === 'swing',
      jump = r.flight?.kind === 'jump';
    const reach = r.flight?.side ?? 1,
      phase = r.phase;
    const tuck = jump && r.flight?.beat?.kind === 'jump' ? Math.sin(Math.PI * phase) : 0;
    const stumble = Math.max(0, 1 - (r.t - r.miss) * 2);
    const run = !swing && !jump && !r.duck;
    this.body.position.y = r.duck ? 0.34 : run ? 0.958 + 0.047 * Math.cos(p * 2) : 0.98;
    this.body.rotation.set(
      swing ? 0.29 - 0.62 * phase : r.duck ? 0.32 : 0,
      0,
      -lean * 0.18 + stumble * 0.28,
    );
    if (tuck > 0) {
      const roll = phase * phase * (3 - 2 * phase) * Math.PI * 2;
      if (gwen) this.body.rotation.z = -roll;
      else this.body.rotation.x = -roll;
    }
    this.chest.rotation.set(
      r.duck ? 0.56 : swing ? 0.12 : jump ? -0.47 : -0.39 - stumble * 0.43,
      run ? 0.3 * Math.cos(p) : swing ? reach * 0.39 : 0,
      0,
    );
    // Snap the striking shoulder forward, keep the other glove in guard,
    // then unwind into the running cycle without freezing the legs.
    const age = r.strike && run ? r.t - r.strike.time : Infinity;
    const jab = Math.min(1, age / 0.085) * Math.max(0, Math.min(1, (0.37 - age) / 0.23));
    const side = r.strike?.side ?? 1;
    this.chest.rotation.y += (side * 0.53 - this.chest.rotation.y) * jab;
    this.chest.rotation.x -= jab * 0.12;
    this.head.rotation.set(-this.chest.rotation.x * 0.8, -0.6 * this.chest.rotation.y, 0);
    for (const { k, arm, hand, leg, shin, boot } of this.limbs) {
      const a = Math.sin(p) * k;
      const raised = k === (swing ? reach : -1);
      arm.rotation.set(
        r.duck ? -0.9 : swing ? (raised ? 2.94 : -1.1) : jump ? k * 0.62 : 0.15 - 0.99 * a,
        0,
        k *
          (r.duck
            ? 0.31
            : swing
              ? raised
                ? 0.37
                : 1.1
              : jump
                ? 1.23 - 0.77 * tuck
                : 0.27 + 0.12 * a),
      );
      hand.rotation.set(r.duck ? 0.38 : swing ? 0.16 : jump ? 0.28 + tuck : 0.94 + 0.48 * a, 0, 0);
      if (jab > 0) {
        const strike = k === side;
        arm.rotation.x += ((strike ? 2.02 : 0.64) - arm.rotation.x) * jab;
        arm.rotation.z += ((strike ? k * 0.27 : k * 0.45) - arm.rotation.z) * jab;
        hand.rotation.x += ((strike ? 0.12 : 2.02) - hand.rotation.x) * jab;
      }
      leg.rotation.set(
        r.duck
          ? raised
            ? 1.93
            : 1.46
          : jump || swing
            ? raised
              ? 1.48 + tuck * 0.53
              : -0.3 + 1.3 * tuck
            : 0.29 + a * 0.89,
        0,
        k * (jump || swing ? 0.29 : 0.065),
      );
      shin.rotation.x = r.duck
        ? raised
          ? -1.78
          : -0.21
        : jump || swing
          ? raised
            ? -1.64 - 0.59 * tuck
            : -1.04 - 0.68 * tuck
          : -0.16 - 0.54 * (1 - a) - 0.58 * Math.max(0, Math.cos(p) * k);
      boot.rotation.x = r.duck
        ? 0.42
        : jump || swing
          ? -0.45
          : -(leg.rotation.x + shin.rotation.x) * 0.48 - 0.21;
    }
  }
  grip(side: number) {
    return this.limbs[side > 0 ? 1 : 0].hand.localToWorld(new T.Vector3(0, -0.32, 0));
  }
}
