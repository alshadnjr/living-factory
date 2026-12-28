import { readFileSync, writeFileSync } from "node:fs";
import { readFactory } from "./factory.ts";
import { type Score, score } from "./score.ts";

/** Writes the published score. These seeds were not used while the checker was being tuned (those were below 10,000). */
const FIRST_SEED = 1_000_000;
const EACH = 500;
const target = new URL("../site/src/score.json", import.meta.url);

const results: Record<string, Score> = {};
for (const file of ["bottling-line", "biscuit-line"]) {
  const read = readFactory(JSON.parse(readFileSync(new URL(`../factories/${file}.json`, import.meta.url), "utf8")));
  if ("problems" in read) throw new Error(read.problems.join("\n"));
  results[read.factory.id] = score(read.factory, EACH, FIRST_SEED);
}
const text = `${JSON.stringify(results, null, 2)}\n`;
if (process.argv.includes("--check")) {
  if (readFileSync(target, "utf8") !== text) throw new Error("The published score is out of date. Run: npm run score");
  console.log("The published score is what the checker really gets.");
} else writeFileSync(target, text);
