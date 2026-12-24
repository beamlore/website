import {
  AdditiveBlending, BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry, DoubleSide, EdgesGeometry, Group, LineBasicMaterial, LineSegments,
  Mesh, MeshBasicMaterial, MeshStandardMaterial, Points, PointsMaterial, ShaderMaterial, TorusGeometry, Vector3, type Object3D,
} from "three";
import { buildCar, WHEEL, type Part } from "./shape";
import { reflectBars, shared } from "./world";

const XENON = new Color(0x4da3ff);
const EMBER = new Color(0xff6a55);

export type Profile = "rally" | "drift" | "multiplayer";
/** What every profile does to the car */
const SETUP: Record<Profile, { paint: number; lift: number; roughness: number; lamps: number; wing: number; friends: number }> = {
  rally: { paint: 0x1a2c4a, lift: 0.075, roughness: 0.3, lamps: 1, wing: 0, friends: 0 },
  drift: { paint: 0x2468f0, lift: -0.045, roughness: 0.2, lamps: 0, wing: 1, friends: 0 },
  multiplayer: { paint: 0x0a1526, lift: 0, roughness: 0.24, lamps: 0, wing: 0, friends: 1 },
};

export function createCar() {
  const shape = buildCar();
  const rest = shape.nodes;
  const count = rest.length / 3;
  const links: number[][] = Array.from({ length: count }, () => []);
  for (const [a, b] of shape.beams) links[a].push(b), links[b].push(a);
  const crashed = new Float32Array(rest.length);
  const bent = new Float32Array(rest.length); // dents from clicks
  const swing = new Float32Array(rest.length);
  const speed = new Float32Array(rest.length);
  const now = new Float32Array(rest);
  const place = new BufferAttribute(now, 3);

  const offset = { polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 };
  const paint = reflectBars(new MeshStandardMaterial({ color: SETUP.rally.paint, metalness: 0.8, roughness: 0.3, ...offset }), 1.5);
  const look: Record<Part, MeshStandardMaterial> = {
    body: paint,
    glass: reflectBars(new MeshStandardMaterial({ color: 0x020408, metalness: 0.9, roughness: 0.08, ...offset }), 1.9),
    lamp: new MeshStandardMaterial({ color: 0x0a1424, emissive: 0x9cc8ff, emissiveIntensity: 0.12, roughness: 0.2 }),
    tail: new MeshStandardMaterial({ color: 0x200806, emissive: 0xff5a45, emissiveIntensity: 0.25, roughness: 0.3 }),
    under: new MeshStandardMaterial({ color: 0x020306, roughness: 1, side: DoubleSide }),
  };
  const parts = Object.keys(look) as Part[];
  // The wet ground only gives back a part of the light
  const mirrored: Partial<Record<Part, MeshStandardMaterial>> = { lamp: look.lamp.clone(), tail: look.tail.clone() };
  const panels = parts.map((part) => {
    const g = new BufferGeometry();
    g.setAttribute("position", place);
    g.setIndex(shape.faces.filter((f) => f.part === part).flatMap((f) => f.at));
    g.computeVertexNormals();
    return g;
  });

  const beamPlace = new BufferAttribute(new Float32Array(shape.beams.length * 6), 3);
  const beamColor = new BufferAttribute(new Float32Array(shape.beams.length * 6), 3);
  const size = shape.beams.map(([a, b]) => distance(rest, a, b));
  const beamGeometry = new BufferGeometry().setAttribute("position", beamPlace).setAttribute("color", beamColor);
  const beamMaterial = new LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.17, blending: AdditiveBlending, depthWrite: false });
  const dotGeometry = new BufferGeometry().setAttribute("position", place);
  const dotMaterial = new PointsMaterial({ color: 0x9fd0ff, size: 0.011, transparent: true, opacity: 0.3, depthWrite: false });

  const rayMaterial = new ShaderMaterial({
    uniforms: { power: shared.power },
    transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending,
    vertexShader: "varying float d; varying vec3 n; varying vec3 v; void main(){ d = uv.y; vec4 p = modelViewMatrix * vec4(position,1.); n = normalize(normalMatrix*normal); v = normalize(-p.xyz); gl_Position = projectionMatrix*p; }",
    fragmentShader: "uniform float power; varying float d; varying vec3 n; varying vec3 v; void main(){ float edge = pow(abs(dot(n,v)), 2.2); float a = pow(d, 3.) * edge * power * .3; gl_FragColor = vec4(vec3(.42,.68,1.)*a, a); }",
  });
  const cone = new CylinderGeometry(0.05, 0.95, 4.4, 40, 1, true).translate(0, -2.2, 0).rotateZ(Math.PI / 2);

  const steel = reflectBars(new MeshStandardMaterial({ color: 0x0a101c, metalness: 0.8, roughness: 0.35, ...offset }), 1.2);
  const edge = new LineBasicMaterial({ color: 0x4da3ff, transparent: true, opacity: 0.3, blending: AdditiveBlending, depthWrite: false });
  const roofLamp = new MeshBasicMaterial({ color: 0x000000 });
  const drawn = <T extends Object3D>(to: T, geometry: BufferGeometry, material = steel) => (to.add(new Mesh(geometry, material), new LineSegments(new EdgesGeometry(geometry, 25), edge)), to);

  /** Everything exists twice: the car and its reflection in the ground */
  const rigs = [1, -1].map((up) => {
    const root = new Group();
    root.scale.y = up;
    const turn = new Group();
    const body = new Group();
    turn.add(body);
    root.add(turn);
    const meshes = parts.map((part, i) => {
      const mesh = new Mesh(panels[i], (up < 0 && mirrored[part]) || look[part]);
      mesh.frustumCulled = false;
      body.add(mesh);
      return mesh;
    });
    const beams = new LineSegments(beamGeometry, beamMaterial);
    const dots = new Points(dotGeometry, dotMaterial);
    beams.frustumCulled = dots.frustumCulled = false;
    body.add(beams, dots);

    const lamps = [1, -1].map((side) => {
      const g = new Group();
      const spot = new Vector3(1.99, 0.565, 0.47 * side);
      if (up > 0) {
        const ray = new Mesh(cone, rayMaterial);
        ray.rotation.set(0, -0.06 * side, -0.035);
        g.add(ray);
      }
      g.position.copy(spot);
      body.add(g);
      const near = [...Array(count).keys()].sort((a, b) => toPoint(rest, a, spot) - toPoint(rest, b, spot)).slice(0, 4);
      return { g, spot, near };
    });

    const wheels = [WHEEL.front, WHEEL.rear].flatMap((x) => [1, -1].map((side) => {
      const steer = new Group();
      const spin = wheel(side);
      steer.add(spin);
      steer.position.set(x, WHEEL.y, WHEEL.track * side);
      turn.add(steer);
      return { steer, spin, x, side };
    }));

    // Rally: four lamps on the roof
    const pod = new Group();
    drawn(pod, new BoxGeometry(0.05, 0.035, 1.06).translate(0.02, 1.46, 0));
    for (const z of [-0.39, -0.13, 0.13, 0.39]) {
      drawn(pod, new CylinderGeometry(0.095, 0.075, 0.1, 20).rotateZ(-Math.PI / 2).translate(0.09, 1.55, z));
      pod.add(new Mesh(new CylinderGeometry(0.08, 0.08, 0.01, 20).rotateZ(-Math.PI / 2).translate(0.145, 1.55, z), roofLamp));
    }
    // Drift: a wing on the tail
    const wing = new Group();
    drawn(wing, new BoxGeometry(0.3, 0.022, 1.5).rotateZ(-0.16).translate(-1.86, 1.42, 0));
    for (const z of [-0.74, 0.74]) drawn(wing, new BoxGeometry(0.4, 0.17, 0.016).translate(-1.86, 1.4, z));
    for (const z of [-0.42, 0.42]) drawn(wing, new BoxGeometry(0.07, 0.42, 0.02).rotateZ(0.18).translate(-1.8, 1.2, z));
    body.add(pod, wing);
    return { root, turn, body, meshes, lamps, wheels, pod, wing };
  });

  // Multiplayer: two more cars on the road
  const still = new BufferGeometry().setAttribute("position", new BufferAttribute(rest.slice(), 3));
  still.setIndex(shape.faces.flatMap((f) => f.at));
  still.computeVertexNormals();
  const friendPaint = reflectBars(new MeshStandardMaterial({ color: 0x0b2f86, metalness: 0.8, roughness: 0.3, ...offset }), 1.2);
  const friendLines = new LineBasicMaterial({ color: 0x4da3ff, transparent: true, opacity: 0.09, blending: AdditiveBlending, depthWrite: false });
  const lineIndex = new BufferGeometry().setAttribute("position", still.getAttribute("position"));
  lineIndex.setIndex(shape.beams.flatMap(([a, b]) => [a, b]));
  const tailGeometry = new BufferGeometry().setAttribute("position", still.getAttribute("position"));
  tailGeometry.setIndex(shape.faces.filter((f) => f.part === "tail").flatMap((f) => f.at));
  const lampGeometry = new BufferGeometry().setAttribute("position", still.getAttribute("position"));
  lampGeometry.setIndex(shape.faces.filter((f) => f.part === "lamp").flatMap((f) => f.at));
  const friends = [{ x: 6.8, z: 2.6 }, { x: -5.6, z: 2.5 }].map(({ x, z }) => {
    const both = [1, -1].map((up) => {
      const g = new Group();
      g.scale.y = up;
      g.add(new Mesh(still, friendPaint), new LineSegments(lineIndex, friendLines), new Mesh(tailGeometry, look.tail), new Mesh(lampGeometry, look.lamp));
      const wheels = [WHEEL.front, WHEEL.rear].flatMap((wx) => [1, -1].map((side) => {
        const w = wheel(side);
        w.position.set(wx, WHEEL.y, WHEEL.track * side);
        g.add(w);
        return w;
      }));
      return { g, wheels };
    });
    return { x, z, both };
  });

  const state = { lift: 0.075, lamps: 1, wing: 0, friends: 0 };
  let wanted: Profile = "rally";
  const paintGoal = new Color(SETUP.rally.paint);
  const lean = { x: 0, z: 0, vx: 0, vz: 0 };
  let busy = false;

  function shapeUp() {
    for (let j = 0; j < now.length; j++) now[j] = rest[j] + crashed[j] + bent[j] + swing[j];
    place.needsUpdate = true;
    for (const p of panels) p.computeVertexNormals();
    const c = new Color();
    shape.beams.forEach(([a, b, tone], i) => {
      const strain = Math.min(1, Math.abs(distance(now, a, b) / size[i] - 1) * 2.2);
      c.copy(XENON).lerp(EMBER, strain > 0.12 ? Math.min(1, strain * 1.5) : 0).multiplyScalar(tone * (1 + strain * 4));
      for (const [n, o] of [[a, 0], [b, 1]]) {
        beamPlace.setXYZ(i * 2 + o, now[n * 3], now[n * 3 + 1], now[n * 3 + 2]);
        beamColor.setXYZ(i * 2 + o, c.r, c.g, c.b);
      }
    });
    beamPlace.needsUpdate = beamColor.needsUpdate = true;
    for (const rig of rigs) for (const l of rig.lamps) {
      l.g.position.copy(l.spot);
      for (const n of l.near) for (const [k, axis] of (["x", "y", "z"] as const).entries()) l.g.position[axis] += (now[n * 3 + k] - rest[n * 3 + k]) / l.near.length;
    }
  }
  shapeUp();

  return {
    objects: [...rigs.map((r) => r.root), ...friends.flatMap((f) => f.both.map((b) => b.g))] as Object3D[],
    targets: rigs[0].meshes,
    crashed,
    shapeUp,
    profile(next: Profile) {
      wanted = next;
      paintGoal.set(SETUP[next].paint);
    },
    get lift() {
      return state.lift;
    },
    /** A dent where the pointer hit */
    hit(point: Vector3, direction: Vector3, still: boolean) {
      const inside = rigs[0].body.matrixWorld.clone().invert();
      const p = point.clone().applyMatrix4(inside);
      const d = direction.clone().transformDirection(inside);
      for (let i = 0; i < count; i++) {
        const far = Math.hypot(now[i * 3] - p.x, now[i * 3 + 1] - p.y, now[i * 3 + 2] - p.z);
        if (far > 0.75) continue;
        const force = Math.exp(-(far * far) / 0.06) * (0.65 + 0.7 * Math.abs((Math.sin(i * 12.9898) * 43758.5453) % 1));
        for (const [k, v] of [d.x, d.y, d.z].entries()) {
          const j = i * 3 + k;
          const push = v * force * 0.62;
          bent[j] += push / (1 + Math.abs(bent[j]) * 6); // bent metal gives way less
          if (!still) speed[j] += push * 22;
        }
        bent[i * 3 + 1] = Math.max(bent[i * 3 + 1], 0.06 - rest[i * 3 + 1]);
      }
      if (!still) lean.vx += d.z * 0.55, lean.vz += -d.x * 0.3 + d.y * p.x * 0.12;
      busy = true;
    },
    repair(still: boolean) {
      for (let j = 0; j < bent.length; j++) swing[j] += still ? 0 : bent[j];
      bent.fill(0);
      busy = true;
    },
    /** Springs, profile changes and the pose. Returns whether the metal still moves */
    step(dt: number, pose: { alone: number; x: number; yaw: number; pitch: number; crush: number; steer: number; roll: number; bounce: number }) {
      if (busy) {
        let energy = 0;
        for (let s = 0; s < 3; s++) {
          const h = dt / 3;
          for (let i = 0; i < count; i++) for (let k = 0; k < 3; k++) {
            const j = i * 3 + k;
            let around = 0;
            for (const l of links[i]) around += swing[l * 3 + k];
            speed[j] = (speed[j] + ((around / links[i].length - swing[j]) * 2600 - swing[j] * 420) * h) * Math.exp(-9 * h);
          }
          for (let j = 0; j < swing.length; j++) {
            swing[j] += speed[j] * h;
            energy = Math.max(energy, Math.abs(swing[j]), Math.abs(speed[j]) * 0.02);
          }
        }
        if (energy < 0.0004) swing.fill(0), speed.fill(0), (busy = false);
        shapeUp();
      }
      const goal = SETUP[wanted];
      const near = 1 - Math.exp(-dt * 6);
      for (const k of ["lift", "lamps", "wing", "friends"] as const) state[k] += (goal[k] - state[k]) * near;
      paint.color.lerp(paintGoal, near);
      paint.roughness += (goal.roughness - paint.roughness) * near;
      for (const [p, v] of [["x", "vx"], ["z", "vz"]] as const) {
        lean[v] += (-lean[p] * 130 - lean[v] * 7) * dt;
        lean[p] += lean[v] * dt;
      }
      const power = shared.power.value;
      look.lamp.emissiveIntensity = 0.12 + power * 7;
      look.tail.emissiveIntensity = 0.3 + power * 2.4;
      mirrored.lamp!.emissiveIntensity = look.lamp.emissiveIntensity * 0.12;
      mirrored.tail!.emissiveIntensity = look.tail.emissiveIntensity * 0.3;
      roofLamp.color.setRGB(0.6, 0.85, 1.3).multiplyScalar(0.05 + power * state.lamps * 2.4);
      const turned = -shared.travel.value / WHEEL.radius;
      for (const rig of rigs) {
        rig.turn.position.x = pose.x;
        rig.turn.rotation.y = pose.yaw;
        rig.body.rotation.set(lean.x + pose.roll, 0, lean.z + pose.pitch);
        rig.body.position.y = state.lift + pose.bounce - Math.abs(lean.x) * 0.2;
        for (const w of rig.wheels) {
          w.spin.rotation.z = turned;
          const front = w.x > 0;
          const hurt = front ? pose.crush * (w.side > 0 ? 0.42 : 0.12) : 0;
          w.steer.position.x = w.x - hurt;
          w.steer.rotation.y = front ? pose.steer + hurt * 0.9 : 0;
          w.steer.rotation.x = front && w.side > 0 ? hurt * 0.5 : 0;
        }
        for (const [g, on, from] of [[rig.pod, state.lamps, 0.5], [rig.wing, state.wing, 0.5]] as const) {
          g.visible = on > 0.02;
          g.position.y = (1 - on) * from;
          g.scale.set(1, 1, Math.max(0.01, on));
        }
      }
      for (const f of friends) {
        const away = 1 - state.friends * (1 - pose.alone);
        for (const { g, wheels } of f.both) {
          g.visible = away < 0.98;
          // They come up from behind and fall back before the crash
          g.position.set(f.x - away * 40, 0, f.z);
          for (const w of wheels) w.rotation.z = turned;
        }
      }
      return busy;
    },
  };
}

function distance(a: Float32Array, i: number, j: number) {
  return Math.hypot(a[i * 3] - a[j * 3], a[i * 3 + 1] - a[j * 3 + 1], a[i * 3 + 2] - a[j * 3 + 2]);
}
function toPoint(a: Float32Array, i: number, p: Vector3) {
  return Math.hypot(a[i * 3] - p.x, a[i * 3 + 1] - p.y, a[i * 3 + 2] - p.z);
}

const { radius, width } = WHEEL;
const rubber = new MeshStandardMaterial({ color: 0x04060a, roughness: 0.75 });
const metal = new MeshStandardMaterial({ color: 0x3a5278, metalness: 0.9, roughness: 0.3 });
const inside = new MeshStandardMaterial({ color: 0x05080f, metalness: 0.6, roughness: 0.5, side: DoubleSide });
const tyre = new TorusGeometry(radius - 0.075, 0.078, 14, 48).scale(1, 1, width / 0.156);
const barrel = new CylinderGeometry(radius - 0.09, radius - 0.09, width * 0.7, 40, 1, true).rotateX(Math.PI / 2);
const ring = new TorusGeometry(radius - 0.098, 0.012, 8, 48);
const spokeShape = new BoxGeometry(0.03, radius - 0.1, 0.022).translate(0, (radius - 0.1) / 2, 0);
const hubShape = new CylinderGeometry(0.045, 0.045, 0.04, 20).rotateX(Math.PI / 2);

function wheel(side: number) {
  const g = new Group();
  const rim = new Mesh(ring, metal);
  rim.position.z = (width / 2 - 0.02) * side;
  const hub = new Mesh(hubShape, metal);
  hub.position.z = (width / 2 - 0.025) * side;
  g.add(new Mesh(tyre, rubber), new Mesh(barrel, inside), rim, hub);
  for (let i = 0; i < 8; i++) {
    const spoke = new Mesh(spokeShape, metal);
    spoke.rotation.z = (i / 8) * Math.PI * 2;
    spoke.position.z = (width / 2 - 0.035) * side;
    g.add(spoke);
  }
  return g;
}
