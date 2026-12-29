import { type Answer, answer, CAUSE_NAME, show, whatsWrong, withUnit } from "../../src/answer.ts";
import { isSensorFault } from "../../src/check.ts";
import { type Factory, SENSOR_NAME, SENSORS, type Sensor, UNIT } from "../../src/factory.ts";
import { Line } from "../../src/line.ts";
import type { Round } from "../../src/serve.ts";
import { FAULTS, type Fault, type FaultKind, random, randomFault } from "../../src/sim.ts";
import type { World } from "./world/world.ts";

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
export const make = <K extends keyof HTMLElementTagNameMap>(tag: K, text = "", attributes: Record<string, string> = {}) => {
  const element = document.createElement(tag);
  element.textContent = text;
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  return element;
};
const button = (text: string, press: () => void, className = "") => {
  const element = make("button", text, { type: "button", class: className });
  element.addEventListener("click", press);
  return element;
};
let toastTimer = 0;
export function toast(text: string) {
  $("toast").textContent = text;
  $("toast").classList.add("on");
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => $("toast").classList.remove("on"), 2600);
}

const TICK = 250;
const FOLLOW = ["Why?", "What should I do?"];

/** The control panel: it feeds the checker, shows what it found, and answers questions. */
export class Control {
  factory!: Factory;
  line!: Line;
  selected = 0;
  real: boolean;
  /** The story borrows the 3D world for a while. */
  lent = false;
  /** Called when the camera should go to a machine, or back to the whole line. */
  onFocus: (machine: number | null) => void = () => {};
  private world: World | null;
  private broke: Fault | null = null;
  /** True when the visitor picked the fault. A random one stays a secret until they ask. */
  private chosen = false;
  private brokeAt = 0;
  private ticks = 0;
  private foundAfter = 0;
  private asked = false;
  private rng = random(Math.random() * 1e9);
  private rows: Record<Sensor, { row: HTMLElement; path: SVGPathElement; now: HTMLElement; normal: HTMLElement }>;
  private question = 0;

  constructor(world: World | null, real: boolean) {
    this.world = world;
    this.real = real;
    this.rows = this.buildRows();
    $("ask-main").addEventListener("click", () => this.ask("What's wrong?"));
    $("follow").append(...FOLLOW.map((q) => button(q, () => this.ask(q))));
    $("ask").addEventListener("submit", (event) => {
      event.preventDefault();
      const input = $<HTMLInputElement>("question");
      const text = input.value.trim();
      if (text) this.ask(text);
      else input.focus();
    });
    if (real) $("breakers").hidden = true;
    else {
      const press = (kind: FaultKind) => button(CAUSE_NAME[kind], () => this.break(kind), "flat");
      $("switches").append(
        ...FAULTS.map(press),
        button("Fix it", () => this.fix(), "flat"),
      );
    }
    setInterval(() => !document.hidden && this.tick(), TICK);
  }

  open(factory: Factory) {
    this.factory = factory;
    this.selected = 0;
    this.line = new Line(factory, { simulate: !this.real });
    this.broke = null;
    this.asked = false;
    // A question about the old line must not be answered on this one.
    this.question++;
    $<HTMLInputElement>("question").value = "";
    $("story-name").textContent = (factory.machines[1] ?? factory.machines[0])?.name.toLowerCase() ?? "machine";
    this.world?.load(factory);
    $("line-name").textContent = factory.name;
    $("source").textContent = this.real ? "Your sensors" : "Simulated, 4 times faster";
    $("tabs").replaceChildren(...factory.machines.map((m, i) => button(m.name, () => this.select(i))));
    $("names").replaceChildren(...factory.machines.map((m) => make("span", m.name)));
    $<HTMLInputElement>("question").placeholder = `How is the ${factory.machines.at(-1)?.name.toLowerCase()}?`;
    this.onFocus(null);
    this.rest();
    this.refresh();
  }

  /** Real readings, one round for each second. */
  feed(rounds: Round[]) {
    for (const round of rounds) {
      for (const [machine, sensor, value] of round) this.line.read(machine, sensor, value);
      this.line.step();
    }
    if (!this.asked) this.rest();
    this.refresh();
  }

  break(kind?: FaultKind) {
    if (this.real) return;
    const picked = kind ?? (FAULTS[Math.floor(this.rng.next() * FAULTS.length)] as FaultKind);
    const before = this.broke?.machine;
    let fault = randomFault(this.factory, picked, this.rng);
    while (fault.machine === before) fault = randomFault(this.factory, picked, this.rng);
    this.line = new Line(this.factory, { simulate: true, seed: Math.floor(this.rng.next() * 1e6) });
    this.broke = { ...fault, strength: 1 };
    this.chosen = Boolean(kind);
    this.line.break(this.broke);
    this.brokeAt = this.ticks;
    this.foundAfter = 0;
    this.asked = false;
    this.onFocus(null);
    this.say({
      headline: kind ? "The fault is building up." : "Something is broken.",
      why: `${kind ? `You chose: ${CAUSE_NAME[kind].toLowerCase()}. ` : ""}The readings are only just starting to change. The checker is watching.`,
      next: "",
      verdict: "learning",
      machine: null,
      evidence: [],
    });
    this.refresh();
  }

  fix() {
    if (!this.broke) return toast("Nothing is broken.");
    this.line = new Line(this.factory, { simulate: true, seed: Math.floor(this.rng.next() * 1e6) });
    this.broke = null;
    this.asked = false;
    this.onFocus(null);
    this.rest();
    this.refresh();
  }

  /** What the panel says when nobody has asked anything yet. */
  private rest() {
    const top = whatsWrong(this.line.now);
    if (top.verdict !== "fine")
      return this.say(top.machine === null ? top : { ...top, headline: `${this.factory.machines[top.machine]?.name}: something changed.`, why: "Ask what's wrong to see why.", next: "" });
    const why = this.real ? "Every reading is close to what it is on an ordinary day." : "Break one, then ask what's wrong.";
    this.say({ ...top, headline: "All machines are running well.", why, next: "" });
  }

  async ask(question: string) {
    const turn = ++this.question;
    const found = answer(question, this.line.now);
    if (this.broke && !this.line.findings.length && found?.machine === null && found.verdict === "fine")
      return this.say({
        ...found,
        headline: "It doesn't show yet.",
        why: "The fault is still building up, and every reading is close to normal. Ask again in a few seconds.",
        next: "",
        verdict: "learning",
      });
    if (found) return this.reply(found);
    const key = $<HTMLInputElement>("key").value.trim();
    if (!key) {
      const details = document.querySelector<HTMLDetailsElement>(".key");
      if (details) details.open = true;
      return this.say({
        headline: "That question needs an AI model.",
        why: "Add your own Claude key below, or ask what's wrong, why, or how one machine is doing.",
        next: "",
        verdict: "unsure",
        machine: null,
        evidence: [],
      });
    }
    const { now } = this.line;
    const calm: Answer = { headline: "Asking Claude…", why: "", next: "", verdict: "learning", machine: null, evidence: [] };
    this.say(calm);
    $("answer").classList.add("busy");
    try {
      const [{ default: Anthropic }, { ask }] = await Promise.all([import("@anthropic-ai/sdk"), import("../../src/ask.ts")]);
      const reply = await ask(new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true }), question, now);
      if (turn !== this.question) return;
      const proof = reply.cited.map(({ machine, sensor }) => `${this.factory.machines[machine]?.name} ${SENSOR_NAME[sensor]}`).join(", ");
      this.asked = true;
      this.say({
        ...calm,
        headline: reply.text,
        why: reply.unproven.length ? `Check this yourself: ${reply.unproven.join(", ")} is not in the readings.` : "Every number in this answer is in the readings.",
        next: proof && `Based on: ${proof}.`,
        verdict: reply.unproven.length ? "unsure" : "fine",
      });
      if (reply.cited[0]) this.select(reply.cited[0].machine, false);
    } catch (error) {
      if (turn !== this.question) return;
      const status = (error as { status?: number }).status;
      const why =
        status === 401 ? "Claude did not accept this key." : status === 429 ? "Too many questions at once, or no credit left. Try again soon." : ((error as Error).message ?? "").slice(0, 200);
      this.say({ ...calm, headline: "Claude could not answer.", why, verdict: "unsure" });
    } finally {
      if (turn === this.question) $("answer").classList.remove("busy");
    }
  }

  private reply(found: Answer) {
    this.asked = true;
    this.say(found);
    if (found.machine === null) return;
    this.select(found.machine, false);
    this.onFocus(found.machine);
  }

  private say(words: Answer) {
    const box = $("answer");
    box.classList.remove("busy");
    if ($("headline").textContent === words.headline && $("why").textContent === words.why) return;
    box.dataset.verdict = words.verdict;
    $("headline").textContent = words.headline;
    $("why").textContent = words.why;
    $("next").textContent = words.next;
    $("next").hidden = !words.next || words.next === "Nothing to do." || words.next === words.headline;
    // After an answer about the fault, say what really broke, right or wrong.
    const truth = this.broke && this.line.findings[0] && this.asked && words.machine !== null ? this.truth() : "";
    $("truth").textContent = truth;
    $("truth").hidden = !truth;
    box.classList.remove("new");
    void box.offsetWidth;
    box.classList.add("new");
  }

  private truth() {
    const { broke } = this;
    const top = this.line.findings[0];
    if (!broke || !top) return "";
    const right = top.machine === broke.machine && top.cause === broke.kind;
    const where = this.factory.machines[broke.machine]?.name.toLowerCase();
    const what = isSensorFault(broke.kind) && broke.sensor ? `${CAUSE_NAME[broke.kind].toLowerCase().replace("sensor", `${SENSOR_NAME[broke.sensor]} sensor`)}` : CAUSE_NAME[broke.kind].toLowerCase();
    return `What we really broke: ${what}, ${where}. ${right ? `The checker got it right after ${this.foundAfter} readings.` : "The checker got it wrong this time."}`;
  }

  select(machine: number, look = true) {
    this.selected = machine;
    if (look) this.onFocus(machine);
    this.refresh();
  }

  private tick() {
    this.ticks++;
    if (this.real) return;
    this.line.step();
    if (this.broke && !this.foundAfter && this.line.findings.length) {
      this.foundAfter = this.ticks - this.brokeAt;
      this.selected = this.line.findings[0]?.machine ?? 0;
      if (!this.asked) this.rest();
    }
    this.refresh();
  }

  private refresh() {
    const { findings } = this.line;
    const top = findings[0];
    const kind = (i: number) => {
      const finding = findings.find((f) => f.machine === i);
      return finding ? (isSensorFault(finding.cause) ? "sensor" : "machine") : null;
    };
    for (const list of [$("tabs").children, $("names").children]) {
      [...(list as HTMLCollectionOf<HTMLElement>)].forEach((element, i) => {
        const found = kind(i);
        if (found) element.dataset.found = found;
        else delete element.dataset.found;
      });
    }
    [...$("tabs").children].forEach((tab, i) => {
      tab.setAttribute("aria-pressed", String(i === this.selected));
      if (kind(i)) tab.setAttribute("aria-label", `${this.factory.machines[i]?.name}, needs attention`);
      else tab.removeAttribute("aria-label");
    });
    [...$("switches").children].forEach((element, i) => {
      if (i < FAULTS.length) element.setAttribute("aria-pressed", String((this.chosen || this.asked) && FAULTS[i] === this.broke?.kind));
    });
    $("ask-main").classList.toggle("call", Boolean(top) && !this.asked);

    const readings = this.line.now.readings(this.selected);
    const full = this.line.history[this.selected];
    for (const sensor of SENSORS) {
      const { row, path, now, normal } = this.rows[sensor];
      const reading = readings.find((r) => r.sensor === sensor);
      const list = full?.[sensor] ?? [];
      // A jam stops the whole line in the end, so its own zeros no longer stand out from the rest. They still count here.
      const far = kind(this.selected) === "machine" && reading && Math.abs(reading.now - reading.normal) > reading.normal * 0.15;
      row.toggleAttribute("data-moved", Boolean(far || (reading && !["steady", "learning"].includes(reading.move))));
      now.textContent = reading ? withUnit(reading, reading.now) : "no reading";
      normal.textContent = !reading
        ? ""
        : reading.move === "learning"
          ? "learning normal"
          : reading.move === "flat"
            ? "never changes"
            : reading.move === "silent"
              ? "gone quiet"
              : `normal ${show(reading.normal)}`;
      if (reading) path.setAttribute("d", spark(list, reading.normal));
    }

    if (this.world && !this.lent) {
      const rates = this.line.sim ? [...this.line.sim.rate] : this.factory.machines.map((_, i) => (this.line.history[i]?.speed.at(-1) ?? this.factory.speed) / this.factory.speed);
      this.world.state = {
        rates,
        fault: this.broke ?? (top && this.real && !isSensorFault(top.cause) && top.cause !== "unsure" ? { kind: top.cause as FaultKind, machine: top.machine } : null),
        found: top ? { machine: top.machine, sensor: isSensorFault(top.cause) } : null,
      };
    }
  }

  private buildRows() {
    const rows = {} as typeof this.rows;
    for (const sensor of SENSORS) {
      const row = make("div", "", { class: "reading" });
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("viewBox", "0 0 100 30");
      svg.setAttribute("preserveAspectRatio", "none");
      svg.setAttribute("aria-hidden", "true");
      const base = document.createElementNS("http://www.w3.org/2000/svg", "line");
      for (const [name, value] of Object.entries({ x1: 0, x2: 100, y1: 15, y2: 15 })) base.setAttribute(name, String(value));
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      svg.append(base, path);
      const value = make("span", "", { class: "value" });
      const now = make("b");
      const normal = make("small");
      value.append(now, normal);
      const name = SENSOR_NAME[sensor];
      row.append(make("span", name.charAt(0).toUpperCase() + name.slice(1), { class: "what", title: UNIT[sensor] }), svg, value);
      $("readings").append(row);
      rows[sensor] = { row, path, now, normal };
    }
    return rows;
  }
}

/** A small line chart. The middle is normal, and the edges are half as much and half more. */
function spark(list: number[], normal: number) {
  const base = normal || 1;
  return list.map((value, i) => `${i ? "L" : "M"}${((i / 89) * 100).toFixed(1)} ${Math.min(29, Math.max(1, 15 - ((value - base) / Math.abs(base)) * 28)).toFixed(1)}`).join("");
}
