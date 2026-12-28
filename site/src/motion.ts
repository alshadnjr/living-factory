import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SplitText } from "gsap/SplitText";
import Lenis from "lenis";
import { $ } from "./control.ts";

gsap.registerPlugin(ScrollTrigger, SplitText);

export const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const mouse = matchMedia("(hover: hover) and (pointer: fine)").matches;
let lenis: Lenis | null = null;

export function goTo(id: string) {
  const target = $(id);
  if (lenis) lenis.scrollTo(target, { duration: 1.1 });
  else target.scrollIntoView({ behavior: calm ? "auto" : "smooth" });
}

/** Everything that moves outside the 3D world. `onStory` gets how far the story has gone, from 0 to 1. */
export async function motion(onStory: (progress: number) => void) {
  // The bar steps aside while reading down, and returns on the way up.
  let last = 0;
  const bar = $("bar");
  addEventListener(
    "scroll",
    () => {
      const y = scrollY;
      bar.classList.toggle("solid", y > 40);
      if (Math.abs(y - last) < 6) return;
      bar.classList.toggle("away", y > last && y > 300);
      last = y;
    },
    { passive: true },
  );

  // Lines are measured, so the font has to be there first. A slow font must not hold the page back.
  await Promise.race([document.fonts.load("700 80px 'Archivo Variable'"), new Promise((done) => setTimeout(done, 1200))]);
  const hero = document.querySelector(".hero") as HTMLElement;
  hero.classList.add("ready");
  if (calm) return;

  if (mouse) {
    lenis = new Lenis({ anchors: true, lerp: 0.12 });
    lenis.on("scroll", ScrollTrigger.update);
    gsap.ticker.add((time) => lenis?.raf(time * 1000));
    gsap.ticker.lagSmoothing(0);
    magnets();
  }

  const lines = (target: string, extra: gsap.TweenVars = {}) =>
    SplitText.create(target, {
      type: "lines",
      linesClass: "line",
      mask: "lines",
      autoSplit: true,
      onSplit: (self) => gsap.from(self.lines, { yPercent: 105, duration: 1, ease: "power4.out", stagger: 0.1, ...extra }),
    });
  // Machines land on the floor while the words rise.
  lines("#title", { delay: 0.1 });
  gsap.from(".hero .rise", { y: 24, autoAlpha: 0, duration: 0.8, ease: "power3.out", stagger: 0.1, delay: 0.55 });
  gsap.to(".hero-text", { yPercent: -18, ease: "none", scrollTrigger: { trigger: ".hero", start: "top top", end: "bottom top", scrub: true } });

  for (const id of ["#score-title", "#yours-title"]) lines(id, { scrollTrigger: { trigger: id, start: "top 85%", once: true } });
  // The last words grow as wide as the page.
  gsap.from("#end-title", { scaleX: 0.55, transformOrigin: "left", ease: "none", scrollTrigger: { trigger: ".end", start: "top 80%", end: "top 10%", scrub: true } });
  gsap.from(".ways article", { y: 48, autoAlpha: 0, duration: 0.8, ease: "power3.out", stagger: 0.12, scrollTrigger: { trigger: ".ways", start: "top 82%", once: true } });

  const table = document.querySelector(".score table") as HTMLElement;
  table.classList.add("wait");
  ScrollTrigger.create({ trigger: table, start: "top 80%", once: true, onEnter: () => table.classList.remove("wait") });

  story(onStory);
}

/** One reading climbs alone. Then three move together. The scroll moves the readings. */
function story(onStory: (progress: number) => void) {
  const steps = gsap.utils.toArray<HTMLElement>(".steps li");
  const [heat, shake, power, speed] = gsap.utils.toArray<HTMLElement>(".gauge i");
  const line = gsap.timeline({
    defaults: { ease: "none" },
    scrollTrigger: { trigger: ".how", start: "top top", end: "bottom bottom", scrub: 0.4, onUpdate: (self) => onStory(self.progress) },
  });
  const swap = (from: HTMLElement | undefined, to: HTMLElement | undefined, at: number) => {
    line.to(from ?? null, { autoAlpha: 0, y: -28, duration: 0.05 }, at).fromTo(to ?? null, { autoAlpha: 0, y: 28 }, { autoAlpha: 1, y: 0, duration: 0.05 }, at + 0.05);
  };
  gsap.set(steps.slice(1), { autoAlpha: 0 });
  line.to(heat ?? null, { scaleY: 0.86, duration: 0.3 }, 0);
  swap(steps[0], steps[1], 0.32);
  line.to(heat ?? null, { scaleY: 0.4, duration: 0.06 }, 0.6);
  swap(steps[1], steps[2], 0.62);
  line
    .to(heat ?? null, { scaleY: 0.8, duration: 0.2 }, 0.68)
    .to(power ?? null, { scaleY: 0.66, duration: 0.2 }, 0.68)
    .to(speed ?? null, { scaleY: 0.2, duration: 0.2 }, 0.68)
    .to(shake ?? null, { scaleY: 0.4, duration: 0.32 }, 0.68);
}

/** The big buttons lean towards the mouse a little, so they are easier to hit. */
function magnets() {
  for (const target of document.querySelectorAll<HTMLElement>("[data-magnetic]")) {
    const x = gsap.quickTo(target, "x", { duration: 0.4, ease: "power3" });
    const y = gsap.quickTo(target, "y", { duration: 0.4, ease: "power3" });
    target.addEventListener("pointermove", (event) => {
      const box = target.getBoundingClientRect();
      x((event.clientX - box.left - box.width / 2) * 0.22);
      y((event.clientY - box.top - box.height / 2) * 0.3);
    });
    target.addEventListener("pointerleave", () => {
      x(0);
      y(0);
    });
  }
}
