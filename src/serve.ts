import { existsSync, readFileSync } from "node:fs";
import { createServer, type ServerResponse } from "node:http";
import { extname, join, normalize, sep } from "node:path";
import mqtt from "mqtt";
import { type Factory, SENSORS, type Sensor, topicOf } from "./factory.ts";

/** One round is what arrived in one second: [machine, sensor, value]. */
export type Round = [number, Sensor, number][];

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".json": "application/json",
};
const MOST_ROUNDS = 3600;

/** Accepts `48.2` and `{"value": 48.2}`. Anything else is ignored. */
export function readPayload(payload: string): number | null {
  try {
    const parsed: unknown = JSON.parse(payload);
    const value = typeof parsed === "object" && parsed !== null ? (parsed as { value?: unknown }).value : parsed;
    return typeof value === "number" && Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

export type Options = { factory: Factory; site: string; port: number; mqttUrl?: string; every?: number; log?: (line: string) => void };

/** Shows one factory on this computer. With an MQTT address, its readings come from real sensors. */
export async function serve({ factory, site, port, mqttUrl, every = 1000, log = () => {} }: Options) {
  if (!existsSync(join(site, "index.html"))) throw new Error("The website is not built yet. Run: npm run build");
  const page = readFileSync(join(site, "index.html"), "utf8").replace("<html ", `<html data-local="${mqttUrl ? "sensors" : "simulated"}" `);
  const viewers = new Set<ServerResponse>();
  const rounds: Round[] = [];
  let round: Round = [];

  const server = createServer((request, response) => {
    // Only answer to this computer's own names, so a web page elsewhere can't read the factory.
    const host = (request.headers.host ?? "").replace(/:\d+$/, "");
    if (!["localhost", "127.0.0.1", "[::1]"].includes(host)) return void response.writeHead(403).end("Open this page as localhost.");
    if (request.method !== "GET" && request.method !== "HEAD") return void response.writeHead(405).end();
    const send = (type: string, body: string | Buffer) => response.writeHead(200, { "content-type": type, "x-content-type-options": "nosniff", "cache-control": "no-store" }).end(body);

    let path: string;
    try {
      path = decodeURIComponent(new URL(request.url ?? "/", "http://localhost").pathname);
    } catch {
      return void response.writeHead(400).end();
    }
    if (path === "/" || path === "/index.html") return void send(TYPES[".html"] as string, page);
    if (path === "/factory.json") return void send(TYPES[".json"] as string, JSON.stringify(factory));
    if (path === "/readings" && mqttUrl) {
      response.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
      // The first message holds everything so far, because the page has to learn what normal looks like.
      response.write(`data: ${JSON.stringify(rounds)}\n\n`);
      viewers.add(response);
      request.on("close", () => viewers.delete(response));
      return;
    }
    const file = normalize(join(site, path));
    const type = TYPES[extname(file)];
    if (!file.startsWith(normalize(site) + sep) || !type || !existsSync(file)) return void response.writeHead(404).end();
    send(type, readFileSync(file));
  });
  server.on("clientError", (_, socket) => socket.destroy());

  const topics = new Map<string, [number, Sensor]>();
  factory.machines.forEach((machine, i) => {
    for (const sensor of SENSORS) topics.set(topicOf(factory, machine, sensor), [i, sensor]);
  });
  const client = mqttUrl ? mqtt.connect(mqttUrl, { reconnectPeriod: 2000 }) : null;
  const heard = new Set<string>();
  client?.on("connect", () => {
    log(`Connected. Listening to ${topics.size} topics, such as ${[...topics.keys()][0]}`);
    client.subscribe([...topics.keys()]);
  });
  client?.on("error", (error) => log(`MQTT: ${error.message || (error as NodeJS.ErrnoException).code}`));
  client?.on("message", (topic, payload) => {
    const target = topics.get(topic);
    const value = readPayload(payload.toString());
    if (!target) return;
    if (value === null) {
      if (!heard.has(topic)) log(`${topic} sent something that is not a number, so it was skipped.`);
      heard.add(topic);
      return;
    }
    round.push([...target, value]);
  });
  const timer = client
    ? setInterval(() => {
        rounds.push(round);
        // Keep the start, which is what normal was learned from, and the end.
        if (rounds.length > MOST_ROUNDS) rounds.splice(MOST_ROUNDS / 2, 1);
        for (const viewer of viewers) viewer.write(`data: ${JSON.stringify([round])}\n\n`);
        round = [];
      }, every)
    : undefined;

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  const address = server.address();
  const url = `http://localhost:${typeof address === "object" && address ? address.port : port}/`;
  const close = async () => {
    clearInterval(timer);
    for (const viewer of viewers) viewer.end();
    await client?.endAsync(true);
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  };
  return { url, close };
}
