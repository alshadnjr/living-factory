import { type Factory, SENSORS, type Sensor } from "./factory.ts";
import type { FaultKind } from "./sim.ts";

/**
 * Finds what is wrong from the readings alone. It never sees the simulator.
 *
 * It first learns what each sensor does on an ordinary day. After that it asks two questions:
 * which readings moved, and did they move together? A real fault shows up in several readings.
 * A broken sensor is on its own.
 */
export type Cause = FaultKind | "silent" | "unsure";
export type Move = "up" | "down" | "steady" | "flat" | "silent" | "learning";
/** `hint` is the change as a share of what counts as moved: 1 has moved, 0.6 is leaning that way. */
export type Reading = { sensor: Sensor; now: number; normal: number; move: Move; hint: number };
export type Finding = { machine: number; cause: Cause; sensor?: Sensor; readings: Reading[]; since: number };

export const LEARN = 60;
const WINDOW = 10;
/** Readings that must agree before anything is said. */
const AGREE = 5;
/** One reading on its own gets this long for the others to follow, because heat is slow. */
const PATIENCE = 22;
const STUCK = 14;
/** Once something is found, this many readings must say otherwise before the answer changes. Noise does not get to. */
const HOLD = 15;
export const BACKING = 0.4;
/** Smaller changes than these are ordinary, however steady the sensor is. */
const SMALLEST: Record<Sensor, number> = { heat: 0.06, vibration: 0.15, power: 0.055, speed: 0.07 };

type Track = { learned: number[]; recent: number[]; mean: number; spread: number; run: number; longest: number; last: number; at: number; gap: number };

const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;

export class Checker {
  readonly factory: Factory;
  private tracks: Record<Sensor, Track>[];
  private tick = 0;
  private pace: Record<Sensor, number> = { heat: 1, vibration: 1, power: 1, speed: 1 };
  /** What each machine looks like now, for how long, and since when it was not normal. */
  private state: { key: string; count: number; since: number; said?: Pick<Finding, "cause" | "sensor" | "since"> }[];

  constructor(factory: Factory) {
    this.factory = factory;
    const track = (): Track => ({ learned: [], recent: [], mean: 0, spread: 0, run: 1, longest: 1, last: Number.NaN, at: 0, gap: 1 });
    this.tracks = factory.machines.map(() => ({ heat: track(), vibration: track(), power: track(), speed: track() }));
    this.state = factory.machines.map(() => ({ key: "", count: 0, since: 0 }));
  }

  /** True once every sensor that has spoken has been heard for long enough. */
  get ready() {
    const heard = this.tracks.flatMap((m) => SENSORS.map((s) => m[s])).filter((t) => t.learned.length);
    return heard.length > 0 && heard.every((t) => t.learned.length >= LEARN);
  }

  add(machine: number, sensor: Sensor, value: number) {
    const track = this.tracks[machine]?.[sensor];
    if (!track || !Number.isFinite(value)) return;
    track.run = value === track.last ? track.run + 1 : 1;
    track.last = value;
    if (track.at) track.gap = Math.max(track.gap * 0.98, this.tick - track.at);
    track.at = this.tick;
    track.recent.push(value);
    if (track.recent.length > WINDOW) track.recent.shift();
    if (track.learned.length >= LEARN) return;
    track.longest = Math.max(track.longest, track.run);
    track.learned.push(value);
    track.mean = mean(track.learned);
    track.spread = Math.sqrt(mean(track.learned.map((v) => (v - track.mean) ** 2)));
  }

  /** What share of normal this kind of sensor reads across the line. The middle machine decides, so one bad sensor can't. */
  private middle(sensor: Sensor) {
    const shares = this.tracks
      .map((m) => m[sensor])
      .filter((t) => t.learned.length >= LEARN && t.mean > 0)
      .map((t) => mean(t.recent) / t.mean)
      .sort((a, b) => a - b);
    return shares.length ? (shares[Math.floor(shares.length / 2)] as number) : 1;
  }

  /** When the whole line slows down, less heat, vibration and power are ordinary too. */
  private findPace(): Record<Sensor, number> {
    const speed = this.middle("speed");
    const share = (sensor: Sensor) => (speed < 0.97 ? Math.min(1, this.middle(sensor)) : 1);
    return { heat: share("heat"), vibration: share("vibration"), power: share("power"), speed: share("speed") };
  }

  private read(machine: number, sensor: Sensor): Reading | null {
    const track = this.tracks[machine]?.[sensor];
    if (!track?.learned.length) return null;
    const now = mean(track.recent);
    const reading = { sensor, now, normal: track.mean, hint: 0 };
    if (track.learned.length < LEARN) return { ...reading, move: "learning" };
    if (this.tick - track.at > Math.max(15, track.gap * 5)) return { ...reading, move: "silent" };
    // A still machine reads exactly 0 again and again. That is not a stuck sensor.
    if (track.run > Math.max(STUCK, track.longest * 3) && Math.abs(track.last) > Math.abs(track.mean) * 0.02) return { ...reading, move: "flat" };
    const change = now - track.mean * this.pace[sensor];
    const needed = Math.max(Math.abs(track.mean) * SMALLEST[sensor], track.spread * 2.5);
    return { ...reading, hint: change / needed, move: Math.abs(change) < needed ? "steady" : change > 0 ? "up" : "down" };
  }

  readings(machine: number): Reading[] {
    return SENSORS.map((sensor) => this.read(machine, sensor)).filter((r) => r !== null);
  }

  private judge(readings: Reading[]): { cause: Cause; sensor?: Sensor; patience: number } | null {
    const move = Object.fromEntries(readings.map((r) => [r.sensor, r.move])) as Partial<Record<Sensor, Move>>;
    const speed = readings.find((r) => r.sensor === "speed");
    const lost = readings.find((r) => r.move === "silent");
    if (lost) return { cause: "silent", sensor: lost.sensor, patience: 0 };
    const flat = readings.find((r) => r.move === "flat");
    if (flat) return { cause: "stuck", sensor: flat.sensor, patience: 0 };

    const moved = readings.filter((r) => r.move === "up" || r.move === "down");
    if (!moved.length) return null;
    // Once one reading has moved, a smaller move in another is enough to back it up.
    const leans = (sensor: Sensor) => (readings.find((r) => r.sensor === sensor)?.hint ?? 0) > BACKING;
    // Pulling hard and going nowhere.
    if (speed && speed.now < speed.normal * 0.3 && move.power === "up") return { cause: "jam", patience: 0 };
    // Slower and using less: it is waiting for another machine, or someone slowed the line.
    if (move.speed === "down" && move.power === "down") return null;
    if (move.vibration === "up" && (leans("power") || leans("heat"))) return { cause: "bearing", patience: 0 };
    // A hot motor works harder, or is slowed down to protect it.
    if (move.heat === "up" && (leans("power") || move.speed === "down")) return { cause: "overheating", patience: 6 };
    if (moved.length === 1 && readings.length > 1) return { cause: "drift", sensor: moved[0]?.sensor as Sensor, patience: PATIENCE };
    return { cause: "unsure", patience: PATIENCE };
  }

  /** Call once after each round of readings. */
  check(): Finding[] {
    this.tick += 1;
    this.pace = this.findPace();
    const findings: Finding[] = [];
    const all = this.factory.machines.map((_, machine) => this.readings(machine));
    const verdicts = all.map((readings) => this.judge(readings));
    const jammed = this.state.findIndex((s, i) => verdicts[i]?.cause === "jam" || s.said?.cause === "jam");
    const hot = this.state.findIndex((s) => s.said?.cause === "overheating");
    const slowing = jammed >= 0 ? jammed : hot;
    all.forEach((readings, machine) => {
      let verdict = verdicts[machine] ?? null;
      const state = this.state[machine] as (typeof this.state)[number];
      // Around a jam the other machines run empty or back up, each at its own time, and cool down. That is not a fault,
      // so nothing new is said about them until the line runs. Only a dead or frozen sensor still shows.
      // An overheating motor slows the line too, so there only a change in speed or power is explained away.
      const explained =
        jammed >= 0
          ? verdict?.cause !== "silent" && verdict?.cause !== "stuck"
          : verdict?.cause === "unsure" || (verdict?.cause === "drift" && (verdict.sensor === "speed" || verdict.sensor === "power"));
      if (slowing >= 0 && slowing !== machine && explained) {
        const before = (this.state[slowing]?.since ?? 0) - WINDOW;
        if (state.said && state.said.since >= before) state.said = undefined;
        verdict = null;
        Object.assign(state, { key: "", count: 0 });
      }
      const key = verdict ? `${verdict.cause}/${verdict.sensor ?? ""}` : "";
      if (key !== state.key) Object.assign(state, { key, count: 1, since: state.key && key ? state.since : this.tick });
      else state.count += 1;
      const needed = (verdict ? AGREE + verdict.patience : 0) + (state.said ? HOLD : 0);
      if (state.count >= needed) state.said = verdict ? { cause: verdict.cause, sensor: verdict.sensor, since: state.since } : undefined;
      if (state.said) findings.push({ machine, readings, ...state.said });
    });
    // A machine that has stopped explains more than a warm motor, and a machine more than a sensor.
    const weight: Record<Cause, number> = { jam: 0, bearing: 1, overheating: 2, silent: 3, stuck: 4, drift: 5, unsure: 6 };
    return findings.sort((a, b) => weight[a.cause] - weight[b.cause] || a.since - b.since);
  }
}

export const isSensorFault = (cause: Cause) => cause === "stuck" || cause === "drift" || cause === "silent";
