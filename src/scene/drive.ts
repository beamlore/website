import { ACESFilmicToneMapping, Color, DirectionalLight, FogExp2, HalfFloatType, PerspectiveCamera, Raycaster, Scene, SpotLight, Vector2, Vector3, WebGLRenderer, WebGLRenderTarget } from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { createCar, type Profile } from "./car";
import { NOSE, simulate } from "./crash";
import { buildCar } from "./shape";
import { block, ground, NIGHT, shared, sparks, studio, tunnel } from "./world";

/** One camera position. Angles in degrees, 0 looks at the nose, the camera goes once around the car */
interface Shot {
  turn: number;
  up: number;
  far: number;
  /** Point it looks at */
  at: [x: number, y: number];
  /** Moves the picture, as a part of the window */
  move: [x: number, y: number];
  fov: number;
  tunnel: number;
  speed: number;
}
const shot = (turn: number, up: number, far: number, at: [number, number], move: [number, number], fov = 27, tunnel = 1, speed = 15): Shot => ({ turn, up, far, at, move, fov, tunnel, speed });

/** Every section has a wide and a tall version of its shots, with the place in the section they belong to */
const SHOTS: Record<string, { at: number; wide: Shot; tall: Shot }[]> = {
  hero: [{ at: 0, wide: shot(-52, 5, 9.4, [0, 0.72], [0.2, 0.03], 27, 0, 0), tall: shot(-46, 8, 15.5, [0, 0.6], [0, 0.2], 30, 0, 0) }],
  profiles: [
    { at: 0.1, wide: shot(-128, 11, 10.2, [0.1, 0.7], [0.2, 0.02]), tall: shot(-132, 14, 17, [0, 0.6], [0, -0.2], 30) },
    { at: 0.9, wide: shot(-146, 9, 9.8, [0.1, 0.7], [0.2, 0.02]), tall: shot(-148, 13, 17, [0, 0.6], [0, -0.2], 30) },
  ],
  crash: [
    { at: 0.04, wide: shot(-190, 9, 9.5, [1.5, 0.9], [0.12, 0.05], 38, 1, 30), tall: shot(-188, 13, 12.5, [1.5, 0.9], [0, 0.12], 44, 1, 30) },
    { at: 0.2, wide: shot(-232, 7, 9.6, [0.8, 0.8], [0.23, 0.03], 34, 1, 30), tall: shot(-222, 10, 13, [1, 0.8], [0, 0.14], 40, 1, 30) },
    { at: 0.32, wide: shot(-280, 7, 8.6, [1.1, 0.75], [0.2, 0.03], 32, 0.55, 30), tall: shot(-284, 11, 16.5, [1.2, 0.7], [0, 0.14], 36, 0.55, 30) },
    { at: 0.6, wide: shot(-300, 21, 7.2, [1.1, 0.55], [0.2, 0.02], 32, 0.5, 30), tall: shot(-302, 24, 14.5, [1.5, 0.6], [0, 0.14], 36, 0.45, 30) },
    { at: 0.76, wide: shot(-262, 7, 9.4, [0.4, 0.75], [0.24, 0.03], 32, 0.9, 30), tall: shot(-262, 9, 16.5, [0.6, 0.7], [0, 0.14], 38, 0.9, 30) },
    { at: 1, wide: shot(-216, 10, 10.4, [0.6, 0.8], [0.24, 0.03], 32, 1, 26), tall: shot(-208, 13, 16.5, [0.4, 0.7], [0, 0.14], 36, 1, 26) },
  ],
  game: [{ at: 0.5, wide: shot(-196, 16, 15, [3, 1], [0, 0.1], 40), tall: shot(-196, 18, 18, [3, 1], [0, 0.1], 44) }],
  launcher: [{ at: 0.5, wide: shot(-250, 24, 17, [0, 1], [0, 0.1], 36), tall: shot(-250, 24, 20, [0, 1], [0, 0.1], 40) }],
  finale: [{ at: 1, wide: shot(-360, 5, 10.6, [0.8, 0.75], [0, 0.27], 30, 0.75, 9), tall: shot(-360, 6, 14.5, [0.8, 0.7], [0, 0.22], 32, 0.75, 9) }],
};

/** The crash as parts of its section */
export const CRASH = { hit: 0.27, end: 0.58, back: 0.64, start: 0.8, free: 0.9 };
const ROAD = 85;

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (t: number) => t * t * (3 - 2 * t);
const part = (a: number, b: number, x: number) => Math.min(1, Math.max(0, (x - a) / (b - a)));

function crashAt(p: number, length: number) {
  const { hit, end, back, start, free } = CRASH;
  if (p <= hit) {
    // Brakes would not help any more: even speed right up to the block
    const t = part(0, hit, p);
    return { gap: ROAD * (1 - t), time: 0, road: ROAD * t, block: 1 };
  }
  if (p <= back) return { gap: 0, time: length * part(hit, end, p) ** 1.5, road: ROAD, block: 1 };
  const t = ease(part(back, start, p));
  const gone = part(start, free, p);
  if (t < 0.55) return { gap: 0, time: length * (1 - t / 0.55) ** 1.4, road: ROAD, block: 1 };
  const away = (t - 0.55) / 0.45;
  return { gap: away * 48, time: 0, road: ROAD - away * 48, block: 1 - gone };
}

export interface Drive {
  ready: Promise<void>;
  profile(name: Profile): void;
  repair(): void;
  /** Main beam, for the download buttons */
  flash(on: boolean): void;
  ignite(): void;
}

export function createDrive(canvas: HTMLCanvasElement, options: { still: boolean; onDamage(damaged: boolean): void; onFrame(state: { crash: number; speed: number }): void }): Drive {
  const renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
  renderer.setClearColor(new Color(NIGHT).convertSRGBToLinear()); // drawn into a linear picture first
  renderer.debug.checkShaderErrors = import.meta.env.DEV; // asking for errors makes the page wait
  renderer.toneMapping = ACESFilmicToneMapping;
  const scene = new Scene();
  scene.fog = new FogExp2(NIGHT, 0.022);
  scene.environment = studio(renderer);
  const camera = new PerspectiveCamera(27, 1, 0.1, 160);

  const car = createCar();
  const crash = simulate(buildCar());
  const bars = tunnel();
  const wall = block();
  const spray = sparks();
  spray.lines.position.y = 0.01;
  scene.add(ground(), ...car.objects, ...bars.parts, wall, spray.lines);
  const sky = new DirectionalLight(0xdfeaff, 0.4);
  sky.position.set(-3, 6, 6);
  scene.add(sky);
  // Only the block needs real light, the ground works out its own
  const lamps = [0.47, -0.47].map((z) => {
    const l = new SpotLight(0x9cc8ff, 0, 60, 0.5, 1, 1.1);
    l.position.set(1.9, 0.6, z);
    l.target.position.set(12, 0.35, z);
    scene.add(l, l.target);
    return l;
  });

  const phone = matchMedia("(pointer: coarse)").matches;
  const composer = new EffectComposer(renderer, new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: phone ? 2 : 4 }));
  const bloom = new UnrealBloomPass(new Vector2(1, 1), 0.42, 0.55, 0.82);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  // ---- Where the page is
  const sections = Object.keys(SHOTS).map((name) => ({ name, el: document.getElementById(name)! }));
  let stops: { y: number; wide: Shot; tall: Shot }[] = [];
  let crashBox = { top: 0, run: 1 };
  let ratio = Math.min(devicePixelRatio, phone ? 1.5 : 1.75);
  function measure() {
    const [w, h] = [canvas.clientWidth, canvas.clientHeight];
    if (!w || !h) return;
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
    composer.setPixelRatio(ratio);
    composer.setSize(w, h);
    camera.aspect = w / h;
    const view = innerHeight;
    stops = sections.flatMap(({ name, el }) => {
      const top = el.getBoundingClientRect().top + scrollY;
      const run = Math.max(0, el.offsetHeight - view);
      if (name === "crash") crashBox = { top, run: Math.max(1, run) };
      return SHOTS[name].map((s) => ({ y: top + run * s.at, wide: s.wide, tall: s.tall }));
    });
  }

  let scroll = scrollY;
  let idle = 0;
  let goal = 0; // headlights
  let flash = 0;
  let igniting = 0;
  let damaged = false;
  let shown = -1;
  let last = 0;
  let frame = 0;
  let slow = 0;
  let fast = 0;
  const pointer = { x: 0, y: 0, sx: 0, sy: 0 };

  function between(y: number): Shot {
    const kind = camera.aspect < 0.9 ? "tall" : "wide";
    let i = stops.findIndex((s) => s.y > y);
    if (i === 0) return stops[0][kind];
    if (i < 0) return stops[stops.length - 1][kind];
    const [a, b] = [stops[i - 1], stops[i]];
    const t = ease(part(a.y, b.y, y));
    const [p, q] = [a[kind], b[kind]];
    const m = (k: "turn" | "up" | "far" | "fov" | "tunnel" | "speed") => mix(p[k], q[k], t);
    return { turn: m("turn"), up: m("up"), far: m("far"), fov: m("fov"), tunnel: m("tunnel"), speed: m("speed"), at: [mix(p.at[0], q.at[0], t), mix(p.at[1], q.at[1], t)], move: [mix(p.move[0], q.move[0], t), mix(p.move[1], q.move[1], t)] };
  }

  function draw(t: number) {
    frame = requestAnimationFrame(draw);
    const gone = last ? (t - last) / 1000 : 0.016;
    const dt = Math.min(0.033, gone);
    last = t;
    if (!stops.length) return;
    // Fewer pixels when the computer cannot keep up
    if (gone < 0.2) slow = slow * 0.97 + gone * 0.03;
    if (++fast > 90 && slow > 0.024 && ratio > 0.8) (ratio *= 0.8), (fast = 0), measure();

    scroll += (scrollY - scroll) * (options.still ? 1 : 1 - Math.exp(-dt * 9));
    if (Math.abs(scrollY - scroll) < 0.3) scroll = scrollY;
    const p = (scroll - crashBox.top) / crashBox.run;
    const now = crashAt(Math.min(1, Math.max(0, p)), crash.length);
    const view = between(scroll);

    // Outside the crash the car drives on by itself, inside it the scroll bar is the time
    const free = p <= 0 ? 1 : p >= CRASH.free ? part(CRASH.free, 1, p) : 0;
    if (!options.still) idle += view.speed * free * dt;
    shared.travel.value = idle + (p > 0 ? now.road : 0);
    shared.tunnel.value = view.tunnel;

    if (igniting > 0) {
      igniting -= dt;
      const k = 0.6 - igniting;
      shared.power.value = k < 0.08 ? 0.8 : k < 0.18 ? 0.06 : k < 0.24 ? 0.65 : k < 0.34 ? 0.12 : 1;
    } else shared.power.value += (goal + flash * 0.9 - shared.power.value) * Math.min(1, dt * 12);

    const time = now.time;
    if (Math.abs(time - shown) > 0.0005) {
      crash.offset(time, car.crashed);
      car.shapeUp();
      shown = time;
    }
    const body = crash.body(time);
    shared.body.value[0] = body.x;
    shared.body.value[1] = body.yaw;
    const moving = shared.tunnel.value * (time > 0 ? 0 : 1);
    car.step(dt, {
      alone: part(0, 0.12, p),
      ...body,
      steer: 0,
      roll: options.still ? 0 : Math.sin(shared.travel.value * 0.21) * 0.004 * moving,
      bounce: options.still ? 0 : Math.sin(shared.travel.value * 0.9) * 0.004 * moving,
    });
    wall.visible = p > 0 && now.block > 0.01 && now.gap < 80;
    wall.position.x = NOSE + 0.75 + now.gap;
    wall.position.y = 0.45 - (1 - now.block) * 1.1;
    spray.lines.visible = time > 0;
    spray.time.value = time;
    for (const l of lamps) l.intensity = wall.visible ? shared.power.value * 85 * (time > 0 ? 0.35 : 1) : 0;

    // Camera
    const ease2 = 1 - Math.exp(-dt * 4);
    pointer.sx += (pointer.x - pointer.sx) * ease2;
    pointer.sy += (pointer.y - pointer.sy) * ease2;
    const a = ((view.turn + pointer.sx * 3.5) * Math.PI) / 180;
    const e = (Math.max(2, view.up - pointer.sy * 1.6) * Math.PI) / 180;
    const shake = options.still ? 0 : Math.exp(-time * 7) * (time > 0 ? 1 : 0) * 0.075;
    const fit = camera.aspect >= 0.9 && camera.aspect < 1.55 ? 1.55 / camera.aspect : 1;
    const x = view.at[0] + body.x * 0.6;
    camera.position.set(x + Math.cos(e) * Math.cos(a) * view.far * fit, view.at[1] + Math.sin(e) * view.far * fit, Math.cos(e) * Math.sin(a) * view.far * fit);
    camera.position.y += Math.sin(time * 90) * shake;
    camera.lookAt(x, view.at[1] + Math.cos(time * 71) * shake * 0.5, 0);
    bars.update(camera.position);
    camera.fov = view.fov;
    const [w, h] = [canvas.clientWidth, canvas.clientHeight];
    camera.setViewOffset(w, h, -w * view.move[0], -h * view.move[1], w, h);
    camera.updateProjectionMatrix();

    options.onFrame({ crash: p, speed: p <= CRASH.hit ? mix(54, 115, part(0, CRASH.hit, p)) : 115 });
    composer.render(dt);
    if (canvas.dataset.ready === undefined) canvas.dataset.ready = "";
  }

  // ---- Pointer
  const ray = new Raycaster();
  const aim = (e: PointerEvent | MouseEvent) => {
    if ((e.target as Element).closest?.("a, button, input, .solid")) return;
    ray.setFromCamera(new Vector2((e.clientX / canvas.clientWidth) * 2 - 1, 1 - (e.clientY / canvas.clientHeight) * 2), camera);
    return ray.intersectObjects(car.targets, false)[0];
  };
  addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse") return;
    pointer.x = options.still ? 0 : (e.clientX / innerWidth) * 2 - 1;
    pointer.y = options.still ? 0 : (e.clientY / innerHeight) * 2 - 1;
    document.documentElement.classList.toggle("aim", !!aim(e));
  }, { passive: true });
  addEventListener("click", (e) => {
    const found = aim(e);
    if (!found) return;
    car.hit(found.point, new Vector3().copy(ray.ray.direction), options.still);
    if (!damaged) options.onDamage((damaged = true));
  });

  new ResizeObserver(measure).observe(canvas);
  new ResizeObserver(measure).observe(document.body);
  document.addEventListener("visibilitychange", () => {
    cancelAnimationFrame(frame);
    last = 0;
    if (!document.hidden && ready) frame = requestAnimationFrame(draw);
  });
  measure();
  // The graphics card prepares everything in the background, for the kind of picture the effects draw into
  let ready = false;
  renderer.setRenderTarget(composer.readBuffer);
  const prepared = renderer.compileAsync(scene, camera);
  renderer.setRenderTarget(null);
  const started = prepared.then(() => {}, () => {}).then(() => {
    ready = true;
    if (!document.hidden) frame = requestAnimationFrame(draw);
  });

  return {
    ready: started,
    profile: car.profile,
    repair() {
      car.repair(options.still);
      options.onDamage((damaged = false));
    },
    flash: (on) => void (flash = on ? 1 : 0),
    ignite() {
      goal = 1;
      if (!options.still) igniting = 0.6;
    },
  };
}
