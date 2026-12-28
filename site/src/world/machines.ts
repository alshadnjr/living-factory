import { BoxGeometry, type BufferGeometry, Color, CylinderGeometry, Float32BufferAttribute, SphereGeometry } from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Kind } from "../../../src/factory.ts";

/*
 * Each machine is a few simple shapes, merged by material, so a whole factory needs few draw calls.
 * The belt runs along x at z = 0 with its top at BELT. The machine stands behind it, on the -z side.
 */
export const BELT = 0.9;
export const PALE = "#e6eae1";
export const GREEN = "#4d7f6d";
export const DARK = "#24332d";
export const YELLOW = "#f2c230";
export const STEEL = "#b7c0bc";

type Move = { kind: "spin" | "bob" | "swing"; axis: "x" | "y" | "z"; amount: number; speed: number; at: [number, number, number] };
export type Parts = { body: BufferGeometry; steel: BufferGeometry | null; moving: BufferGeometry | null; move: Move | null; height: number };

const paint = (geometry: BufferGeometry, color: string) => {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  const { r, g, b } = new Color(color);
  const count = flat.getAttribute("position").count;
  flat.setAttribute(
    "color",
    new Float32BufferAttribute(
      new Float32Array(count * 3).map((_, i) => [r, g, b][i % 3] as number),
      3,
    ),
  );
  return flat;
};
export const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: string, round = 0.05) =>
  paint((round ? new RoundedBoxGeometry(w, h, d, 2, Math.min(round, w / 2.1, h / 2.1, d / 2.1)) : new BoxGeometry(w, h, d)).translate(x, y, z), color);
export const tube = (r: number, h: number, x: number, y: number, z: number, color: string, axis: "x" | "y" | "z" = "y", top = r) => {
  const g = new CylinderGeometry(top, r, h, 24);
  if (axis === "x") g.rotateZ(Math.PI / 2);
  if (axis === "z") g.rotateX(Math.PI / 2);
  return paint(g.translate(x, y, z), color);
};
const ball = (r: number, x: number, y: number, z: number, color: string) => paint(new SphereGeometry(r, 20, 14).translate(x, y, z), color);
export const merge = (list: BufferGeometry[]) => (list.length ? mergeGeometries(list) : null);

const around = (n: number, r: number, make: (x: number, z: number) => BufferGeometry) =>
  Array.from({ length: n }, (_, i) => make(Math.cos((i / n) * Math.PI * 2) * r, Math.sin((i / n) * Math.PI * 2) * r));

/** A cabinet behind the belt, on a green plinth, with a door, a screen and vents. */
const cabinet = (w: number, h: number, d = 1.1) => [
  box(w + 0.1, 0.22, d + 0.1, 0, 0.11, -0.5 - d / 2, GREEN, 0.03),
  box(w, h, d, 0, 0.2 + h / 2, -0.5 - d / 2, PALE, 0.08),
  box(w * 0.42, h * 0.42, 0.03, -w * 0.22, 0.2 + h * 0.26, -0.49, "#dfe5dc", 0.01),
  ...[0, 1, 2, 3].map((i) => box(w * 0.26, 0.025, 0.03, w * 0.26, 0.42 + i * 0.08, -0.49, DARK, 0)),
];
const screen = (x: number, y: number, z: number) => [box(0.46, 0.34, 0.07, x, y, z, DARK, 0.02), box(0.38, 0.26, 0.02, x, y, z + 0.04, "#8fd0b4", 0)];

type Raw = { body: BufferGeometry[]; steel?: BufferGeometry[]; moving?: BufferGeometry[]; move?: Move; height: number };

const BUILD: Record<Kind, () => Raw> = {
  tank: () => ({
    body: [
      ...cabinet(1.3, 0.7),
      tube(0.72, 1.5, 0, 1.75, -1.05, PALE),
      tube(0.72, 0.4, 0, 0.98, -1.05, PALE, "y", 0.72),
      tube(0.735, 0.14, 0, 2.2, -1.05, GREEN),
      tube(0.735, 0.14, 0, 1.3, -1.05, GREEN),
      ...screen(0.4, 0.62, -0.46),
    ],
    steel: [tube(0.09, 1.1, 0, 1.55, -0.02, STEEL), tube(0.09, 0.6, 0, 2.06, -0.3, STEEL, "z"), tube(0.6, 0.1, 0, 2.55, -1.05, STEEL)],
    moving: [tube(0.2, 0.4, 0, 0.2, 0, GREEN), box(0.7, 0.07, 0.12, 0, 0.02, 0, YELLOW, 0.02)],
    move: { kind: "spin", axis: "y", amount: 1, speed: 3, at: [0, 2.62, -1.05] },
    height: 3.05,
  }),
  filler: () => ({
    body: [...cabinet(2, 1.7), box(2, 0.42, 1.35, 0, 2.1, -0.62, PALE, 0.08), box(2.02, 0.1, 1.37, 0, 1.93, -0.62, GREEN, 0.02), ...screen(0.62, 1.45, -0.46)],
    steel: [tube(0.5, 0.62, -0.42, 2.6, -0.85, STEEL), tube(0.52, 0.06, -0.42, 2.93, -0.85, STEEL), tube(0.06, 0.9, 0.5, 2.5, -0.85, STEEL), tube(0.06, 0.9, 0.05, 2.78, -0.85, STEEL, "x")],
    moving: [box(1.7, 0.1, 0.22, 0, 0.18, 0, YELLOW, 0.03), ...[-0.62, -0.21, 0.21, 0.62].flatMap((x) => [tube(0.055, 0.34, x, 0, 0, STEEL), tube(0.02, 0.14, x, -0.2, 0, DARK)])],
    move: { kind: "bob", axis: "y", amount: 0.07, speed: 5, at: [0, 1.76, 0] },
    height: 3,
  }),
  capper: () => ({
    body: [...cabinet(1.5, 1.5), box(0.9, 0.5, 1.5, 0, 2.35, -0.62, PALE, 0.1), box(0.6, 0.7, 0.6, 0, 1.95, -1.1, PALE, 0.05), ...screen(0.45, 1.25, -0.46)],
    steel: [tube(0.12, 0.5, 0, 2.0, 0, STEEL), tube(0.34, 0.5, -0.5, 2.75, -1, STEEL, "y", 0.5), tube(0.05, 1, -0.5, 2.1, -0.55, STEEL)],
    moving: [tube(0.5, 0.14, 0, 0.12, 0, GREEN), ...around(6, 0.38, (x, z) => tube(0.075, 0.26, x, -0.06, z, YELLOW))],
    move: { kind: "spin", axis: "y", amount: 1, speed: 4, at: [0, 1.7, 0] },
    height: 3.05,
  }),
  labeller: () => ({
    body: [...cabinet(1.8, 1.3), box(1.7, 1.15, 0.16, 0, 2.05, -0.62, PALE, 0.05), box(0.3, 0.5, 0.3, 0.1, 1.22, -0.34, GREEN, 0.04), ...screen(0.62, 1.12, -0.46)],
    steel: [tube(0.05, 0.3, 0.5, 1.7, -0.42, STEEL, "z"), tube(0.05, 0.3, 0.1, 1.72, -0.42, STEEL, "z")],
    moving: [tube(0.42, 0.18, 0, 0, 0, YELLOW, "z"), tube(0.14, 0.2, 0, 0, 0, DARK, "z"), ...around(5, 0.28, (x, z) => tube(0.05, 0.2, x, z, 0, PALE, "z"))],
    move: { kind: "spin", axis: "z", amount: 1, speed: 2.4, at: [-0.36, 2.12, -0.42] },
    height: 2.7,
  }),
  conveyor: () => ({
    body: [
      box(2.3, 0.2, 0.9, 0, 0.1, -0.95, GREEN, 0.03),
      box(0.8, 0.8, 0.7, 0.55, 0.6, -0.95, PALE, 0.08),
      ...[-0.95, 0.95].flatMap((x) => [box(0.1, 1.15, 0.1, x, 1.4, -0.42, PALE, 0.03), box(0.1, 1.15, 0.1, x, 1.4, 0.42, PALE, 0.03), box(0.1, 0.1, 0.94, x, 1.98, 0, PALE, 0.03)]),
      box(2, 0.1, 0.1, 0, 1.98, -0.42, GREEN, 0.03),
      ...screen(0.55, 1.25, -0.8),
    ],
    steel: [tube(0.28, 0.85, -0.35, 0.62, -0.95, STEEL, "x"), ...[0, 1, 2, 3, 4].map((i) => tube(0.31, 0.03, -0.1 - i * 0.13, 0.62, -0.95, STEEL, "x"))],
    moving: [tube(0.3, 0.08, 0, 0, 0, YELLOW, "x"), box(0.1, 0.5, 0.08, 0.02, 0, 0, DARK, 0.01), box(0.1, 0.08, 0.5, 0.02, 0, 0, DARK, 0.01)],
    move: { kind: "spin", axis: "x", amount: 1, speed: 5, at: [-0.86, 0.62, -0.95] },
    height: 2.35,
  }),
  oven: () => ({
    body: [
      box(2.7, 0.5, 1.7, 0, 0.25, -0.25, GREEN, 0.03),
      box(2.7, 1.1, 0.4, 0, 1.0, -0.9, PALE, 0.06),
      box(2.7, 0.75, 1.7, 0, 1.95, -0.25, PALE, 0.12),
      box(2.7, 0.32, 0.16, 0, 0.68, 0.52, PALE, 0.04),
      ...[-0.85, 0, 0.85].map((x) => box(0.56, 0.2, 0.03, x, 1.95, 0.61, "#f08a34", 0)),
      ...screen(1.05, 1.0, 0.6),
    ],
    steel: [tube(0.16, 0.9, -0.7, 2.7, -0.5, STEEL), tube(0.16, 0.9, 0.7, 2.7, -0.5, STEEL), tube(0.21, 0.06, -0.7, 3.15, -0.5, STEEL), tube(0.21, 0.06, 0.7, 3.15, -0.5, STEEL)],
    height: 3.25,
  }),
  press: () => ({
    body: [
      box(1.7, 0.7, 1.6, 0, 0.35, -0.2, GREEN, 0.05),
      box(1.7, 0.6, 1.5, 0, 2.6, -0.2, PALE, 0.1),
      box(0.6, 0.2, 0.6, 0, 2.98, -0.2, GREEN, 0.05),
      box(0.3, 1.2, 0.5, 1.02, 1.5, -0.6, PALE, 0.05),
      ...screen(1.02, 1.55, -0.32),
    ],
    steel: [-0.7, 0.7].flatMap((x) => [tube(0.09, 1.7, x, 1.5, 0.42, STEEL), tube(0.09, 1.7, x, 1.5, -0.8, STEEL)]),
    moving: [box(1.5, 0.3, 1.3, 0, 0, -0.2, YELLOW, 0.05), tube(0.16, 0.7, 0, 0.45, -0.2, STEEL), box(0.8, 0.2, 0.7, 0, -0.24, 0, DARK, 0.03)],
    move: { kind: "bob", axis: "y", amount: 0.24, speed: 4, at: [0, 1.82, 0] },
    height: 3.15,
  }),
  inspector: () => ({
    body: [
      ...cabinet(1.2, 0.9, 0.9),
      box(0.3, 2.2, 0.3, -0.75, 1.1, -0.55, GREEN, 0.05),
      box(0.3, 2.2, 0.3, 0.75, 1.1, -0.55, GREEN, 0.05),
      box(1.9, 0.5, 1.3, 0, 2.35, -0.1, PALE, 0.12),
      ...screen(0.3, 1.0, -0.46),
    ],
    steel: [tube(0.16, 0.3, 0, 2.0, 0, STEEL), tube(0.11, 0.1, 0, 1.82, 0, DARK)],
    moving: [box(0.05, 0.05, 0.9, 0, 0, 0, "#8fd0b4", 0), box(0.12, 0.12, 0.12, 0, 0.05, -0.45, YELLOW, 0.02)],
    move: { kind: "bob", axis: "x", amount: 0.55, speed: 3, at: [0, 1.7, 0] },
    height: 2.65,
  }),
  packer: () => ({
    body: [
      ...cabinet(2.3, 2.1, 1.2),
      box(2.3, 0.4, 1.5, 0, 2.3, -0.4, PALE, 0.1),
      box(0.16, 1.4, 0.3, -1.07, 1.6, 0.2, GREEN, 0.03),
      box(0.16, 1.4, 0.3, 1.07, 1.6, 0.2, GREEN, 0.03),
      box(1, 0.12, 0.7, -0.3, 2.72, -0.9, "#c79a62", 0.02),
      box(1, 0.12, 0.7, -0.3, 2.86, -0.9, "#d3a973", 0.02),
      box(1, 0.12, 0.7, -0.3, 3.0, -0.9, "#c79a62", 0.02),
      ...screen(0.75, 1.5, -0.46),
    ],
    steel: [tube(0.05, 2.1, 0, 2.02, 0.12, STEEL, "x")],
    moving: [box(0.3, 0.22, 0.34, 0, 0.32, 0.02, YELLOW, 0.04), tube(0.05, 0.5, 0, 0.05, 0, STEEL), box(0.8, 0.08, 0.5, 0, -0.2, 0, DARK, 0.02)],
    move: { kind: "bob", axis: "y", amount: 0.13, speed: 3.4, at: [0, 1.75, 0.12] },
    height: 3.1,
  }),
  robot: () => ({
    body: [box(1.3, 0.3, 1.3, 0, 0.15, -1.2, GREEN, 0.05), tube(0.42, 0.5, 0, 0.55, -1.2, PALE), box(0.7, 1.1, 0.5, 1.1, 0.55, -1.4, PALE, 0.06), ...screen(1.1, 0.85, -1.12)],
    moving: [
      ball(0.36, 0, 0.1, 0, YELLOW),
      (() => box(0.3, 1.5, 0.34, 0, 0.75, 0, YELLOW, 0.08).rotateX(0.35).translate(0, 0.1, 0))(),
      ball(0.24, 0, 1.55, 0.52, DARK),
      (() => box(0.24, 1.2, 0.26, 0, -0.55, 0, YELLOW, 0.08).rotateX(-0.95).translate(0, 1.55, 0.52))(),
      box(0.16, 0.5, 0.16, 0, 0.95, 1.42, DARK, 0.03),
      box(0.5, 0.08, 0.3, 0, 0.7, 1.42, STEEL, 0.02),
    ],
    move: { kind: "swing", axis: "y", amount: 0.7, speed: 1.6, at: [0, 0.8, -1.2] },
    height: 2.75,
  }),
  palletiser: () => ({
    body: [
      box(2.5, 0.16, 2.3, 0, 0.08, -0.95, GREEN, 0.03),
      ...[-1.12, 1.12].flatMap((x) => [box(0.2, 3, 0.2, x, 1.6, -0.6, PALE, 0.04), box(0.2, 3, 0.2, x, 1.6, -1.95, PALE, 0.04), box(0.2, 0.2, 1.55, x, 3.05, -1.27, PALE, 0.04)]),
      box(2.44, 0.26, 0.26, 0, 3.05, -0.6, GREEN, 0.04),
      box(2.44, 0.26, 0.26, 0, 3.05, -1.95, GREEN, 0.04),
      box(1.5, 0.12, 1, 0, 0.24, -1.27, "#c79a62", 0.02),
      ...screen(-1.12, 1.3, -0.44),
    ],
    moving: [box(2.1, 0.14, 0.2, 0, 0.2, 0.55, YELLOW, 0.03), box(2.1, 0.14, 0.2, 0, 0.2, -0.55, YELLOW, 0.03), box(0.5, 0.3, 0.9, 0, 0.2, 0, DARK, 0.04), tube(0.06, 0.8, 0, 0.7, 0, STEEL)],
    move: { kind: "bob", axis: "y", amount: 0.28, speed: 1.8, at: [0, 1.95, -1.27] },
    height: 3.25,
  }),
};

export function buildMachine(kind: Kind): Parts {
  const raw = BUILD[kind]();
  return { body: merge(raw.body) as BufferGeometry, steel: merge(raw.steel ?? []), moving: merge(raw.moving ?? []), move: raw.move ?? null, height: raw.height };
}
