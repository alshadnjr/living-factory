import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

// The 3D world draws only a few pictures a second with reduced motion, which keeps these tests quick.
// The tests named "moving" run with every animation on.
test.beforeEach(({ page }, info) => page.emulateMedia({ reducedMotion: info.title.startsWith("moving") ? "no-preference" : "reduce" }));

const problems = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }, info) => {
  const list: string[] = [];
  const allowed = info.title.includes("for Claude") ? /^(http:\/\/localhost:4173\/|data:|blob:|https:\/\/api\.anthropic\.com\/v1\/messages)/ : /^(http:\/\/localhost:4173\/|data:|blob:)/;
  problems.set(page, list);
  page.on("pageerror", (e) => list.push(e.message));
  page.on("console", (m) => m.type() === "error" && !/WebGL|GL Driver/.test(m.text()) && list.push(m.text()));
  page.on("request", (r) => {
    if (!allowed.test(r.url())) list.push(`outside request: ${r.url()}`);
  });
});
test.afterEach(({ page }) => expect(problems.get(page)).toEqual([]));

const press = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" }).first();
async function open(page: Page) {
  await page.goto("./");
  await expect(page.locator(".hero.ready")).toBeVisible();
}
const found = (page: Page) => expect(page.locator("#tabs [data-found]")).toHaveCount(1);

test("moving: break something, ask, and get the right answer with its proof", async ({ page }) => {
  await open(page);
  await expect(page.locator("#headline")).toHaveText("All machines are running well.");
  await press(page, "Break something").click();
  await expect(page.locator("#headline")).toHaveText("Something is broken.");
  await found(page);
  await press(page, "What's wrong?").click();
  await expect(page.locator("#truth")).toContainText("What we really broke");
  await expect(page.locator("#next")).toBeVisible();
  await press(page, "Why?").click();
  await expect(page.locator("#headline")).toContainText(/went from|exactly/);
  await press(page, "What should I do?").click();
  await expect(page.locator("#headline")).toContainText(/check|stop|compare/i);
  await press(page, "Fix it").click();
  await expect(page.locator("#headline")).toHaveText("All machines are running well.");
  await expect(page.locator("#tabs [data-found]")).toHaveCount(0);
});

for (const [name, says] of [
  ["Overheating motor", /motor is overheating/],
  ["Worn bearing", /worn bearing/],
  ["Jam", /is jammed/],
  ["Stuck sensor", /sensor is stuck/],
  ["Drifting sensor", /sensor is drifting/],
] as const) {
  test(`the ${name} button`, async ({ page }) => {
    // The same fault every time. Left to chance, the checker is wrong now and then, as the score says.
    await page.addInitScript(() => {
      Math.random = () => 0.5;
    });
    await open(page);
    await press(page, name).click();
    await found(page);
    await press(page, "What's wrong?").click();
    await expect(page.locator("#headline")).toHaveText(says);
    await expect(page.locator("#truth")).toContainText("got it right");
    await expect(page.locator(".reading[data-moved]").first()).toBeVisible();
    await expect(press(page, name)).toHaveAttribute("aria-pressed", "true");
  });
}

test("questions: about one machine, empty, unknown, and unsafe text", async ({ page }) => {
  await open(page);
  const field = page.getByLabel("Or ask in your own words");
  await field.fill("How is the packer?");
  await field.press("Enter");
  await expect(page.locator("#headline")).toHaveText("The packer is running well.");
  await expect(press(page, "Packer")).toHaveAttribute("aria-pressed", "true");
  await field.fill("  ");
  await press(page, "Ask").click();
  await expect(field).toBeFocused();
  await field.fill("<img src=x onerror=alert(1)> poem");
  await press(page, "Ask").click();
  await expect(page.locator("#headline")).toHaveText("That question needs an AI model.");
  await expect(page.getByLabel("Claude API key")).toBeVisible();
  for (const name of ["Filler", "Capper", "Labeller", "Conveyor", "Palletiser"]) {
    await press(page, name).click();
    await expect(press(page, name)).toHaveAttribute("aria-pressed", "true");
  }
});

test("a question for Claude: the key goes only to the API, and made-up numbers are flagged", async ({ page }) => {
  let key = "";
  let text = "Trust me, it is 987 degrees.";
  await page.route("https://api.anthropic.com/**", async (route) => {
    const request = route.request();
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    key = request.headers().authorization ?? "";
    const content = [
      {
        type: "text",
        text: JSON.stringify({
          answer: text,
          readings: [
            { machine: "oven", sensor: "heat" },
            { machine: "capper", sensor: "heat" },
          ],
        }),
      },
    ];
    await route.fulfill({
      status: 200,
      headers: cors,
      json: { id: "m", type: "message", role: "assistant", model: "x", stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 }, content },
    });
  });
  await open(page);
  await page.getByText("Any question, with your own Claude key").click();
  await page.getByLabel("Claude API key").fill("not-a-real-key");
  const field = page.getByLabel("Or ask in your own words");
  await field.fill("Tell me a story about today");
  await field.press("Enter");
  await expect(page.locator("#why")).toHaveText("Check this yourself: 987 is not in the readings.");
  await expect(page.locator("#next")).toHaveText("Based on: Capper heat.");
  expect(key).toBe("Bearer not-a-real-key");
  text = "It is a calm day.";
  await field.press("Enter");
  await expect(page.locator("#headline")).toHaveText(text);
  const stored = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie]));
  expect(stored).not.toContain("not-a-real-key");
  problems.set(
    page,
    (problems.get(page) ?? []).filter((p) => !p.includes("https://api.anthropic.com/")),
  );
});

test("open another factory, and refuse a broken file with reasons", async ({ page }) => {
  await open(page);
  await press(page, "Show the biscuit line").click();
  await expect(page.locator("#line-name")).toHaveText("Biscuit line");
  await expect(press(page, "Oven")).toBeVisible();
  await expect(page.locator("#other-line")).toHaveText("Show the bottling line");
  const chooser = page.waitForEvent("filechooser");
  await press(page, "Open a file").click();
  await (await chooser).setFiles({ name: "f.json", mimeType: "application/json", buffer: Buffer.from('{"id":"X","machines":[]}') });
  await expect(page.locator("#file-problems li").first()).toContainText("id must be");
  await page.locator("#file").setInputFiles({ name: "f.json", mimeType: "application/json", buffer: Buffer.from("no") });
  await expect(page.locator("#file-problems li")).toHaveText(["This is not a factory file. It must be JSON, and smaller than 200 KB."]);
  const machine = (id: string) => ({ id, name: `<b>${id}</b>`, kind: "robot", normal: { heat: 50, vibration: 2, power: 3 } });
  const good = { id: "mine", name: "My line", product: "can", speed: 30, machines: Array.from({ length: 10 }, (_, i) => machine(`m${i}`)) };
  await page.locator("#file").setInputFiles({ name: "f.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(good)) });
  await expect(page.locator("#line-name")).toHaveText("My line");
  await expect(page.locator("#tabs button")).toHaveCount(10);
  await expect(page.locator("#tabs b")).toHaveCount(0);
});

test("the menu, by keyboard only", async ({ page, isMobile }) => {
  await open(page);
  // The bar hides while reading down, so phones go up to the top for its button. Computers have the keys.
  const show = async () => {
    if (!isMobile) return page.keyboard.press("Control+k");
    await page.evaluate(() => scrollTo(0, 0));
    await press(page, /Menu/).click();
  };
  await show();
  const input = page.getByRole("combobox");
  await expect(input).toBeFocused();
  await input.fill("zzz");
  await expect(page.getByText("Nothing here has that name.")).toBeVisible();
  await input.fill("break jam");
  await page.keyboard.press("Enter");
  await expect(page.locator("#commands")).toBeHidden();
  await found(page);
  await show();
  await page.keyboard.press("ArrowDown");
  await expect(page.locator("#command-1")).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Escape");
  await expect(page.locator("#commands")).toBeHidden();
});

test("night shift is remembered, and copying works", async ({ page, context, browserName }) => {
  await open(page);
  await page.locator("#shift").click();
  await expect(page.locator("html")).toHaveAttribute("data-shift", "night");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-shift", "night");
  if (browserName === "chromium") await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.locator(".copy").first().click();
  await expect(page.locator("#toast")).toHaveClass(/on/);
  if (browserName === "chromium") expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("npx skills add alshadnjr/living-factory");
});

test("another line starts clean", async ({ page }) => {
  await open(page);
  await press(page, "Jam").click();
  await found(page);
  await press(page, "What's wrong?").click();
  await page.locator("#question").fill("How is the packer?");
  await press(page, "Show the biscuit line").click();
  await expect(page.locator("#headline")).toHaveText("All machines are running well.");
  await expect(page.locator("#truth")).toBeHidden();
  await expect(page.locator("#question")).toHaveValue("");
  await expect(page.locator("#hero-note")).toContainText("Biscuit line");
  await expect(page.locator(".steps h3").first()).toHaveText("The stamping press's heat is climbing.");
  await expect(page.locator("#score-of")).toHaveText("2,908 of 3,000 answers were right.");
});

test("names stay whole, the opening words clear the factory, and no section covers another", async ({ page, isMobile }) => {
  await open(page);
  const small = await page.evaluate(
    () => (document.querySelector(".how-panel") as HTMLElement).getBoundingClientRect().top - (document.querySelector("#floor") as HTMLElement).getBoundingClientRect().bottom,
  );
  expect(small).toBeGreaterThanOrEqual(-1);
  for (const width of isMobile ? [320, 375] : [830, 900, 1024, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    const tight = await page.evaluate(() => {
      const right = (e: Element) => {
        const range = document.createRange();
        range.selectNodeContents(e);
        return range.getBoundingClientRect().right;
      };
      const words = innerWidth > 820 ? [...document.querySelectorAll(".hero-text :is(p, li)")].filter((e) => right(e) > innerWidth * 0.41) : [];
      return [...words, ...[...document.querySelectorAll(".gauge b")].filter((e) => right(e) > (e.parentElement as HTMLElement).getBoundingClientRect().right)].map((e) => e.textContent);
    });
    expect(tight, `width ${width}`).toEqual([]);
  }
  await press(page, "Jam").click();
  await found(page);
  await press(page, "What's wrong?").click();
  await page.waitForTimeout(1000);
  const cut = await page.evaluate(() => {
    const frame = (document.querySelector("#names") as HTMLElement).getBoundingClientRect();
    return [...document.querySelectorAll<HTMLElement>("#names span:not([hidden])")]
      .filter((e) => e.getBoundingClientRect().left < frame.left - 1 || e.getBoundingClientRect().right > frame.right + 1)
      .map((e) => e.textContent);
  });
  expect(cut).toEqual([]);
});

test("a chosen fault stays marked while it builds up, until it is fixed", async ({ page }) => {
  await open(page);
  const chosen = press(page, "Overheating motor");
  await chosen.click();
  await expect(chosen).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#headline")).toHaveText("The fault is building up.");
  await press(page, "What's wrong?").click();
  await expect(page.locator("#headline")).toHaveText("It doesn't show yet.");
  await expect(chosen).toHaveAttribute("aria-pressed", "true");
  await press(page, "Fix it").click();
  await expect(chosen).toHaveAttribute("aria-pressed", "false");
});

test("no machine name covers another on the biscuit line", async ({ page, isMobile }) => {
  test.skip(isMobile, "A phone shows one name at a time.");
  await page.setViewportSize({ width: 830, height: 800 });
  await open(page);
  test.skip(((await page.locator("#hero-note").textContent()) ?? "").includes("can't show the 3D picture"), "This browser has no 3D, so there are no names.");
  await press(page, "Show the biscuit line").click();
  await expect(page.locator('#names.on span[style*="translate"]:not([hidden])')).toHaveCount(5);
  await page.waitForTimeout(1500);
  const covered = await page.evaluate(() => {
    const names = [...document.querySelectorAll("#names span:not([hidden])")].map((e) => e.getBoundingClientRect());
    return names.flatMap((a, i) => names.slice(i + 1).filter((b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom)).length;
  });
  expect(covered).toBe(0);
});

test("the score table matches the recorded file, misses included", async ({ page }) => {
  await open(page);
  await expect(page.locator("#score-of")).toHaveText("2,939 of 3,000 answers were right.");
  await expect(page.locator("#score-blamed")).toContainText("In 48 of these runs");
  await expect(page.locator("#score-rows tr")).toHaveCount(6);
  await expect(page.locator("#score-rows tr").first()).toContainText("14 × drifting sensor");
  await press(page, "Biscuit line").click();
  await expect(page.locator("#score-of")).toHaveText("2,908 of 3,000 answers were right.");
});

test("moving: fits every width, and the scroll story plays", async ({ page, isMobile }) => {
  await open(page);
  for (const width of isMobile ? [320, 360, 430] : [768, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 800 });
    await page.waitForTimeout(200);
    const wide = await page.evaluate(() =>
      [...document.querySelectorAll("main *:not(.switches *), footer *, header *")]
        .filter((e) => e.getBoundingClientRect().right > innerWidth + 1 && !e.closest("svg"))
        .map((e) => e.outerHTML.slice(0, 80)),
    );
    expect(wide, `width ${width}`).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  const step = page.locator(".steps li");
  for (const [share, shown] of [
    [0.1, 0],
    [0.45, 1],
    [0.95, 2],
  ] as const) {
    await page.evaluate((part) => {
      const how = document.querySelector("#how") as HTMLElement;
      scrollTo({ top: how.offsetTop + (how.offsetHeight - innerHeight) * part, behavior: "instant" });
    }, share);
    await expect(step.nth(shown)).toHaveCSS("opacity", "1");
    for (const other of [0, 1, 2].filter((i) => i !== shown)) await expect(step.nth(other)).toHaveCSS("opacity", "0");
  }
});

for (const shift of ["day", "night"]) {
  test(`accessible on the ${shift} shift, with reduced motion`, async ({ page }) => {
    await page.addInitScript((name) => localStorage.setItem("shift", name), shift);
    await open(page);
    await expect(page.locator(".steps li").nth(2)).toBeVisible();
    await press(page, "Jam").click();
    await found(page);
    await press(page, "What's wrong?").click();
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
  });
}

test("works without 3D", async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  page.on("console", () => {});
  await open(page);
  await press(page, "Stuck sensor").click();
  await found(page);
  await press(page, "What's wrong?").click();
  await expect(page.locator("#headline")).toContainText("sensor is stuck");
  // With no picture to sit on, the names would pile up in the corner.
  await expect(page.locator("#names")).toHaveCSS("opacity", "0");
});
