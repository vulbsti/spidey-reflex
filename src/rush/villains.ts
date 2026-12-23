import * as T from 'three';
import { box, glow, mesh } from './city';
import type { Figure } from './hero';

const armor = new T.MeshStandardMaterial({
  color: 0x473177,
  metalness: 0.22,
  roughness: 0.38,
  side: T.DoubleSide,
});
const rim = new T.MeshStandardMaterial({
  color: 0xaab7d6,
  metalness: 0.4,
  roughness: 0.31,
  side: T.DoubleSide,
});
const shell = new T.OctahedronGeometry(1, 0);
const sphere = new T.IcosahedronGeometry(1, 2);
export class Goblin {
  root = new T.Group();
  constructor(readonly rider: Figure) {
    const g = this.root;
    g.add(rider.root);
    rider.root.rotation.y = 0.23;
    mesh(g, shell, rim, 0, -0.04, -0.31, 0.41, 0.26, 0.96);
    mesh(g, shell, 0x17172c, 0, -0.071, -0.37, 0.37, 0.22, 0.95);
    mesh(g, shell, 0x98ff49, 0, -0.136, -0.7, 0.32, 0.098, 0.61);
    glow(g, 0x98ff49, 0, -0.1, -1.18, 1);
    for (const k of [-1, 1]) {
      const wing = new T.Group();
      wing.scale.x = k;
      g.add(wing);
      // Swept back aerofoil with a double bevel and pointed wing tips.
      const sections = [
        [0, 0.035, -0.82, 0.34],
        [0.39, 0.07, -0.65, 0.47],
        [0.97, 0.13, -0.46, 0.61],
        [1.5, -0.08, -0.09, 0.84],
        [1.69, -0.32, 0.22, 1],
        [1.87, -0.66, 0.51, 0.55],
      ];
      for (let i = 0; i < 4; i++) {
        const pos: number[] = [],
          index: number[] = [];
        sections.forEach(([x, y, z, end], j) => {
          for (const f of [
            [0, 0.13],
            [0.13, 0.86],
            [0.86, 1],
            [0, 1],
          ][i]) {
            pos.push(
              x,
              y + (i === 3 ? -0.073 : 0.066 * Math.sin(f * Math.PI)),
              z + f * (end - z),
            );
          }
          if (j) {
            const a = j * 2;
            index.push(a - 2, a - 1, a, a - 1, a + 1, a);
          }
        });
        const geo = new T.BufferGeometry();
        geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
        geo.setIndex(index);
        geo.computeVertexNormals();
        mesh(wing, geo, i === 1 ? armor : rim, 0, 0, 0);
      }
      for (const x of [0.42, 0.87, 1.33]) {
        mesh(wing, shell, rim, x, x === 1.33 ? 0.015 : 0.092, x * 0.39 - 0.55, 0.054, 0.08, 0.71);
      }
      mesh(wing, shell, 0x191832, 0.63, 0.06, 0.17, 0.21, 0.13, 0.57);
      mesh(wing, shell, 0x8bff4b, 0.63, 0.05, 0.9, 0.075, 0.066, 0.48);
      glow(wing, 0xabff63, 0.63, 0.05, 0.86, 0.96);
      box(wing, 0x101223, 0.34, 0.107, 0, 0.26, 0.06, 0.52);
    }
    const orb = mesh(
      rider.limbs[1].hand,
      sphere,
      0xff7021,
      0.02,
      -0.38,
      -0.085,
      0.106,
      0.11,
      0.105,
    );
    mesh(orb, sphere, 0xcaff59, 0, 0, -0.87, 0.49, 0.5, 0.38);
    glow(orb, 0xfd9d16, 0, 0, -1, 3.4);
  }
  pose(t: number) {
    const b = this.rider;
    const bob = 0.04 * Math.sin(t * 4);
    b.body.position.y = 0.852 + bob;
    b.chest.rotation.set(-0.54 + bob, -0.31, 0.06);
    b.head.rotation.set(0.41, 0.12, 0.05);
    for (const { k, leg, arm, hand, shin, boot } of b.limbs) {
      leg.rotation.set(0.91 + 0.17 * k - bob * 2, 0, k * 0.38);
      shin.rotation.x = -1.45 + bob * 4;
      boot.rotation.x = 0.54 - 0.17 * k - bob * 2;
      arm.rotation.set(k === 1 ? 0.58 : -0.41, 0, k * (0.99 + bob));
      hand.rotation.x = k === 1 ? 1.03 : 0.62;
    }
  }
}

type Sweep = { side: number; height: number; z: number };
class Tentacle {
  root = new T.Group();
  claw = new T.Group();
  path = new T.CubicBezierCurve3();
  segments = new T.InstancedMesh(new T.CylinderGeometry(0.105, 0.118, 1, 10), rim, 30);
  constructor() {
    const cuff = new T.MeshStandardMaterial({ color: 0x353163, roughness: 0.44 });
    this.segments.frustumCulled = false;
    this.root.add(this.segments, this.claw);
    const shaft = new T.InstancedMesh(new T.CylinderGeometry(0.081, 0.081, 1, 10), cuff, 30);
    shaft.frustumCulled = false;
    this.root.add(shaft);
    this.core = shaft;
    mesh(this.claw, sphere, armor, 0, 0, 0, 0.177, 0.18, 0.19);
    mesh(this.claw, sphere, 0xff446c, 0, 0, 0.165, 0.105, 0.1, 0.06);
    for (let i = 0; i < 3; i++) {
      const finger = new T.Group();
      this.claw.add(finger);
      finger.rotation.z = (2 * Math.PI * i) / 3;
      mesh(finger, shell, rim, 0, 0.19, 0.084, 0.08, 0.108, 0.221).rotation.x = -0.35;
      mesh(finger, shell, rim, 0, 0.18, 0.327, 0.048, 0.07, 0.19).rotation.x = 0.55;
    }
  }
  core: T.InstancedMesh;
  update(k: number, up: number, t: number, attack?: Sweep) {
    const { v0, v1, v2, v3 } = this.path;
    const wave = Math.sin(t * 2 + up + k);
    v0.set(k * 0.115, 1.29 + up * 0.158, 0.08);
    v1.set(k * 1.59, 1.42 + up * 0.15, 0.34);
    v2.set(k * (1.4 + wave * 0.21), 1.46 + up * 1.5, -0.14);
    v3.set(k * (0.92 + wave * 0.16), 1.3 + up * 0.78 + wave * 0.27, -0.85 + wave * 0.32);
    // An active arm reaches down to the roof, then travels across the
    // player's path. Its centreline is the exact height of the duck/vault cue.
    const worldToLocal = new T.Matrix4();
    const landing = new T.Vector3();
    if (attack) {
      this.root.updateWorldMatrix(true, false);
      worldToLocal.copy(this.root.matrixWorld).invert();
      landing.set(-4.42 * attack.side, attack.height, attack.z).applyMatrix4(worldToLocal);
      v1.set(-5.75 * attack.side, 3, attack.z).applyMatrix4(worldToLocal);
      v2.set(-5.1 * attack.side, attack.height, attack.z).applyMatrix4(worldToLocal);
      v3.copy(landing);
    }
    const pos = new T.Vector3(),
      prev = v0.clone(),
      upDir = new T.Vector3(0, 1, 0),
      temp = new T.Object3D();
    for (let i = 0; i < 30; i++) {
      const q = (i + 1) / 30;
      if (attack && q > 0.3) {
        const f = (q - 0.3) / 0.7;
        const extension = Math.max(0, Math.min(1, (attack.z + 47) / 29));
        pos.set(
          attack.side * (-4.42 + f * extension * 9.1),
          attack.height + 0.045 * Math.sin(t * 8 + i * 0.37),
          attack.z,
        );
        pos.applyMatrix4(worldToLocal);
      } else this.path.getPoint(attack ? q / 0.3 : q, pos);
      temp.position.lerpVectors(prev, pos, 0.5);
      const d = pos.distanceTo(prev);
      temp.quaternion.setFromUnitVectors(upDir, prev.sub(pos).normalize());
      temp.scale.setScalar(attack ? 1.47 : 1);
      temp.scale.y = d * 0.91;
      temp.updateMatrix();
      this.segments.setMatrixAt(i, temp.matrix);
      temp.scale.y = d * 1.15;
      temp.updateMatrix();
      this.core.setMatrixAt(i, temp.matrix);
      prev.copy(pos);
    }
    this.segments.instanceMatrix.needsUpdate = this.core.instanceMatrix.needsUpdate = true;
    this.claw.position.copy(pos);
    this.claw.lookAt(
      attack
        ? new T.Vector3(attack.side * 7, attack.height, attack.z + 0.2)
        : this.root.localToWorld(new T.Vector3(k * 0.19, 1.2, -2.3)),
    );
  }
}
export class Octopus {
  root = new T.Group();
  arms = Array.from({ length: 4 }, () => new Tentacle());
  constructor(readonly man: Figure) {
    this.root.add(man.root, ...this.arms.map((a) => a.root));
    for (const { k, arm, hand, leg, shin } of man.limbs) {
      arm.rotation.z = k * 0.23;
      hand.rotation.x = 0.25;
      leg.rotation.set(0.17 * k, 0, k * 0.17);
      shin.rotation.x = -0.19;
      for (const high of [0, 1])
        mesh(man.chest, sphere, armor, k * 0.123, 0.2 + high * 0.22, 0.1, 0.068, 0.065, 0.06);
    }
    man.body.position.y = 1;
    man.chest.rotation.x = -0.11;
  }
  pose(t: number, attack?: Sweep) {
    this.man.head.rotation.y = 0.23 * Math.sin(t * 2);
    for (const { k, leg, shin, arm, hand } of this.man.limbs) {
      const lift = 0.44 + 0.12 * Math.sin(t * 2);
      leg.rotation.x = k === 1 ? lift : 0.06;
      shin.rotation.x = k === 1 ? -0.91 : -0.46;
      arm.rotation.z = k * (0.53 + lift * 0.51);
      hand.rotation.x = lift + 0.35;
    }
    const index = attack?.side === 1 ? 2 : 3;
    this.arms.forEach((arm, i) =>
      arm.update(i % 2 ? 1 : -1, i < 2 ? 1 : -1, t, i === index ? attack : undefined),
    );
  }
}
