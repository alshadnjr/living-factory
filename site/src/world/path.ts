import type { Factory } from "../../../src/factory.ts";

export type Point = { x: number; z: number /** Direction of travel. */; dx: number; dz: number };
export type Layout = { length: number; at: (s: number) => Point; stations: { s: number; x: number; z: number }[]; width: number; depth: number; rows: number };

const GAP = 3.5;
const RADIUS = 3.1;
const LEAD = 2.4;

/** Short lines run straight. Longer ones turn round once, so the whole factory fits on a phone. */
export function layout(factory: Factory): Layout {
  const count = factory.machines.length;
  const back = count < 5 ? count : Math.ceil(count / 2);
  const front = count - back;
  const half = ((back - 1) * GAP) / 2 + LEAD;
  const straight = half * 2;
  const stations = factory.machines.map((_, i) => {
    if (i < back) return { s: LEAD + i * GAP, x: -half + LEAD + i * GAP, z: front ? -RADIUS : 0 };
    const x = half - LEAD - (i - back) * GAP;
    return { s: straight + Math.PI * RADIUS + (half - x), x, z: RADIUS };
  });
  if (!front) return { length: straight, at: (s) => ({ x: -half + s, z: 0, dx: 1, dz: 0 }), stations, width: straight, depth: 3, rows: 1 };

  const turn = Math.PI * RADIUS;
  const length = straight + turn + LEAD * 2 + (front - 1) * GAP;
  const at = (s: number): Point => {
    if (s <= straight) return { x: -half + s, z: -RADIUS, dx: 1, dz: 0 };
    if (s >= straight + turn) return { x: half - (s - straight - turn), z: RADIUS, dx: -1, dz: 0 };
    const angle = (s - straight) / RADIUS;
    return { x: half + Math.sin(angle) * RADIUS, z: -Math.cos(angle) * RADIUS, dx: Math.cos(angle), dz: Math.sin(angle) };
  };
  return { length, at, stations, width: straight + RADIUS, depth: RADIUS * 2 + 3, rows: 2 };
}
