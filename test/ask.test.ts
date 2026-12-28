import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { after, test } from "node:test";
import Anthropic from "@anthropic-ai/sdk";
import { ask, readReply, unprovenNumbers } from "../src/ask.ts";
import type { Factory } from "../src/factory.ts";
import { Line } from "../src/line.ts";

const factory = JSON.parse(readFileSync(new URL("../factories/bottling-line.json", import.meta.url), "utf8")) as Factory;
const { now } = new Line(factory, { simulate: true });

// A stand-in for the API, so this test needs no key and costs nothing.
let sent: Record<string, unknown> = {};
let reply: Record<string, unknown> = {};
const server = createServer((request, response) => {
  let body = "";
  request.on("data", (part) => (body += part));
  request.on("end", () => {
    sent = JSON.parse(body);
    response
      .writeHead(200, { "content-type": "application/json" })
      .end(JSON.stringify({ id: "m", type: "message", role: "assistant", model: "x", usage: { input_tokens: 1, output_tokens: 1 }, ...reply }));
  });
});
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
after(() => server.close());
const client = new Anthropic({ apiKey: "test", baseURL: `http://127.0.0.1:${(server.address() as { port: number }).port}`, maxRetries: 0 });
const says = (answer: string, readings: unknown[] = []) => ({ stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify({ answer, readings }) }] });

test("the readings go with the question, and cited readings are looked up", async () => {
  reply = says("The capper is well.", [
    { machine: "capper", sensor: "heat" },
    { machine: "ghost", sensor: "heat" },
  ]);
  const result = await ask(client, "How is it?", now);
  assert.deepEqual(result.cited, [{ machine: 1, sensor: "heat" }]);
  assert.deepEqual(result.unproven, []);
  assert.match(JSON.stringify(sent.messages), /Question: How is it\?/);
  assert.match(JSON.stringify(sent.messages), /found nothing wrong/);
});

test("a number that no sensor sent is flagged", () => {
  const heat = now
    .readings(1)
    .find((r) => r.sensor === "heat")!
    .now.toFixed(1);
  assert.deepEqual(unprovenNumbers(`Heat is ${heat} °C.`, now), []);
  assert.deepEqual(unprovenNumbers(`Heat is ${heat} °C, up 37%.`, now), ["37"]);
});

test("a refused, cut off or unreadable reply is an error, not an answer", async () => {
  reply = { stop_reason: "refusal", content: [] };
  await assert.rejects(ask(client, "x", now), /did not finish/);
  assert.throws(() => readReply({ answer: "", readings: [] }, now), /could not be read/);
});
