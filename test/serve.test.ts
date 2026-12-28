import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { get } from "node:http";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Aedes } from "aedes";
import mqtt from "mqtt";
import type { Factory } from "../src/factory.ts";
import { type Round, readPayload, serve } from "../src/serve.ts";

const factory = JSON.parse(readFileSync(new URL("../factories/bottling-line.json", import.meta.url), "utf8")) as Factory;
const site = mkdtempSync(join(tmpdir(), "site-"));
writeFileSync(join(site, "index.html"), '<html lang="en">page</html>');

test("payloads: numbers in, everything else out", () => {
  assert.equal(readPayload("48.2"), 48.2);
  assert.equal(readPayload('{"value": 3}'), 3);
  for (const bad of ["", "on", "null", '"3"', '{"value":"3"}', "[1]", "1e999"]) assert.equal(readPayload(bad), null, bad);
});

test("real readings travel from MQTT to the page", async () => {
  const aedes = await Aedes.createBroker();
  const broker = createServer(aedes.handle);
  await new Promise<void>((resolve) => broker.listen(0, "127.0.0.1", resolve));
  const mqttUrl = `mqtt://127.0.0.1:${(broker.address() as { port: number }).port}`;
  const named: Factory = { ...factory, machines: factory.machines.map((m, i) => (i ? m : { ...m, topics: { heat: "plant/a/temp" } })) };
  const running = await serve({ factory: named, site, port: 0, mqttUrl, every: 50 });
  const sensor = await mqtt.connectAsync(mqttUrl);
  try {
    assert.match(await (await fetch(running.url)).text(), /<html data-local="sensors" lang/);
    const stream = (await fetch(`${running.url}readings`)).body!.pipeThrough(new TextDecoderStream()).getReader();
    const seen: Round = [];
    const sending = setInterval(() => {
      sensor.publish("plant/a/temp", "47.5");
      sensor.publish("bottling/capper/power", '{"value": 3.3}');
      sensor.publish("bottling/capper/heat", "broken");
      sensor.publish("elsewhere/x", "1");
    }, 20);
    while (new Set(seen.map(String)).size < 2) {
      const { value } = await stream.read();
      for (const line of value!.matchAll(/data: (.*)/g)) seen.push(...(JSON.parse(line[1]!) as Round[]).flat());
    }
    clearInterval(sending);
    await stream.cancel();
    assert.deepEqual([...new Set(seen.map(String))].sort(), ["0,heat,47.5", "1,power,3.3"]);
  } finally {
    await sensor.endAsync(true);
    await running.close();
    await new Promise<void>((resolve) => aedes.close(resolve));
    broker.close();
  }
});

test("the page is only served to this computer, and only the website's files", async () => {
  const running = await serve({ factory, site, port: 0 });
  try {
    const status = (path: string, host?: string) =>
      new Promise((resolve) => get({ port: new URL(running.url).port, host: "127.0.0.1", path, headers: host ? { host } : {} }, (r) => resolve(r.resume().statusCode)));
    assert.equal(await status("/"), 200);
    assert.equal(await status("/", "evil.example"), 403);
    for (const path of ["/../package.json", "/%2e%2e/%2e%2e/etc/passwd", "/nothing.js", "/readings"]) assert.equal(await status(path), 404, path);
    assert.equal(await status("/%E0%A4%A"), 400);
  } finally {
    await running.close();
  }
});
