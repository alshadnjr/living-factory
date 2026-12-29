import { BACKING, type Cause, type Finding, isSensorFault, type Reading } from "./check.ts";
import { type Factory, SENSOR_NAME, UNIT } from "./factory.ts";

/** Plain answers, filled in with the readings. No AI model is involved. */
export type Answer = {
  /** One sentence that says what is wrong. */
  headline: string;
  /** Why we think so. */
  why: string;
  /** What a person should do next. */
  next: string;
  verdict: "fine" | "learning" | "machine" | "sensor" | "unsure";
  machine: number | null;
  evidence: Reading[];
};

export const CAUSE_NAME: Record<Cause, string> = {
  overheating: "Overheating motor",
  bearing: "Worn bearing",
  jam: "Jam",
  stuck: "Stuck sensor",
  drift: "Drifting sensor",
  silent: "Silent sensor",
  unsure: "Not sure yet",
};

export const show = (value: number) => (Math.abs(value) >= 100 ? value.toFixed(0) : value.toFixed(1));
export const withUnit = (reading: Reading, value: number) => (reading.sensor === "heat" ? `${show(value)} ${UNIT.heat}` : `${show(value)} ${UNIT[reading.sensor]}`);

const changed = (r: Reading) => {
  return `${SENSOR_NAME[r.sensor]} went from ${withUnit(r, r.normal)} to ${withUnit(r, r.now)}`;
};
const list = (parts: string[]) => (parts.length < 2 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`);
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export function explain(factory: Factory, finding: Finding): Answer {
  const name = factory.machines[finding.machine]?.name ?? "The machine";
  const the = `The ${name.charAt(0).toLowerCase()}${name.slice(1)}`;
  const sensor = finding.sensor ? SENSOR_NAME[finding.sensor] : "";
  const moved = finding.readings.filter((r) => r.move !== "steady" || (finding.cause !== "drift" && r.hint > BACKING));
  const quiet = finding.readings.filter((r) => !moved.includes(r)).map((r) => SENSOR_NAME[r.sensor]);
  const own = finding.readings.find((r) => r.sensor === finding.sensor);
  const together = `${capital(list(moved.map(changed)))}.`;
  const others = quiet.length ? ` Its ${list(quiet)} ${quiet.length > 1 ? "have" : "has"} not moved.` : "";

  const words: Record<Cause, [headline: string, why: string, next: string]> = {
    overheating: [
      `${the} motor is overheating.`,
      `${together} A broken heat sensor would not change how the motor runs, so this is the machine.`,
      "Slow the line down, then check the motor's fan and air vents.",
    ],
    bearing: [
      `${the} has a worn bearing.`,
      `${together} Shaking and working harder at the same time points to the machine, not a sensor.`,
      "Plan a stop soon and check the bearings before one fails.",
    ],
    jam: [`${the} is jammed.`, `${together} The motor is pulling hard and nothing is moving.`, "Stop this machine, lock it off, then clear what is stuck."],
    stuck: [
      `${the} looks fine. Its ${sensor} sensor is stuck.`,
      `The sensor has sent exactly ${own ? withUnit(own, own.now) : "the same number"} again and again. Real readings always move a little.`,
      `Check the ${sensor} sensor's cable, then replace the sensor. Nothing guards this machine's ${sensor} until then.`,
    ],
    drift: [
      `${the} looks fine. Its ${sensor} sensor is drifting.`,
      `${own ? `${capital(changed(own))}.` : ""}${others} If the machine were at fault, they would have moved too.`,
      `Compare the ${sensor} sensor with a hand-held meter, then recalibrate or replace it.`,
    ],
    silent: [`${the} has lost its ${sensor} sensor.`, "No new reading has arrived for a while.", "Check the sensor's power and network connection."],
    unsure: [
      `Something changed on ${the.charAt(0).toLowerCase()}${the.slice(1)}, but the cause is not clear.`,
      `${together} These changes don't fit a problem this checker knows.`,
      "Have someone look at the machine.",
    ],
  };
  const [headline, why, next] = words[finding.cause];
  return {
    headline,
    why,
    next,
    verdict: finding.cause === "unsure" ? "unsure" : isSensorFault(finding.cause) ? "sensor" : "machine",
    machine: finding.machine,
    evidence: finding.readings,
  };
}

export type Now = { factory: Factory; findings: Finding[]; ready: boolean; readings: (machine: number) => Reading[] };

export function whatsWrong({ factory, findings, ready }: Now): Answer {
  if (findings[0]) return explain(factory, findings[0]);
  const calm = { machine: null, evidence: [] };
  if (!ready) return { ...calm, verdict: "learning", headline: "Still learning what normal looks like.", why: "The checker needs 60 readings from each sensor first.", next: "Ask again in a moment." };
  return { ...calm, verdict: "fine", headline: "Nothing is wrong.", why: "Every reading is close to what it is on an ordinary day.", next: "Nothing to do." };
}

/** Answers the common questions. Returns null when the question needs a real AI model. */
export function answer(question: string, now: Now): Answer | null {
  const asked = question.toLowerCase();
  const top = whatsWrong(now);
  const machine = now.factory.machines.findIndex((m) => asked.includes(m.name.toLowerCase()) || new RegExp(`\\b${m.id}\\b`).test(asked));
  if (machine >= 0) {
    const finding = now.findings.find((f) => f.machine === machine);
    if (finding) return explain(now.factory, finding);
    if (!now.ready) return top;
    const name = now.factory.machines[machine]?.name.toLowerCase();
    const evidence = now.readings(machine);
    const waiting = evidence.some((r) => r.sensor === "speed" && r.now < r.normal * 0.9);
    const base = { machine, evidence, verdict: "fine" as const };
    const jam = now.findings.find((f) => f.cause === "jam");
    if (jam)
      return {
        ...base,
        headline: `The ${name} is held up by a jam.`,
        why: `${explain(now.factory, jam).headline} The ${name} can only be judged again once the line runs.`,
        next: explain(now.factory, jam).next,
      };
    if (waiting)
      return {
        ...base,
        headline: `The ${name} looks fine. It is waiting.`,
        why: now.findings[0] ? `It is slower because of another machine. ${top.headline}` : "The whole line is running slower.",
        next: top.next,
      };
    return { ...base, headline: `The ${name} is running well.`, why: "All of its readings are close to normal.", next: "Nothing to do." };
  }
  if (/\b(why|how do you know|sure|prove|evidence|because)\b/.test(asked)) return { ...top, headline: top.why, why: top.headline };
  if (/\b(do|fix|next|repair|help|keep|continue|stop)\b/.test(asked)) return { ...top, headline: top.next, why: top.headline };
  if (/\b(wrong|problem|happen\w*|broken|broke|status|ok|okay|fine|sensor|machine|stopp?ed|slow)\b/.test(asked)) return top;
  return null;
}
