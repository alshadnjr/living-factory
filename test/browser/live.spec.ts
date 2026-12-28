import { readFileSync } from "node:fs";
import { createServer } from "node:net";
import { expect, test } from "@playwright/test";
import { Aedes } from "aedes";
import mqtt from "mqtt";
import { type Factory, SENSORS, topicOf } from "../../src/factory.ts";
import { serve } from "../../src/serve.ts";
import { Simulator } from "../../src/sim.ts";

test("real sensors: readings go over MQTT, through the command, to an answer on the page", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const factory = JSON.parse(readFileSync("factories/biscuit-line.json", "utf8")) as Factory;
  const aedes = await Aedes.createBroker();
  const broker = createServer(aedes.handle);
  await new Promise<void>((resolve) => broker.listen(0, "127.0.0.1", resolve));
  const mqttUrl = `mqtt://127.0.0.1:${(broker.address() as { port: number }).port}`;
  const running = await serve({ factory, site: "dist/site", port: 0, mqttUrl, every: 50 });
  const plant = await mqtt.connectAsync(mqttUrl);
  const sim = new Simulator(factory, 5);
  const sending = setInterval(() => {
    sim.step().forEach((readings, i) => {
      for (const sensor of SENSORS) plant.publish(topicOf(factory, factory.machines[i]!, sensor), String(readings[sensor]));
    });
  }, 50);
  try {
    await page.goto(running.url);
    await expect(page.locator("#source")).toHaveText("Your sensors");
    await expect(page.locator("#line-name")).toHaveText("Biscuit line");
    await expect(page.locator("#breakers")).toBeHidden();
    await expect(page.locator("#hero-break")).toBeHidden();
    await expect(page.locator("#headline")).toHaveText("All machines are running well.");
    sim.break({ kind: "jam", machine: 2 });
    await expect(page.locator("#headline")).toContainText("something changed");
    await page.getByRole("button", { name: "What's wrong?" }).click();
    await expect(page.locator("#headline")).toHaveText("The oven is jammed.");
    await expect(page.locator("#truth")).toBeHidden();
    // Later the whole line has stopped. The jammed machine still shows its own stop.
    await page.waitForTimeout(3000);
    await expect(page.locator(".reading", { hasText: "Speed" })).toHaveAttribute("data-moved", "");
  } finally {
    clearInterval(sending);
    await plant.endAsync(true);
    await running.close();
    await new Promise<void>((resolve) => aedes.close(resolve));
    broker.close();
  }
});

test("a factory of your own, with simulated readings", async ({ page }) => {
  const factory = JSON.parse(readFileSync("factories/biscuit-line.json", "utf8")) as Factory;
  const running = await serve({ factory: { ...factory, name: "Aunt Rosa's biscuits" }, site: "dist/site", port: 0 });
  try {
    await page.goto(running.url);
    await expect(page.locator("#hero-note")).toHaveText("Aunt Rosa's biscuits, with simulated readings. Time runs four times faster here.");
    await expect(page.locator("#breakers")).toBeVisible();
  } finally {
    await running.close();
  }
});
