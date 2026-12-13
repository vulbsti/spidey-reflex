import * as THREE from 'three';

export const LANE_WIDTH = 2.65;

export type ObstacleKind = 'low' | 'high' | 'tall' | 'breakable' | 'chasm';

export interface ObstacleVisual {
  id: number;
  kind: ObstacleKind;
  lanes: number[]; // e.g. [-1], [0], [-1, 0, 1]
  z: number;
  depth: number;
  cleared?: boolean;
  anchorY?: number; // overhead grapple ring height for 'chasm'
  cueMeshes?: THREE.Mesh[];
  mesh: THREE.Group;
}

export interface CoinVisual {
  id: number;
  lane: number;
  y: number;
  z: number;
  collected: boolean;
  mesh: THREE.Mesh;
}

interface BurstParticle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
}

export interface PlayerVisualState {
  x: number;
  leanOffset: number; // immediate subtle visual shift from live shoulders (hitbox stays safe!)
  y: number;
  vx: number;
  vy: number;
  isDucking: boolean;
  isGrounded: boolean;
  isSwinging: boolean;
  swingAnchorZ: number | null; // Z position of overhead grapple ring while web-swinging
  swingAnchorY: number;
  punchTimer: number; // >0 animates punch thrust
  punchHand: 'left' | 'right';
  speed: number;
  runTime: number;
  invulnTimer: number; // >0 blinks character during post-stumble invulnerability
}

/**
 * Stylized 3D Three.js endless runner renderer.
 * Features a glowing neon cyber-temple highway, articulated runner avatar,
 * unmistakably color/shape-coded obstacles, coins, speed pylons, and burst particles.
 */
export class RunnerScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;

  private readonly worldGroup = new THREE.Group();
  private readonly trackSegments: THREE.Group[] = [];
  private readonly sidePylons: THREE.Group[] = [];
  private readonly speedStars: THREE.Points;

  // Player articulated parts
  private readonly playerGroup = new THREE.Group();
  private readonly bodyRig = new THREE.Group();
  private readonly headMesh: THREE.Mesh;
  private readonly torsoMesh: THREE.Mesh;
  private readonly leftArm: THREE.Mesh;
  private readonly rightArm: THREE.Mesh;
  private readonly leftLeg: THREE.Mesh;
  private readonly rightLeg: THREE.Mesh;
  private readonly shadowBlob: THREE.Mesh;
  private readonly webTetherMesh: THREE.Mesh;

  // Shared geometries & materials for zero-hitch spawning
  private readonly coinGeom = new THREE.OctahedronGeometry(0.42, 0);
  private readonly coinMat = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.75,
    metalness: 0.7,
    roughness: 0.2,
  });

  private readonly lowBarMat = new THREE.MeshStandardMaterial({
    color: 0xfb923c,
    emissive: 0xf97316,
    emissiveIntensity: 0.85,
    roughness: 0.25,
    metalness: 0.3,
  });

  private readonly highBeamMat = new THREE.MeshStandardMaterial({
    color: 0xec4899,
    emissive: 0xd946ef,
    emissiveIntensity: 0.9,
    roughness: 0.2,
    metalness: 0.4,
  });

  private readonly tallBlockMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0x991b1b,
    emissiveIntensity: 0.5,
    roughness: 0.3,
    metalness: 0.55,
  });

  private readonly darkMetalMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.5,
    metalness: 0.7,
  });

  private readonly chevronGeom = new THREE.ConeGeometry(0.28, 0.44, 3);
  private readonly punchReticleGeom = new THREE.OctahedronGeometry(0.42, 0);
  private readonly grappleRingGeom = new THREE.TorusGeometry(0.85, 0.12, 10, 28);
  private readonly jumpCueMat = new THREE.MeshBasicMaterial({
    color: 0x34d399,
  });
  private readonly duckCueMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
  });
  private readonly crystalWallMat = new THREE.MeshStandardMaterial({
    color: 0xfde047,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.72,
    transparent: true,
    opacity: 0.78,
    roughness: 0.15,
    metalness: 0.35,
  });
  private readonly crystalCrackMat = new THREE.MeshBasicMaterial({
    color: 0xfffbeb,
  });
  private readonly chasmVoidMat = new THREE.MeshStandardMaterial({
    color: 0x020617,
    emissive: 0x4c1d95,
    emissiveIntensity: 0.6,
    roughness: 0.8,
  });
  private readonly grappleRingMat = new THREE.MeshStandardMaterial({
    color: 0xc084fc,
    emissive: 0xa855f7,
    emissiveIntensity: 1.15,
    roughness: 0.2,
  });
  private readonly webLineMat = new THREE.MeshBasicMaterial({
    color: 0xe0f2fe,
  });

  private readonly particleGeom = new THREE.BoxGeometry(0.16, 0.16, 0.16);
  private readonly particles: BurstParticle[] = [];

  private shakeIntensity = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x070b18);
    this.scene.fog = new THREE.FogExp2(0x070b18, 0.0115);

    this.camera = new THREE.PerspectiveCamera(
      62,
      window.innerWidth / window.innerHeight,
      0.1,
      200
    );
    this.camera.position.set(0, 4.3, 7.6);
    this.camera.lookAt(0, 1.3, -16);

    // Lighting
    const hemi = new THREE.HemisphereLight(0x7dd3fc, 0x1e1b4b, 0.95);
    this.scene.add(hemi);

    const dir = new THREE.DirectionalLight(0xf8fafc, 1.4);
    dir.position.set(8, 18, 10);
    this.scene.add(dir);

    const rim = new THREE.DirectionalLight(0x38bdf8, 0.85);
    rim.position.set(-10, 8, -14);
    this.scene.add(rim);

    // Horizon glowing cyber-sun ring
    this.buildHorizonBackdrop();

    // Infinite track & side pylons
    this.scene.add(this.worldGroup);
    this.buildTrack();
    this.buildSidePylons();
    this.speedStars = this.buildSpeedStars();
    this.scene.add(this.speedStars);

    // Articulated stylized runner character
    const playerParts = this.buildPlayer();
    this.headMesh = playerParts.head;
    this.torsoMesh = playerParts.torso;
    this.leftArm = playerParts.leftArm;
    this.rightArm = playerParts.rightArm;
    this.leftLeg = playerParts.leftLeg;
    this.rightLeg = playerParts.rightLeg;
    this.shadowBlob = playerParts.shadow;
    this.scene.add(this.playerGroup);
    this.scene.add(this.shadowBlob);

    // Glowing Spider-Man neon web tether line (positioned dynamically during web-swing)
    const tetherGeo = new THREE.CylinderGeometry(0.055, 0.04, 1, 8);
    this.webTetherMesh = new THREE.Mesh(tetherGeo, this.webLineMat);
    this.webTetherMesh.visible = false;
    this.scene.add(this.webTetherMesh);

    window.addEventListener('resize', this.handleResize);
  }

  private handleResize = (): void => {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  };

  private buildHorizonBackdrop(): void {
    const sunGeo = new THREE.CircleGeometry(19, 48);
    const sunMat = new THREE.MeshBasicMaterial({
      color: 0x0ea5e9,
      transparent: true,
      opacity: 0.18,
      fog: false,
    });
    const sun = new THREE.Mesh(sunGeo, sunMat);
    sun.position.set(0, 14, -125);
    this.scene.add(sun);

    const ringGeo = new THREE.RingGeometry(19.2, 20.5, 48);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      fog: false,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.set(0, 14, -124.5);
    this.scene.add(ring);
  }

  private buildTrack(): void {
    const segmentLen = 12;
    const segmentCount = 15;
    const totalWidth = LANE_WIDTH * 3 + 1.1;

    const deckMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.45,
      metalness: 0.4,
    });
    const laneLineMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.55,
    });
    const railMat = new THREE.MeshStandardMaterial({
      color: 0x0ea5e9,
      emissive: 0x0284c7,
      emissiveIntensity: 0.9,
      roughness: 0.25,
    });
    const stripeMat = new THREE.MeshBasicMaterial({
      color: 0x1e293b,
    });

    const deckGeo = new THREE.BoxGeometry(totalWidth, 0.4, segmentLen - 0.08);
    const lineGeo = new THREE.BoxGeometry(0.08, 0.02, segmentLen);
    const railGeo = new THREE.BoxGeometry(0.18, 0.48, segmentLen);
    const crossStripeGeo = new THREE.BoxGeometry(totalWidth - 0.5, 0.015, 0.22);

    for (let i = 0; i < segmentCount; i++) {
      const seg = new THREE.Group();
      seg.position.z = 12 - i * segmentLen;

      const deck = new THREE.Mesh(deckGeo, deckMat);
      deck.position.y = -0.2;
      seg.add(deck);

      // Subtle transverse floor stripes for speed perception
      for (const offset of [-3, 3]) {
        const stripe = new THREE.Mesh(crossStripeGeo, stripeMat);
        stripe.position.set(0, 0.01, offset);
        seg.add(stripe);
      }

      // Two inner lane dividers
      for (const lx of [-LANE_WIDTH * 0.5, LANE_WIDTH * 0.5]) {
        const line = new THREE.Mesh(lineGeo, laneLineMat);
        line.position.set(lx, 0.015, 0);
        seg.add(line);
      }

      // Outer glowing guard rails
      for (const side of [-1, 1]) {
        const rail = new THREE.Mesh(railGeo, railMat);
        rail.position.set(side * (totalWidth * 0.5), 0.14, 0);
        seg.add(rail);
      }

      this.worldGroup.add(seg);
      this.trackSegments.push(seg);
    }
  }

  private buildSidePylons(): void {
    const pylonGeo = new THREE.BoxGeometry(0.55, 8.5, 0.55);
    const glowStripGeo = new THREE.BoxGeometry(0.14, 7.6, 0.14);
    const pylonMat = new THREE.MeshStandardMaterial({
      color: 0x111827,
      roughness: 0.5,
      metalness: 0.65,
    });
    const stripMat = new THREE.MeshBasicMaterial({ color: 0x818cf8 });

    const count = 12;
    const spacing = 15;
    for (let i = 0; i < count; i++) {
      const pair = new THREE.Group();
      pair.position.z = 10 - i * spacing;

      for (const side of [-1, 1]) {
        const x = side * (LANE_WIDTH * 1.5 + 2.5);
        const pylon = new THREE.Mesh(pylonGeo, pylonMat);
        pylon.position.set(x, 3.6, 0);
        pair.add(pylon);

        const strip = new THREE.Mesh(glowStripGeo, stripMat);
        strip.position.set(x - side * 0.24, 3.7, 0);
        pair.add(strip);
      }

      this.worldGroup.add(pair);
      this.sidePylons.push(pair);
    }
  }

  private buildSpeedStars(): THREE.Points {
    const count = 260;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const side = Math.random() < 0.5 ? -1 : 1;
      positions[i * 3] = side * (6 + Math.random() * 26);
      positions[i * 3 + 1] = 1 + Math.random() * 18;
      positions[i * 3 + 2] = -Math.random() * 140;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: 0x7dd3fc,
      size: 0.18,
      transparent: true,
      opacity: 0.65,
    });
    return new THREE.Points(geo, mat);
  }

  private buildPlayer() {
    const suitMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.35,
      metalness: 0.55,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.95,
      roughness: 0.2,
    });
    const visorMat = new THREE.MeshStandardMaterial({
      color: 0x34d399,
      emissive: 0x10b981,
      emissiveIntensity: 1.1,
      roughness: 0.15,
    });

    // Torso
    const torso = new THREE.Mesh(
      new THREE.BoxGeometry(0.68, 0.78, 0.38),
      suitMat
    );
    torso.position.y = 1.16;

    const spineGlow = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.56, 0.08),
      accentMat
    );
    spineGlow.position.set(0, 0.02, 0.19);
    torso.add(spineGlow);

    // Head + neon visor
    const head = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.42, 0.42),
      suitMat
    );
    head.position.y = 1.82;
    const visor = new THREE.Mesh(
      new THREE.BoxGeometry(0.44, 0.14, 0.22),
      visorMat
    );
    visor.position.set(0, 0.03, -0.14);
    head.add(visor);

    // Arms
    const armGeo = new THREE.BoxGeometry(0.18, 0.62, 0.18);
    const leftArm = new THREE.Mesh(armGeo, accentMat);
    leftArm.position.set(-0.46, 1.14, 0);
    const rightArm = new THREE.Mesh(armGeo, accentMat);
    rightArm.position.set(0.46, 1.14, 0);

    // Legs
    const legGeo = new THREE.BoxGeometry(0.22, 0.76, 0.24);
    const leftLeg = new THREE.Mesh(legGeo, suitMat);
    leftLeg.position.set(-0.19, 0.42, 0);
    const rightLeg = new THREE.Mesh(legGeo, suitMat);
    rightLeg.position.set(0.19, 0.42, 0);

    this.bodyRig.add(torso, head, leftArm, rightArm, leftLeg, rightLeg);
    this.playerGroup.add(this.bodyRig);

    const shadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.68, 24),
      new THREE.MeshBasicMaterial({
        color: 0x020617,
        transparent: true,
        opacity: 0.6,
      })
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.02;

    return { head, torso, leftArm, rightArm, leftLeg, rightLeg, shadow };
  }

  createObstacleMesh(
    kind: ObstacleKind,
    lanes: number[]
  ): { mesh: THREE.Group; cueMeshes: THREE.Mesh[] } {
    const group = new THREE.Group();
    const cueMeshes: THREE.Mesh[] = [];
    const minLane = Math.min(...lanes);
    const maxLane = Math.max(...lanes);
    const centerX = ((minLane + maxLane) / 2) * LANE_WIDTH;
    const spanWidth = (maxLane - minLane + 1) * LANE_WIDTH - 0.35;

    if (kind === 'low') {
      // Glowing orange hurdle — JUMP OVER
      const bar = new THREE.Mesh(
        new THREE.BoxGeometry(spanWidth, 0.38, 0.42),
        this.lowBarMat
      );
      bar.position.set(centerX, 0.88, 0);
      group.add(bar);

      const lowerStrip = new THREE.Mesh(
        new THREE.BoxGeometry(spanWidth - 0.2, 0.16, 0.26),
        this.lowBarMat
      );
      lowerStrip.position.set(centerX, 0.38, 0);
      group.add(lowerStrip);

      for (const side of [-1, 1]) {
        const post = new THREE.Mesh(
          new THREE.BoxGeometry(0.22, 1.08, 0.45),
          this.darkMetalMat
        );
        post.position.set(centerX + side * (spanWidth * 0.5 - 0.1), 0.54, 0);
        group.add(post);
      }

      // Bright green upward arrow cue on front of each covered lane ("JUMP ▲")
      for (const l of lanes) {
        const cue = new THREE.Mesh(this.chevronGeom, this.jumpCueMat);
        cue.position.set(l * LANE_WIDTH, 1.38, 0.28);
        group.add(cue);
        cueMeshes.push(cue);
      }
    } else if (kind === 'high') {
      // Glowing magenta overhead laser gate — DUCK / SLIDE UNDER
      const beam = new THREE.Mesh(
        new THREE.BoxGeometry(spanWidth + 0.15, 0.95, 0.55),
        this.highBeamMat
      );
      beam.position.set(centerX, 1.9, 0);
      group.add(beam);

      const hazardLip = new THREE.Mesh(
        new THREE.BoxGeometry(spanWidth + 0.2, 0.16, 0.62),
        this.lowBarMat
      );
      hazardLip.position.set(centerX, 1.38, 0);
      group.add(hazardLip);

      for (const side of [-1, 1]) {
        const pillar = new THREE.Mesh(
          new THREE.BoxGeometry(0.22, 2.55, 0.45),
          this.darkMetalMat
        );
        pillar.position.set(centerX + side * (spanWidth * 0.5 + 0.05), 1.27, 0);
        group.add(pillar);
      }

      // Bright cyan downward arrow cues right on the overhead beam ("DUCK ▼")
      for (const l of lanes) {
        const cue = new THREE.Mesh(this.chevronGeom, this.duckCueMat);
        cue.rotation.z = Math.PI;
        cue.position.set(l * LANE_WIDTH, 1.9, 0.36);
        group.add(cue);
        cueMeshes.push(cue);
      }
    } else if (kind === 'breakable') {
      // Glowing cracked golden crystal energy wall — BOXING PUNCH TO SHATTER!
      const wall = new THREE.Mesh(
        new THREE.BoxGeometry(spanWidth - 0.1, 2.55, 0.55),
        this.crystalWallMat
      );
      wall.position.set(centerX, 1.28, 0);
      group.add(wall);

      // Diagonal glowing fracture lines across the crystal face
      for (const angle of [-0.55, 0.55]) {
        const crack = new THREE.Mesh(
          new THREE.BoxGeometry(spanWidth * 0.72, 0.08, 0.08),
          this.crystalCrackMat
        );
        crack.position.set(centerX, 1.35, 0.3);
        crack.rotation.z = angle;
        group.add(crack);
      }

      // Pulsing diamond target reticle on each covered lane ("PUNCH ◆")
      for (const l of lanes) {
        const reticle = new THREE.Mesh(
          this.punchReticleGeom,
          this.crystalCrackMat
        );
        reticle.position.set(l * LANE_WIDTH, 1.45, 0.42);
        group.add(reticle);
        cueMeshes.push(reticle);
      }
    } else if (kind === 'chasm') {
      // Broken-bridge abyss chasm across track + towering Spider-Man Grapple Ring!
      const chasmLen = 8.4;
      const voidDeck = new THREE.Mesh(
        new THREE.BoxGeometry(spanWidth + 0.6, 0.46, chasmLen),
        this.chasmVoidMat
      );
      voidDeck.position.set(centerX, -0.15, 0);
      group.add(voidDeck);

      // Bright violet warning lips at both edges of the chasm
      for (const edgeZ of [-chasmLen * 0.5, chasmLen * 0.5]) {
        const lip = new THREE.Mesh(
          new THREE.BoxGeometry(spanWidth + 0.5, 0.24, 0.36),
          this.grappleRingMat
        );
        lip.position.set(centerX, 0.06, edgeZ);
        group.add(lip);
      }

      // Towering side grapple pylons + overhead crossbeam
      const archY = 6.4;
      for (const side of [-1, 1]) {
        const post = new THREE.Mesh(
          new THREE.BoxGeometry(0.32, archY, 0.32),
          this.darkMetalMat
        );
        post.position.set(centerX + side * (spanWidth * 0.5 + 0.35), archY * 0.5, 0);
        group.add(post);
      }
      const crossBeam = new THREE.Mesh(
        new THREE.BoxGeometry(spanWidth + 1.0, 0.26, 0.28),
        this.darkMetalMat
      );
      crossBeam.position.set(centerX, archY, 0);
      group.add(crossBeam);

      // Glowing pulsing Spider-Man grapple target ring centered overhead!
      const ring = new THREE.Mesh(this.grappleRingGeom, this.grappleRingMat);
      ring.position.set(centerX, archY - 0.1, 0.15);
      group.add(ring);
      cueMeshes.push(ring);
    } else {
      // Towering red monolith / train block — DODGE LEFT OR RIGHT
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(spanWidth - 0.1, 2.85, 2.4),
        this.tallBlockMat
      );
      body.position.set(centerX, 1.425, 0);
      group.add(body);

      const frontGlow = new THREE.Mesh(
        new THREE.BoxGeometry(spanWidth - 0.4, 2.2, 0.12),
        this.lowBarMat
      );
      frontGlow.position.set(centerX, 1.45, 1.21);
      group.add(frontGlow);
      cueMeshes.push(frontGlow);
    }

    this.scene.add(group);
    return { mesh: group, cueMeshes };
  }

  removeObject(obj: THREE.Object3D): void {
    this.scene.remove(obj);
  }

  createCoinMesh(lane: number, y: number, z: number): THREE.Mesh {
    const mesh = new THREE.Mesh(this.coinGeom, this.coinMat);
    mesh.position.set(lane * LANE_WIDTH, y, z);
    this.scene.add(mesh);
    return mesh;
  }

  spawnBurst(
    x: number,
    y: number,
    z: number,
    colorHex: number,
    count = 14
  ): void {
    const mat = new THREE.MeshBasicMaterial({ color: colorHex });
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(this.particleGeom, mat);
      mesh.position.set(x, y, z);
      const angle = Math.random() * Math.PI * 2;
      const spd = 2 + Math.random() * 5.5;
      this.scene.add(mesh);
      this.particles.push({
        mesh,
        vx: Math.cos(angle) * spd,
        vy: 1.5 + Math.random() * 4.5,
        vz: (Math.random() - 0.5) * 4,
        life: 0,
        maxLife: 0.35 + Math.random() * 0.25,
      });
    }
  }

  triggerCameraShake(intensity = 0.45): void {
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
  }

  update(
    dt: number,
    player: PlayerVisualState,
    coins: CoinVisual[],
    obstacles: ObstacleVisual[] = []
  ): void {
    // 1. Scroll track segments seamlessly
    const scrollDelta = player.speed * dt;
    const segLen = 12;
    const totalTrackLen = segLen * this.trackSegments.length;
    for (const seg of this.trackSegments) {
      seg.position.z += scrollDelta;
      if (seg.position.z > 18) {
        seg.position.z -= totalTrackLen;
      }
    }

    // 2. Scroll side pylons
    const pylonSpacing = 15;
    const totalPylonLen = pylonSpacing * this.sidePylons.length;
    for (const pylon of this.sidePylons) {
      pylon.position.z += scrollDelta;
      if (pylon.position.z > 16) {
        pylon.position.z -= totalPylonLen;
      }
    }

    // 3. Scroll ambient speed particles
    const posAttr = this.speedStars.geometry.getAttribute(
      'position'
    ) as THREE.BufferAttribute;
    for (let i = 0; i < posAttr.count; i++) {
      let z = posAttr.getZ(i) + scrollDelta * 1.45;
      if (z > 10) z -= 145;
      posAttr.setZ(i, z);
    }
    posAttr.needsUpdate = true;

    // 4. Spin coins
    for (const coin of coins) {
      if (!coin.collected) {
        coin.mesh.rotation.y += dt * 3.4;
        coin.mesh.position.y =
          coin.y + Math.sin(player.runTime * 4.2 + coin.id) * 0.14;
      }
    }

    // 4b. Strike-window pulse on incoming obstacles (~140ms-420ms before arrival)
    //     Naturally cues the exact athletic launch beat right where the player is looking!
    const strikeNearZ = -Math.max(2.5, player.speed * 0.12);
    const strikeFarZ = -Math.max(8.5, player.speed * 0.44);
    for (const obs of obstacles) {
      if (!obs.cueMeshes || obs.cueMeshes.length === 0) continue;
      const inStrikeZone =
        !obs.cleared && obs.z <= strikeNearZ && obs.z >= strikeFarZ;
      const targetScale = inStrikeZone
        ? 1.28 + Math.sin(player.runTime * 28) * 0.16
        : 1.0;
      for (const cue of obs.cueMeshes) {
        cue.scale.setScalar(
          cue.scale.x + (targetScale - cue.scale.x) * Math.min(1, dt * 18)
        );
      }
    }

    // 5. Animate player avatar (with immediate subtle lean-preview offset)
    const renderX = player.x + player.leanOffset;
    this.playerGroup.position.set(renderX, player.y, 0);

    // Invulnerability blink after a stumble
    if (player.invulnTimer > 0) {
      this.playerGroup.visible = Math.floor(player.invulnTimer * 18) % 2 === 0;
    } else {
      this.playerGroup.visible = true;
    }

    // Smooth banking roll when switching lanes OR leaning into a move
    const targetRoll = THREE.MathUtils.clamp(
      -player.vx * 0.045 - player.leanOffset * 0.32,
      -0.38,
      0.38
    );
    this.bodyRig.rotation.z +=
      (targetRoll - this.bodyRig.rotation.z) * Math.min(1, dt * 16);

    // Duck / slide pose vs upright sprint vs airborne jump tuck
    const targetScaleY = player.isDucking ? 0.48 : 1.0;
    const targetPitch = player.isDucking
      ? -0.45
      : !player.isGrounded
        ? THREE.MathUtils.clamp(player.vy * 0.025, -0.25, 0.3)
        : 0.08;

    this.bodyRig.scale.y +=
      (targetScaleY - this.bodyRig.scale.y) * Math.min(1, dt * 20);
    this.bodyRig.rotation.x +=
      (targetPitch - this.bodyRig.rotation.x) * Math.min(1, dt * 18);

    // Running / Jumping / Ducking / Spider-Man Web-Swinging / Boxing Punch limbs!
    const strideFreq = 10 + player.speed * 0.28;
    const phase = player.runTime * strideFreq;

    if (player.isSwinging) {
      // Iconic Spider-Man web-swing pose: both arms reaching high gripping the neon web-line!
      this.leftArm.rotation.x = -2.65;
      this.rightArm.rotation.x = -2.65;
      this.leftLeg.rotation.x = -0.85;
      this.rightLeg.rotation.x = 0.35;
      this.bodyRig.rotation.x = 0.26;
      this.bodyRig.position.y = 0;
    } else if (player.isGrounded && !player.isDucking) {
      const swing = Math.sin(phase) * 0.85;
      this.leftLeg.rotation.x = swing;
      this.rightLeg.rotation.x = -swing;
      this.leftArm.rotation.x = -swing * 0.85;
      this.rightArm.rotation.x = swing * 0.85;
      this.bodyRig.position.y = Math.abs(Math.cos(phase)) * 0.08;
    } else if (!player.isGrounded) {
      // Athletic mid-air tuck
      this.leftLeg.rotation.x = -0.65;
      this.rightLeg.rotation.x = 0.45;
      this.leftArm.rotation.x = -0.95;
      this.rightArm.rotation.x = -0.95;
      this.bodyRig.position.y = 0;
    } else {
      // Power slide crouch
      this.leftLeg.rotation.x = -0.5;
      this.rightLeg.rotation.x = 0.35;
      this.leftArm.rotation.x = 0.55;
      this.rightArm.rotation.x = 0.55;
      this.bodyRig.position.y = 0;
    }

    // Overlay crisp Boxing Punch arm thrust animation (independent of legs!)
    this.leftArm.position.z = 0;
    this.rightArm.position.z = 0;
    if (player.punchTimer > 0 && !player.isSwinging) {
      const punchReach = Math.sin(Math.min(1, player.punchTimer / 0.22) * Math.PI);
      if (player.punchHand === 'left') {
        this.leftArm.rotation.x = -Math.PI * 0.5;
        this.leftArm.position.z = -0.55 * punchReach;
        this.torsoMesh.rotation.y = -0.32 * punchReach;
      } else {
        this.rightArm.rotation.x = -Math.PI * 0.5;
        this.rightArm.position.z = -0.55 * punchReach;
        this.torsoMesh.rotation.y = 0.32 * punchReach;
      }
    } else {
      this.torsoMesh.rotation.y = this.headMesh.rotation.y * 0.5;
    }

    // Update glowing 3D Spider-Man Web Tether connecting runner's hands to overhead grapple ring
    if (player.isSwinging && player.swingAnchorZ !== null) {
      const start = new THREE.Vector3(renderX, player.y + 1.95, -0.15);
      const end = new THREE.Vector3(0, player.swingAnchorY, player.swingAnchorZ);
      const delta = end.clone().sub(start);
      const len = delta.length();
      this.webTetherMesh.visible = len > 0.2;
      if (len > 0.2) {
        this.webTetherMesh.position.copy(start).addScaledVector(delta, 0.5);
        this.webTetherMesh.scale.set(1, len, 1);
        this.webTetherMesh.quaternion.setFromUnitVectors(
          new THREE.Vector3(0, 1, 0),
          delta.normalize()
        );
      }
    } else {
      this.webTetherMesh.visible = false;
    }

    // Subtle head focus forward
    this.headMesh.rotation.y = THREE.MathUtils.clamp(
      player.vx * 0.03,
      -0.25,
      0.25
    );

    // Ground shadow tracks renderX and scales down with jump height
    this.shadowBlob.position.x = renderX;
    const shadowScale = Math.max(0.35, 1 - player.y * 0.22);
    this.shadowBlob.scale.set(shadowScale, shadowScale, 1);

    // 6. Update burst particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.scene.remove(p.mesh);
        this.particles.splice(i, 1);
        continue;
      }
      p.vy -= 14 * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      const remain = 1 - p.life / p.maxLife;
      p.mesh.scale.setScalar(remain);
    }

    // 7. Dynamic follow camera + speed FOV + impact shake
    const targetCamX = player.x * 0.36;
    const targetCamY = 4.25 + player.y * 0.24 - (player.isDucking ? 0.35 : 0);
    this.camera.position.x +=
      (targetCamX - this.camera.position.x) * Math.min(1, dt * 8);
    this.camera.position.y +=
      (targetCamY - this.camera.position.y) * Math.min(1, dt * 8);

    if (this.shakeIntensity > 0.005) {
      this.camera.position.x += (Math.random() - 0.5) * this.shakeIntensity;
      this.camera.position.y += (Math.random() - 0.5) * this.shakeIntensity;
      this.shakeIntensity *= Math.pow(0.02, dt);
    } else {
      this.shakeIntensity = 0;
    }

    const targetFov = 60 + Math.min(14, (player.speed - 20) * 0.45);
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 4);
      this.camera.updateProjectionMatrix();
    }

    this.camera.lookAt(player.x * 0.22, 1.35, -18);
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    window.removeEventListener('resize', this.handleResize);
    this.renderer.dispose();
  }
}
