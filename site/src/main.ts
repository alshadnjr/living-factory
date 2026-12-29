import { Vector3 } from "three";
import biscuits from "../../factories/biscuit-line.json";
import bottling from "../../factories/bottling-line.json";
import { CAUSE_NAME } from "../../src/answer.ts";
import { type Factory, readFactory } from "../../src/factory.ts";
import { FAULTS } from "../../src/sim.ts";
import { $, Control, make, toast } from "./control.ts";
import { type Command, menu } from "./menu.ts";
import { calm, goTo, motion } from "./motion.ts";
import { scoreTable } from "./score.ts";
import { World } from "./world/world.ts";

const root = document.documentElement;
/** Set when the page is served by `living-factory run` instead of the public website. */
const local = root.dataset.local;
const phone = matchMedia("(max-width: 820px)");
const isNight = () => root.dataset.shift === "night";

function start3d() {
  try {
    const world = new World($<HTMLCanvasElement>("world"), { phone: phone.matches, dark: isNight() });
    world.still = calm;
    return world;
  } catch {
    // No WebGL. The panel, the checker and the answers all work without the picture.
    $("hero-note").append(" Your browser can't show the 3D picture, but everything else works.");
    return null;
  }
}

const world = start3d();
const control = new Control(world, local === "sensors");
let focus: number | null = null;
let progress = 0;
let here = "hero";
control.onFocus = (machine) => {
  focus = machine;
  aim();
};
control.open(bottling as Factory);
const showScore = scoreTable();

/** Points the camera for the part of the page that is on screen. */
function aim() {
  if (!world) return;
  const small = phone.matches;
  if (here === "hero") world.shot = small ? { focus: null, w: 1, h: 0.5, turn: 0, tilt: 0, x: 0, y: 0.23 } : { focus: null, w: 0.66, h: 0.95, turn: 0, tilt: 0, x: 0.19, y: 0.03 };
  else if (here === "floor") {
    const side = small ? 0 : $("panel").offsetWidth / innerWidth;
    world.shot = small ? { focus, w: 1, h: 0.44, turn: 0, tilt: 0, x: 0, y: -0.27 } : { focus, w: 1 - side, h: 0.86, turn: focus === null ? -0.12 : -0.2, tilt: 0, x: -side / 2, y: -0.05 };
  } else if (here === "how") {
    const turn = -0.35 + progress * 0.7;
    world.shot = small ? { focus: 1, w: 1, h: 0.42, turn, tilt: -0.05, x: 0, y: -0.27 } : { focus: 1, w: 0.62, h: 0.8, turn, tilt: -0.12 + progress * 0.08, x: -0.2, y: -0.02 };
  } else world.shot = { focus: null, w: small ? 1 : 0.95, h: small ? 0.6 : 0.62, turn: -0.5, tilt: 0.22, x: small ? 0 : 0.08, y: small ? 0.1 : 0.07 };
}

/** In the story the capper plays a part, and the live line waits. */
function play() {
  control.lent = here === "how";
  if (!world || !control.lent) return;
  const rates = control.factory.machines.map(() => 1);
  const [sensor, machine] = [progress > 0.36 && progress < 0.62, progress > 0.7];
  world.state = { rates, fault: machine ? { kind: "overheating", machine: 1 } : null, found: sensor || machine ? { machine: 1, sensor } : null };
}

const scene = $("scene");
const stage = $("stage");
const sections = [...document.querySelectorAll<HTMLElement>("[data-world]")];
let waiting = false;
function look() {
  waiting = false;
  const middle = innerHeight * 0.55;
  let seen = false;
  for (const section of sections) {
    const box = section.getBoundingClientRect();
    if (box.bottom > 0 && box.top < innerHeight) seen = true;
    if (box.top <= middle && box.bottom > middle) here = section.dataset.world as string;
  }
  // On a phone the picture rides in the top of the control section, so the panel can slide under it.
  const top = stage.getBoundingClientRect();
  const inside = phone.matches && top.top <= 0 && top.bottom > 0 && $("floor").getBoundingClientRect().bottom > 0;
  if (inside !== (scene.parentElement === stage)) {
    if (inside) stage.append(scene);
    else document.body.prepend(scene);
    stage.classList.toggle("holds", inside);
  }
  $("names").classList.toggle("on", Boolean(world) && here === "floor");
  for (const link of document.querySelectorAll<HTMLAnchorElement>(".bar nav a[href^='#']")) {
    const box = document.querySelector(link.hash)?.getBoundingClientRect();
    link.classList.toggle("here", Boolean(box && box.top <= middle && box.bottom > middle));
  }
  if (seen) world?.go();
  else world?.stop();
  aim();
}
addEventListener(
  "scroll",
  () => {
    if (waiting) return;
    waiting = true;
    requestAnimationFrame(look);
  },
  { passive: true },
);

let width = 0;
/** How wide the part of the picture beside the panel is. */
let room = 0;
function resize() {
  const { clientWidth, clientHeight } = scene;
  const covered = phone.matches ? 0 : $("panel").offsetWidth;
  $("names").style.right = `${covered}px`;
  room = clientWidth - covered;
  // Phones change the height while scrolling. Only a new width is worth drawing everything again.
  if (clientWidth !== width || !phone.matches) world?.resize(clientWidth, clientHeight);
  width = clientWidth;
  look();
}
addEventListener("resize", resize);
resize();

if (world) {
  const at = new Vector3();
  const names = $("names");
  world.onFrame = () => {
    play();
    if (here !== "floor") return;
    const shown = [...(names.children as HTMLCollectionOf<HTMLElement>)].flatMap((name, i) => {
      world.above(i, at);
      // A small screen only has room for the name that matters.
      name.hidden = at.x < 0 || at.x > room || (phone.matches && i !== focus && !name.dataset.found);
      if (name.hidden) return [];
      const { offsetWidth: w, offsetHeight: h } = name;
      // Near the edge a name stays whole, instead of being cut off by the panel.
      return [{ name, w, h, x: Math.max(0, Math.min(at.x - w / 2, room - w)), y: at.y - h }];
    });
    // From the lowest name up: one that would cover another moves above it.
    shown.sort((a, b) => b.y - a.y);
    shown.forEach((one, i) => {
      for (const other of shown.slice(0, i)) if (one.x < other.x + other.w + 4 && other.x < one.x + one.w + 4 && one.y + one.h + 4 > other.y) one.y = Math.min(one.y, other.y - one.h - 4);
      one.name.style.transform = `translate(${one.x.toFixed(1)}px, ${one.y.toFixed(1)}px)`;
    });
  };
  addEventListener(
    "pointermove",
    (event) => {
      if (event.pointerType !== "mouse") return;
      world.pointer.x = (event.clientX / innerWidth) * 2 - 1;
      world.pointer.y = (event.clientY / innerHeight) * 2 - 1;
    },
    { passive: true },
  );
  // The machines can be pressed too. The names below the picture do the same for the keyboard.
  $("floor").addEventListener("click", (event) => {
    const box = scene.getBoundingClientRect();
    if ((event.target as HTMLElement).closest("button, .panel, .breakers h2")) return;
    const hit = world.pick(((event.clientX - box.left) / box.width) * 2 - 1, 1 - ((event.clientY - box.top) / box.height) * 2);
    if (hit >= 0) control.select(hit);
    else control.onFocus(null);
  });
}

// Day and night shift.
function shift(name: string) {
  root.dataset.shift = name;
  $("shift-name").textContent = name === "night" ? "Day shift" : "Night shift";
  $("shift").setAttribute("aria-label", `Switch to the ${name === "night" ? "day" : "night"} shift`);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", name === "night" ? "#1a2923" : "#b9c7bd");
  world?.setDark(name === "night");
}
const turnShift = () => {
  const name = isNight() ? "day" : "night";
  shift(name);
  try {
    localStorage.setItem("shift", name);
  } catch {
    // Storage is switched off. The choice lasts until the page is closed.
  }
};
shift(root.dataset.shift ?? "day");
$("shift").addEventListener("click", turnShift);

// Every way to break something.
const breakIt = (kind?: (typeof FAULTS)[number]) => {
  goTo("floor");
  control.break(kind);
};
$("hero-break").addEventListener("click", () => breakIt());
$("end-break").addEventListener("click", () => breakIt());

// Other factories.
function openFactory(factory: Factory) {
  control.open(factory);
  showScore(factory.id);
  $("file-problems").replaceChildren();
  $("hero-note").textContent = `${factory.name}, with simulated readings. Time runs four times faster here.`;
  $("other-line").textContent = factory.id === "bottling" ? "Show the biscuit line" : "Show the bottling line";
  goTo("floor");
}
const otherLine = () => openFactory((control.factory.id === "bottling" ? biscuits : bottling) as Factory);
$("other-line").addEventListener("click", otherLine);
const file = $<HTMLInputElement>("file");
$("open-file").addEventListener("click", () => file.click());
file.addEventListener("change", async () => {
  const chosen = file.files?.[0];
  file.value = "";
  if (!chosen) return;
  const box = $("file-problems");
  box.replaceChildren();
  let problems: string[];
  try {
    if (chosen.size > 200_000) throw new Error("too big");
    const read = readFactory(JSON.parse(await chosen.text()));
    if ("factory" in read) return openFactory(read.factory);
    problems = read.problems;
  } catch {
    problems = ["This is not a factory file. It must be JSON, and smaller than 200 KB."];
  }
  const list = make("ul");
  list.append(...problems.slice(0, 8).map((p) => make("li", p)));
  box.append(make("p", "This file can't be opened yet:"), list);
});
for (const copy of document.querySelectorAll<HTMLButtonElement>(".copy")) {
  copy.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(copy.previousElementSibling?.textContent ?? "");
      toast("Copied.");
    } catch {
      toast("Your browser didn't allow copying. Select the text instead.");
    }
  });
}

menu(() => {
  const list: Command[] = local === "sensors" ? [] : [...FAULTS.map((kind): Command => [`Break: ${CAUSE_NAME[kind].toLowerCase()}`, () => breakIt(kind)]), ["Fix it", () => control.fix()]];
  return [
    [
      "What's wrong?",
      () => {
        goTo("floor");
        control.ask("What's wrong?");
      },
    ],
    ...list,
    ["Try it", () => goTo("floor")],
    ["How it knows", () => goTo("how")],
    ["See the score", () => goTo("score")],
    ["Use your own factory", () => goTo("yours")],
    [control.factory.id === "bottling" ? "Show the biscuit line" : "Show the bottling line", otherLine],
    [isNight() ? "Switch to the day shift" : "Switch to the night shift", turnShift],
    ["Open the code on GitHub", () => location.assign("https://github.com/alshadnjr/living-factory")],
  ];
});

// Served from your own computer: show your factory instead of the example.
if (local) {
  const factory = (await (await fetch("/factory.json")).json()) as Factory;
  control.open(factory);
  $("hero-note").textContent = local === "sensors" ? `${factory.name}, live from your sensors.` : `${factory.name}, with simulated readings. Time runs four times faster here.`;
  $("hero-lead").textContent = local === "sensors" ? "This is your line, live in 3D. When something breaks, ask what's wrong." : "This is your line, with made-up readings.";
  $("tries").hidden = local === "sensors";
  if (local === "sensors") {
    for (const id of ["hero-break", "end-break"]) $(id).hidden = true;
    const stream = new EventSource("/readings");
    let first = true;
    stream.onopen = () => {
      // After a lost connection everything is sent again, so start again too.
      if (!first) control.open(factory);
      first = false;
    };
    stream.onmessage = (event) => control.feed(JSON.parse(event.data));
    stream.onerror = () => toast("The connection was lost. Trying again.");
  }
}

void motion((value) => {
  progress = value;
  aim();
});
