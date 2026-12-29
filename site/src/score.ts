import { CAUSE_NAME } from "../../src/answer.ts";
import type { Cause } from "../../src/check.ts";
import type { Score } from "../../src/score.ts";
import { $, make } from "./control.ts";
import recorded from "./score.json";

const NAMES: Record<string, string> = { bottling: "Bottling line", biscuits: "Biscuit line" };
const said = (cause: string) => (cause === "none" ? "nothing wrong" : cause === "false alarm" ? "false alarm, too early" : (CAUSE_NAME[cause as Cause] ?? cause).toLowerCase());

/** The recorded score. `npm run score` writes it, and the tests check that it is still true. */
export function scoreTable() {
  const all = recorded as unknown as Record<string, Score>;
  const show = (id: string) => {
    if (!all[id]) return;
    const score = all[id] as Score;
    [...$("score-lines").children].forEach((b) => b.setAttribute("aria-pressed", String((b as HTMLElement).dataset.id === id)));
    $("score-right").textContent = `${((score.right / score.trials) * 100).toFixed(1)}%`;
    $("score-of").textContent = `${score.right.toLocaleString("en")} of ${score.trials.toLocaleString("en")} answers were right.`;
    const blamed = Object.values(score.blamed).reduce((a, b) => a + b, 0);
    $("score-blamed").textContent = `In ${blamed} of these runs, a healthy machine was also blamed at some point.`;
    $("score-rows").replaceChildren(
      ...Object.entries(score.table).map(([kind, row]) => {
        const total = Object.values(row).reduce((a, b) => a + b, 0);
        const right = row[kind as keyof typeof row] ?? 0;
        const wrong = Object.entries(row).filter(([cause]) => cause !== kind);
        const tr = make("tr");
        const meter = make("div", "", { class: "meter" });
        meter.append(make("i", "", { style: `--part:${right / total}` }), make("span", `${right} of ${total}`));
        const cell = make("td");
        cell.append(meter);
        tr.append(
          make("th", kind === "none" ? "Nothing, an ordinary day" : CAUSE_NAME[kind as Cause], { scope: "row" }),
          cell,
          make("td", wrong.length ? wrong.map(([cause, n]) => `${n} × ${said(cause)}`).join(", ") : "Never wrong"),
        );
        return tr;
      }),
    );
  };
  for (const id of Object.keys(all)) {
    const choice = make("button", NAMES[id] ?? id, { type: "button", "data-id": id });
    choice.addEventListener("click", () => show(id));
    $("score-lines").append(choice);
  }
  show("bottling");
  return show;
}
