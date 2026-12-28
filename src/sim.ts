import { type Factory, SENSORS, type Sensor } from "./factory.ts";

/** Everything that can go wrong. The first three are the machine's fault, the last two are the sensor's. */
export const FAULTS = ["overheating", "bearing", "jam", "stuck", "drift"] as const;
export type FaultKind = (typeof FAULTS)[number];
export type Fault = {
  kind: FaultKind;
  machine: number;
  /** For stuck and drift: which sensor is wrong. */
  sensor?: Sensor;
  /** 1 is ordinary. Lower is harder to see. */
  strength?: number;
  /** For drift: which way the reading wanders. */
  direction?: 1 | -1;
};
export type Readings = Record<Sensor, number>;

export const ROOM = 22;
const BUFFER = 14;

/** Small seeded random numbers, so every run can be repeated exactly. */
export function random(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const normal = () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
  return { next, normal };
}

/** A line of machines with small stores between them. One step is one reading from every sensor. */
export class Simulator {
  readonly factory: Factory;
  /** How fast each machine really runs: 1 is full speed, 0 is standing still. */
  rate: number[];
  /** How full the belt in front of each machine is, from 0 to 1. */
  waiting: number[];
  /** How fast the operator has set the whole line. */
  setSpeed = 1;
  fault: Fault | null = null;
  private age = 0;
  private heat: number[];
  private wander: number[];
  private frozen: number | null = null;
  private rng: ReturnType<typeof random>;

  constructor(factory: Factory, seed = 1) {
    this.factory = factory;
    this.rng = random(seed);
    this.rate = factory.machines.map(() => 1);
    this.waiting = factory.machines.map(() => 0.3);
    this.heat = factory.machines.map((m) => m.normal.heat);
    this.wander = factory.machines.map(() => 0);
  }

  break(fault: Fault) {
    this.fault = fault;
    this.age = 0;
    this.frozen = null;
  }

  repair() {
    this.fault = null;
    this.frozen = null;
  }

  step(): Readings[] {
    const { machines, speed } = this.factory;
    const { fault } = this;
    const strength = fault?.strength ?? 1;
    this.age += 1;
    const grown = Math.min(1, this.age / 25) * strength;

    // Each machine takes what waits in front of it, if there is room behind it.
    const can = machines.map((_, i) => {
      if (fault?.machine !== i) return this.setSpeed;
      if (fault.kind === "jam") return this.setSpeed * Math.max(0, 1 - this.age / 3);
      if (fault.kind === "overheating") return this.setSpeed * (1 - 0.12 * grown);
      return this.setSpeed;
    });
    for (let i = 0; i < machines.length; i++) {
      const supply = i === 0 ? 1 : (this.waiting[i] as number) * BUFFER;
      const room = i === machines.length - 1 ? 1 : (1 - (this.waiting[i + 1] as number)) * BUFFER;
      const rate = Math.max(0, Math.min(can[i] as number, supply, room));
      this.rate[i] = rate;
      if (i > 0) this.waiting[i] = Math.max(0, (this.waiting[i] as number) - rate / BUFFER);
      if (i < machines.length - 1) this.waiting[i + 1] = Math.min(1, (this.waiting[i + 1] as number) + rate / BUFFER);
    }

    return machines.map((machine, i) => {
      const hit = fault?.machine === i ? fault : null;
      const rate = this.rate[i] as number;
      // Load is never perfectly even: this slow wander moves power, heat and vibration together.
      this.wander[i] = (this.wander[i] as number) * 0.95 + this.rng.normal() * 0.006;
      const load = (0.35 + 0.65 * rate) * (1 + (this.wander[i] as number));

      let power = load;
      let cooling = 1;
      let shake = (0.3 + 0.7 * rate) * (1 + (this.wander[i] as number));
      if (hit?.kind === "overheating") {
        power *= 1 + 0.14 * grown;
        cooling += 0.5 * grown;
      } else if (hit?.kind === "bearing") {
        shake *= 1 + 1.5 * grown;
        power *= 1 + 0.12 * grown;
        cooling += 0.15 * grown;
      } else if (hit?.kind === "jam" && this.age > 2) {
        power = 1.35 + 0.3 * strength;
      }
      const target = ROOM + (machine.normal.heat - ROOM) * power * cooling;
      this.heat[i] = (this.heat[i] as number) + (target - (this.heat[i] as number)) / 18;

      const noisy = (value: number, share: number) => Math.max(0, value * (1 + this.rng.normal() * share));
      const readings: Readings = {
        heat: (this.heat[i] as number) + this.rng.normal() * 0.35,
        vibration: noisy(machine.normal.vibration * shake, 0.05),
        power: noisy(machine.normal.power * power, 0.02),
        speed: noisy(speed * rate, 0.015),
      };
      if (hit?.sensor && hit.kind === "stuck") {
        this.frozen ??= readings[hit.sensor];
        readings[hit.sensor] = this.frozen;
      }
      if (hit?.sensor && hit.kind === "drift") {
        const normal = hit.sensor === "speed" ? speed : machine.normal[hit.sensor];
        const share = Math.min(0.45, this.age * 0.009 * strength) * (hit.direction ?? 1);
        readings[hit.sensor] = Math.max(0, readings[hit.sensor] + normal * share);
      }
      return readings;
    });
  }
}

/** A random but fair fault: any machine, any sensor, weak to strong. */
export function randomFault(factory: Factory, kind: FaultKind, rng: ReturnType<typeof random>): Fault {
  const machine = Math.floor(rng.next() * factory.machines.length);
  const strength = 0.5 + rng.next();
  if (kind !== "stuck" && kind !== "drift") return { kind, machine, strength };
  const sensor = SENSORS[Math.floor(rng.next() * SENSORS.length)] as Sensor;
  return { kind, machine, strength, sensor, direction: rng.next() < 0.5 ? 1 : -1 };
}
