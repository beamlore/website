/** The car as nodes and beams, the way BeamNG builds its vehicles. Units are metres, x points forward. */

type Keys = [x: number, value: number][];

/** Monotone curve through the keys, so panels stay smooth without overshooting */
function curve(keys: Keys) {
  const n = keys.length;
  const slope = keys.slice(1).map(([x, v], i) => (v - keys[i][1]) / (x - keys[i][0]));
  const tangent = keys.map((_, i) => {
    if (i === 0) return slope[0];
    if (i === n - 1) return slope[n - 2];
    const [a, b] = [slope[i - 1], slope[i]];
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  });
  return (x: number) => {
    if (x <= keys[0][0]) return keys[0][1];
    if (x >= keys[n - 1][0]) return keys[n - 1][1];
    const i = keys.findIndex(([k]) => k > x) - 1;
    const h = keys[i + 1][0] - keys[i][0];
    const t = (x - keys[i][0]) / h;
    const [t2, t3] = [t * t, t * t * t];
    return (2 * t3 - 3 * t2 + 1) * keys[i][1] + (t3 - 2 * t2 + t) * h * tangent[i] + (3 * t2 - 2 * t3) * keys[i + 1][1] + (t3 - t2) * h * tangent[i + 1];
  };
}

export const WHEEL = { front: 1.27, rear: -1.23, radius: 0.325, y: 0.325, track: 0.75, width: 0.21 };
const ARCH = 0.385;

const top = curve([[-1.98, 0.9], [-1.9, 1.02], [-1.62, 1.29], [-1.35, 1.385], [-0.8, 1.43], [-0.25, 1.435], [0.08, 1.4], [0.72, 1.0], [0.86, 0.955], [1.3, 0.9], [1.75, 0.8], [1.95, 0.7], [2.0, 0.64]]);
const belt = curve([[-1.98, 0.86], [-1.7, 0.95], [-1.2, 0.94], [0, 0.895], [0.8, 0.875], [1.3, 0.83], [1.75, 0.735], [1.95, 0.64], [2.0, 0.59]]);
const plan = curve([[-1.98, 0.7], [-1.88, 0.77], [-1.6, 0.815], [-1.2, 0.835], [0, 0.825], [1.2, 0.835], [1.6, 0.805], [1.85, 0.735], [1.96, 0.65], [2.0, 0.58]]);
const roof = curve([[-1.98, 0.6], [-1.7, 0.575], [-1.2, 0.575], [-0.2, 0.575], [0.1, 0.59], [0.72, 0.7], [0.9, 0.73], [1.6, 0.69], [1.95, 0.55], [2.0, 0.48]]);
const floor = curve([[-1.98, 0.42], [-1.85, 0.3], [-1.6, 0.21], [1.6, 0.19], [1.9, 0.2], [2.0, 0.26]]);

export const STATIONS = [-1.98, -1.93, -1.84, -1.72, -1.6, -1.53, -1.43, -1.33, -1.23, -1.13, -1.03, -0.93, -0.86, -0.7, -0.5, -0.3, -0.1, 0.08, 0.24, 0.4, 0.56, 0.72, 0.84, 0.9, 0.97, 1.07, 1.17, 1.27, 1.37, 1.47, 1.57, 1.64, 1.74, 1.85, 1.94, 2.0];

function arch(x: number) {
  const d = Math.min(Math.abs(x - WHEEL.front), Math.abs(x - WHEEL.rear));
  return d < ARCH ? WHEEL.y + Math.sqrt(ARCH * ARCH - d * d) : 0;
}

/** Half a cross section, from the middle of the floor over the side to the middle of the roof */
export function section(x: number): [y: number, z: number][] {
  const w = plan(x);
  const b = belt(x);
  const t = top(x);
  const r = roof(x);
  const low = floor(x);
  const lift = arch(x);
  const near = Math.min(Math.abs(x - WHEEL.front), Math.abs(x - WHEEL.rear));
  const flare = near < 0.55 ? 0.028 * Math.cos((near / 0.55) * (Math.PI / 2)) : 0;
  const side = (y: number) => Math.max(y, lift);
  const y1 = side(low + 0.02);
  const y2 = Math.max(side(low + 0.12), y1 + 0.004);
  const mid = Math.max(low + (b - low) * 0.55, y2 + 0.012);
  const high = Math.max(b - 0.07, mid + 0.02);
  return [
    [low, 0],
    [low, w * 0.62],
    [y1, w - 0.03 + flare],
    [y2, w + flare],
    [mid, w + 0.012 + flare],
    [high, w - 0.004 + flare * 0.4],
    [b, w - 0.045],
    [b + (t - 0.035 - b) * 0.5, (w - 0.045) * 0.52 + r * 0.48],
    [t - 0.035, r],
    [t - 0.008, r * 0.62],
    [t, 0],
  ];
}

export type Part = "body" | "glass" | "under" | "lamp" | "tail";

export interface CarShape {
  nodes: Float32Array;
  /** The third value is how strong the line shows */
  beams: [number, number, number][];
  faces: { part: Part; at: [number, number, number] }[];
}

const ROW = { belt: 6, roof: 8 };

export function buildCar(): CarShape {
  const half = section(0).length;
  const ring = half * 2 - 2;
  const nodes: number[] = [];
  for (const x of STATIONS) {
    const s = section(x);
    for (const [y, z] of s) nodes.push(x, y, z);
    for (let i = half - 2; i > 0; i--) nodes.push(x, s[i][0], -s[i][1]);
  }
  const at = (station: number, i: number) => station * ring + ((i + ring) % ring);
  const beams: CarShape["beams"] = [];
  const faces: CarShape["faces"] = [];

  STATIONS.forEach((x, s) => {
    for (let i = 0; i < ring; i++) {
      const inner = Math.min(i, ring - i);
      const tone = inner === 0 || inner < 2 ? 0.15 : 1;
      beams.push([at(s, i), at(s, i + 1), tone * 0.7]);
      if (s === STATIONS.length - 1) continue;
      // The lines along the car carry its shape, the diagonals stay quiet
      beams.push([at(s, i), at(s + 1, i), tone * (inner === ROW.belt || inner === ROW.roof ? 1.5 : 0.8)]);
      beams.push((s + i) % 2 ? [at(s, i), at(s + 1, i + 1), tone * 0.32] : [at(s, i + 1), at(s + 1, i), tone * 0.32]);

      const row = i < half - 1 ? i : ring - 1 - i;
      const m = (x + STATIONS[s + 1]) / 2;
      const sideGlass = row >= ROW.belt && row < ROW.roof && m > -1.45 && m < 0.56 && !(m > -0.62 && m < -0.5);
      const screen = row >= ROW.roof && ((m > 0.08 && m < 0.72) || (m > -1.88 && m < -1.55));
      const lamp = row === ROW.belt - 1 && (m > 1.74 ? "lamp" : m < -1.84 ? "tail" : null);
      const part: Part = lamp || (row < 2 ? "under" : sideGlass || screen ? "glass" : "body");
      const [a, b, c, d] = [at(s, i), at(s, i + 1), at(s + 1, i + 1), at(s + 1, i)];
      if ((s + i) % 2) faces.push({ part, at: [a, c, b] }, { part, at: [a, d, c] });
      else faces.push({ part, at: [a, d, b] }, { part, at: [b, d, c] });
    }
  });

  // Nose and tail: rows across the car, bulging a little
  const COLUMNS = 8;
  for (const [s, front] of [[STATIONS.length - 1, true], [0, false]] as const) {
    const rows: number[][] = [];
    for (let i = 1; i < half - 1; i++) {
      const [, y, z] = nodes.slice(at(s, i) * 3, at(s, i) * 3 + 3);
      const row = [at(s, i)];
      for (let c = 1; c < COLUMNS; c++) {
        const t = 1 - (2 * c) / COLUMNS;
        row.push(nodes.length / 3);
        nodes.push(STATIONS[s] + (front ? 0.07 : -0.05) * (1 - t * t), y, z * t);
      }
      row.push(at(s, -i));
      rows.push(row);
    }
    const tri = (part: Part, a: number, b: number, c: number) => faces.push({ part, at: front ? [a, b, c] : [a, c, b] });
    rows.forEach((row, r) => {
      for (let c = 0; c < COLUMNS; c++) {
        beams.push([row[c], row[c + 1], 0.8]);
        const next = rows[r + 1];
        if (!next) {
          tri("body", row[c], row[c + 1], at(s, half - 1));
          continue;
        }
        const outer = c < 2 || c >= COLUMNS - 2;
        const part: Part = r + 1 === ROW.belt - 1 && outer ? (front ? "lamp" : "tail") : "body";
        tri(part, row[c], row[c + 1], next[c + 1]);
        tri(part, row[c], next[c + 1], next[c]);
        beams.push([row[c], next[c], 0.6], [row[c], next[c + 1], 0.25]);
      }
    });
    for (let c = 0; c < COLUMNS; c++) tri("under", at(s, 0), rows[0][c + 1], rows[0][c]);
  }
  return { nodes: new Float32Array(nodes), beams, faces };
}
