import type { Now } from "./answer.ts";
import { Checker, type Finding, LEARN } from "./check.ts";
import { type Factory, SENSORS, type Sensor } from "./factory.ts";
import { type Fault, type Readings, Simulator } from "./sim.ts";

const KEEP = 90;

/** One factory line with its checker, fed by the simulator or by real sensors. */
export class Line {
  readonly factory: Factory;
  readonly sim: Simulator | null;
  /** The last readings of each sensor, for the charts. */
  history: Record<Sensor, number[]>[];
  findings: Finding[] = [];
  private checker: Checker;

  constructor(factory: Factory, options: { simulate: boolean; seed?: number }) {
    this.factory = factory;
    this.sim = options.simulate ? new Simulator(factory, options.seed ?? 7) : null;
    this.checker = new Checker(factory);
    this.history = factory.machines.map(() => ({ heat: [], vibration: [], power: [], speed: [] }));
    // The simulator can skip the wait: the checker learns from a quiet stretch first.
    if (this.sim) for (let i = 0; i < LEARN + 10; i++) this.step();
  }

  get now(): Now {
    return { factory: this.factory, findings: this.findings, ready: this.checker.ready, readings: (m) => this.checker.readings(m) };
  }

  read(machine: number, sensor: Sensor, value: number) {
    this.checker.add(machine, sensor, value);
    const list = this.history[machine]?.[sensor];
    if (!list) return;
    list.push(value);
    if (list.length > KEEP) list.shift();
  }

  /** One round. With real sensors, this only looks at what has arrived. */
  step() {
    this.sim?.step().forEach((readings: Readings, machine) => {
      for (const sensor of SENSORS) this.read(machine, sensor, readings[sensor]);
    });
    this.findings = this.checker.check();
  }

  break(fault: Fault) {
    this.sim?.break(fault);
  }
}
