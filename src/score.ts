import { type Cause, Checker, LEARN } from "./check.ts";
import { type Factory, SENSORS } from "./factory.ts";
import { FAULTS, type Fault, random, randomFault, Simulator } from "./sim.ts";

export type Trial = { truth: Fault | null; answer: { cause: Cause; machine: number } | null; after: number; early: boolean; blamed: boolean };
export type Score = {
  trials: number;
  right: number;
  /** For each true cause: how often each answer was given. "none" means nothing was reported. */
  table: Record<string, Record<string, number>>;
  /** The right cause, on the wrong machine. */
  wrongMachine: number;
  /** Runs of each problem in which a healthy machine was blamed at any time, also after the first answer. */
  blamed: Record<string, number>;
  /** Middle number of readings between the start of a fault and the first right answer. */
  wait: Record<string, number>;
};

const WATCH = 150;

/** Runs one factory day: learn, run well for a while, then break. The first answer counts, and it can't be taken back. */
export function runTrial(factory: Factory, kind: (typeof FAULTS)[number] | "none", seed: number): Trial {
  const rng = random(seed ^ 0x5eed);
  const sim = new Simulator(factory, seed);
  const checker = new Checker(factory);
  const truth = kind === "none" ? null : randomFault(factory, kind, rng);
  const start = LEARN + 20 + Math.floor(rng.next() * 60);
  // On some days the operator slows the line. That must not raise an alarm.
  const slowAt = rng.next() < 0.4 ? LEARN + 5 + Math.floor(rng.next() * 100) : -1;
  const slowTo = 0.7 + rng.next() * 0.25;
  let said: Pick<Trial, "answer" | "after" | "early"> | null = null;
  let blamed = false;
  for (let t = 0; t < start + WATCH; t++) {
    if (t === start && truth) sim.break(truth);
    if (t === slowAt) sim.setSpeed = slowTo;
    sim.step().forEach((readings, machine) => {
      for (const sensor of SENSORS) checker.add(machine, sensor, readings[sensor]);
    });
    const findings = checker.check();
    const [first] = findings;
    if (first) said ??= { answer: { cause: first.cause, machine: first.machine }, after: t - start, early: t < start };
    blamed ||= findings.some((f) => f.machine !== truth?.machine);
  }
  return { truth, blamed, ...(said ?? { answer: null, after: WATCH, early: false }) };
}

export function score(factory: Factory, each: number, firstSeed: number): Score {
  const result: Score = { trials: 0, right: 0, table: {}, wrongMachine: 0, blamed: {}, wait: {} };
  for (const kind of [...FAULTS, "none"] as const) {
    const row: Record<string, number> = {};
    const waits: number[] = [];
    for (let i = 0; i < each; i++) {
      const { truth, answer, after, early, blamed } = runTrial(factory, kind, firstSeed + result.trials);
      result.trials += 1;
      result.blamed[kind] = (result.blamed[kind] ?? 0) + Number(blamed);
      const said = early ? "false alarm" : (answer?.cause ?? "none");
      row[said] = (row[said] ?? 0) + 1;
      if (said !== kind) continue;
      if (truth && answer?.machine !== truth.machine) result.wrongMachine += 1;
      else {
        result.right += 1;
        waits.push(after);
      }
    }
    result.table[kind] = row;
    if (kind !== "none" && waits.length) result.wait[kind] = waits.sort((a, b) => a - b)[Math.floor(waits.length / 2)] as number;
  }
  return result;
}
