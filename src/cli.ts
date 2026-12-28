#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { type Factory, readFactory } from "./factory.ts";
import { type Score, score } from "./score.ts";
import { serve } from "./serve.ts";

// This file runs from src/ while developing and from dist/node/ once installed.
const here = dirname(fileURLToPath(import.meta.url));
const root = here.endsWith(join("dist", "node")) ? join(here, "..", "..") : join(here, "..");

const HELP = `Living Factory: see your factory live in 3D, and ask it what's wrong.

  living-factory run [factory.json]          open a factory with simulated sensors
  living-factory run factory.json --mqtt mqtt://host
                                             open it with your real sensors
  living-factory check factory.json          check a factory file
  living-factory score [factory.json]        break it many times and count the right answers

  --port 4310   where to open the page
  MQTT_URL      the same as --mqtt, for addresses that hold a password`;

function load(file: string | undefined): Factory {
  const path = file ?? join(root, "factories", "bottling-line.json");
  let input: unknown;
  try {
    input = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new Error(`${path} could not be read: ${(error as Error).message}`);
  }
  const result = readFactory(input);
  if ("problems" in result) throw new Error(`${path} needs ${result.problems.length === 1 ? "a fix" : `${result.problems.length} fixes`}:\n${result.problems.map((p) => `  - ${p}`).join("\n")}`);
  return result.factory;
}

export function scoreText(result: Score): string {
  const lines = Object.entries(result.table).map(([kind, row]) => {
    const said = Object.entries(row).sort((a, b) => b[1] - a[1]);
    return `  ${(kind === "none" ? "nothing wrong" : kind).padEnd(14)} ${said.map(([cause, n]) => `${cause === "none" ? "nothing" : cause} ${n}`).join(", ")}`;
  });
  return `Right: ${result.right} of ${result.trials} (${((100 * result.right) / result.trials).toFixed(1)}%). Simulated problems, first answer only.\n\n  What broke     What it answered\n${lines.join("\n")}`;
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { mqtt: { type: "string" }, port: { type: "string", default: "4310" }, help: { type: "boolean", short: "h" } },
  });
  const [command, file] = positionals;
  if (values.help || !command) return console.log(HELP);
  if (command === "check") {
    const factory = load(file);
    return console.log(`${factory.name} is ready: ${factory.machines.map((m) => m.name).join(", ")}.`);
  }
  if (command === "score") return console.log(scoreText(score(load(file), 200, 1)));
  if (command === "run") {
    const port = Number(values.port);
    if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error("--port must be a number from 0 to 65535.");
    const mqttUrl = values.mqtt ?? process.env.MQTT_URL;
    const { url, close } = await serve({ factory: load(file), site: join(root, "dist", "site"), port, mqttUrl, log: console.log });
    console.log(`${mqttUrl ? "Real sensors" : "Simulated sensors"}. Open ${url}\nPress Ctrl+C to stop.`);
    process.once("SIGINT", () => void close());
    return;
  }
  throw new Error(`There is no command called ${command}.\n\n${HELP}`);
}

main().catch((error: Error) => {
  console.error(error.message);
  process.exitCode = 1;
});
