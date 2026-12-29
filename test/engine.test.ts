import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { answer, whatsWrong } from "../src/answer.ts";
import { Checker, LEARN } from "../src/check.ts";
import { type Factory, readFactory, SENSORS } from "../src/factory.ts";
import { Line } from "../src/line.ts";
import { score } from "../src/score.ts";
import { type Fault, random, randomFault } from "../src/sim.ts";

const load = (name: string) => {
  const read = readFactory(JSON.parse(readFileSync(new URL(`../factories/${name}.json`, import.meta.url), "utf8")));
  assert.ok("factory" in read);
  return read.factory;
};
const factory = load("bottling-line");

function broken(fault: Fault, steps = 90) {
  const line = new Line(factory, { simulate: true, seed: 3 });
  assert.deepEqual(line.findings, []);
  line.break(fault);
  for (let i = 0; i < steps; i++) line.step();
  return line;
}

test("a factory file with mistakes gets every mistake explained", () => {
  for (const bad of [null, [], "x", 3, {}]) assert.ok("problems" in readFactory(bad));
  const copy = structuredClone(factory) as unknown as { speed: unknown; machines: Record<string, unknown>[] };
  copy.speed = "fast";
  copy.machines[1]!.id = "filler";
  copy.machines[2]!.kind = "<img>";
  copy.machines[3]!.normal = { heat: Number.NaN };
  copy.machines[4]!.topics = { heat: "plant/#" };
  const read = readFactory(copy);
  assert.ok("problems" in read);
  const all = read.problems.join("\n");
  for (const part of ["speed must", "used twice", "machines[2].kind", "normal.heat", "normal.power", "without # or +"]) assert.ok(all.includes(part), part);
});

test("each of the five problems gets the right cause, on the right machine", () => {
  const cases: [Fault, string][] = [
    [{ kind: "overheating", machine: 1 }, "The capper motor is overheating."],
    [{ kind: "bearing", machine: 4 }, "The packer has a worn bearing."],
    [{ kind: "jam", machine: 2 }, "The labeller is jammed."],
    [{ kind: "stuck", machine: 0, sensor: "vibration" }, "The filler looks fine. Its vibration sensor is stuck."],
    [{ kind: "drift", machine: 1, sensor: "heat", direction: 1 }, "The capper looks fine. Its heat sensor is drifting."],
  ];
  for (const [fault, headline] of cases) assert.equal(whatsWrong(broken(fault).now).headline, headline);
});

test("a problem that was found is not forgotten while it lasts, and is dropped when it ends", () => {
  let changed = 0;
  const kinds = ["overheating", "bearing", "jam", "stuck", "drift"] as const;
  for (const kind of kinds) {
    for (let seed = 1; seed <= 30; seed++) {
      const fault = { ...randomFault(factory, kind, random(seed)), strength: 1 };
      const line = new Line(factory, { simulate: true, seed });
      line.break(fault);
      let found = false;
      for (let i = 0; i < 400; i++) {
        line.step();
        found ||= line.findings.length > 0;
        if (found) assert.ok(line.findings.length, `${kind}, seed ${seed}, reading ${i}`);
      }
      const top = line.findings[0];
      if (top?.cause !== kind || top.machine !== fault.machine) changed++;
      if (kind !== "bearing" || seed > 3) continue;
      line.sim?.repair();
      for (let i = 0; i < 150; i++) line.step();
      assert.deepEqual(line.findings, []);
    }
  }
  assert.ok(changed <= 8, `${changed} of 150 ended on the wrong answer`);
});

test("a jam does not get its neighbours blamed", () => {
  const line = broken({ kind: "jam", machine: 2 });
  assert.deepEqual(
    line.findings.map((f) => f.machine),
    [2],
  );
  assert.match(answer("What about the packer?", line.now)!.headline, /held up by a jam/);
  assert.equal(line.sim!.rate[0], 0, "the filler backs up");
  // A visitor asked about the filler and was told it had a worn bearing. The machines stop one by one, so watch the whole way.
  for (let machine = 0; machine < factory.machines.length; machine++) {
    for (let seed = 1; seed <= 10; seed++) {
      const sim = new Line(factory, { simulate: true, seed });
      const blamed = new Set<number>();
      sim.break({ kind: "jam", machine });
      for (let i = 0; i < 150; i++) {
        sim.step();
        for (const f of sim.findings) blamed.add(f.machine);
      }
      assert.deepEqual([...blamed], [machine], `machine ${machine}, seed ${seed}`);
    }
  }
});

test("questions are answered from the readings, or handed on", () => {
  const { now } = broken({ kind: "bearing", machine: 4 });
  assert.match(answer("Why do you think so?", now)!.headline, /vibration went from/i);
  assert.match(answer("What should I do?", now)!.headline, /Plan a stop/);
  assert.equal(answer("Write me a poem", now), null);
  assert.equal(whatsWrong(new Line(factory, { simulate: true }).now).verdict, "fine");
  assert.equal(whatsWrong(new Line(factory, { simulate: false }).now).verdict, "learning");
});

test("a sensor that goes quiet is noticed, a slow one and a missing one are not blamed", () => {
  const two: Factory = { ...factory, machines: factory.machines.slice(0, 2) };
  const checker = new Checker(two);
  const send = (t: number, quiet: boolean) => {
    checker.add(0, "heat", 46 + Math.sin(t));
    if (t % 10 === 0) checker.add(0, "power", 5.5 + Math.sin(t) / 9);
    if (!quiet) checker.add(1, "heat", 52 + Math.cos(t));
    return checker.check();
  };
  let t = 0;
  for (; t < LEARN * 10 + 50; t++) assert.deepEqual(send(t, false), [], `round ${t}`);
  let found = send(t, true);
  for (let i = 0; i < 30; i++) found = send(++t, true);
  assert.deepEqual(
    found.map((f) => [f.machine, f.cause, f.sensor]),
    [[1, "silent", "heat"]],
  );
});

test("the checker stays right on both example lines", () => {
  for (const line of [factory, load("biscuit-line")]) {
    const result = score(line, 60, 50_000);
    assert.ok(result.right / result.trials > 0.93, `${line.name}: ${JSON.stringify(result.table)}`);
    assert.ok((result.table.none?.none ?? 0) >= 54, "false alarms");
  }
});

test("odd input can't break the checker", () => {
  const checker = new Checker(factory);
  checker.add(99, "heat", 1);
  for (const value of [Number.NaN, Number.POSITIVE_INFINITY]) checker.add(0, "heat", value);
  assert.deepEqual(checker.readings(0), []);
  for (let i = 0; i < 200; i++) {
    for (const sensor of SENSORS) checker.add(0, sensor, 0);
    assert.deepEqual(checker.check(), []);
  }
});
