import type { CarShape } from "./shape";

/**
 * The crash, worked out once when the page loads and stored as frames.
 * Scrolling only picks a frame, so it runs forwards and backwards.
 */
export interface Crash {
  /** Seconds the whole crash takes */
  length: number;
  /** How far every node has moved at this moment, in car space */
  offset(time: number, into: Float32Array): void;
  /** Where the body as a whole is */
  body(time: number): { x: number; yaw: number; pitch: number; crush: number };
}

/** Front of the car, where the block touches first */
export const NOSE = 2.07;

const RATE = 100;
const STEPS = 6;
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const noise = (i: number) => {
  const n = Math.sin(i * 12.9898) * 43758.5453;
  return (n - Math.floor(n)) * 2 - 1;
};

export function simulate(shape: CarShape, seconds = 1.1): Crash {
  const rest = shape.nodes;
  const count = rest.length / 3;
  const links: number[][] = Array.from({ length: count }, () => []);
  for (const [a, b] of shape.beams) links[a].push(b), links[b].push(a);

  const move = new Float32Array(rest.length);
  const speed = new Float32Array(rest.length);
  const goal = new Float32Array(rest.length);
  // Where every node ends up for each metre the front folds
  const fold = new Float32Array(rest.length);
  for (let i = 0; i < count; i++) {
    const [px, py, pz] = [rest[i * 3], rest[i * 3 + 1], rest[i * 3 + 2]];
    // The block only meets the near half, the far half follows
    const side = 0.32 + 0.68 * smooth(-0.75, 0.45, pz);
    const f = (smooth(0.35, 1.25, px) * side) / 0.85;
    const hood = py > 0.66 ? 0.2 * Math.exp(-(((px - 1.25) / 0.34) ** 2)) : 0;
    fold[i * 3] = -smooth(0.05, 2.05, px) * side + f * 0.05 * noise(i);
    fold[i * 3 + 1] = f * (Math.sin(px * 16 + pz * 3) * 0.075 + noise(i + 7) * 0.04 + hood) * (py < 0.3 ? 0.3 : 1);
    fold[i * 3 + 2] = f * (Math.sign(pz) * (0.06 + Math.cos(px * 14 + py * 7) * 0.075) + 0.045 * noise(i + 13));
  }
  const total = Math.round(seconds * RATE);
  const frames: Float32Array[] = [new Float32Array(rest.length)];
  const bodies = [{ x: 0, yaw: 0, pitch: 0, crush: 0 }];

  // The body keeps going while the front folds, then bounces back a little
  let [x, v, yaw, turn, pitch, tip, crush] = [0, 11, 0, 0, 0, 0, 0];
  const dt = 1 / (RATE * STEPS);

  for (let f = 1; f <= total; f++) {
    for (let s = 0; s < STEPS; s++) {
      const push = v > 0 ? 34 + x * 95 : x > crush - 0.4 ? 9 : 0;
      v -= push * dt;
      if (v < 0) v *= Math.exp(-2.2 * dt);
      x += v * dt;
      crush = Math.max(crush, x);
      turn += -push * 0.045 * dt;
      turn *= Math.exp(-2.6 * dt);
      yaw += turn * dt;
      tip += (-push * 0.055 - pitch * 150 - tip * 9) * dt;
      pitch += tip * dt;

      for (let j = 0; j < goal.length; j++) goal[j] = crush * fold[j];
      for (let i = 0; i < count; i++) {
        for (let k = 0; k < 3; k++) {
          const j = i * 3 + k;
          let around = 0;
          for (const l of links[i]) around += move[l * 3 + k] - goal[l * 3 + k];
          const off = move[j] - goal[j];
          speed[j] += ((around / links[i].length - off) * 9000 - off * 5200) * dt;
          speed[j] *= Math.exp(-26 * dt);
        }
      }
      for (let j = 0; j < move.length; j++) move[j] += speed[j] * dt;
    }
    for (let i = 0; i < count; i++) {
      const y = rest[i * 3 + 1];
      if (y + move[i * 3 + 1] < 0.07) move[i * 3 + 1] = 0.07 - y;
    }
    frames.push(move.slice());
    bodies.push({ x, yaw, pitch, crush });
  }

  const pick = (time: number): [number, number, number] => {
    const at = Math.min(total, Math.max(0, time * RATE));
    const a = Math.min(total - 1, Math.floor(at));
    return [a, a + 1, at - a];
  };
  return {
    length: seconds,
    offset(time, into) {
      const [a, b, t] = pick(time);
      const [p, q] = [frames[a], frames[b]];
      for (let j = 0; j < into.length; j++) into[j] = p[j] + (q[j] - p[j]) * t;
    },
    body(time) {
      const [a, b, t] = pick(time);
      const [p, q] = [bodies[a], bodies[b]];
      const mix = (m: number, n: number) => m + (n - m) * t;
      return { x: mix(p.x, q.x), yaw: mix(p.yaw, q.yaw), pitch: mix(p.pitch, q.pitch), crush: mix(p.crush, q.crush) };
    },
  };
}
