/** What a factory file may hold. The same rules guard the website, the command and the skill. */
export const KINDS = ["tank", "filler", "capper", "labeller", "conveyor", "oven", "press", "inspector", "packer", "robot", "palletiser"] as const;
export const PRODUCTS = ["bottle", "can", "box", "disc"] as const;
export const SENSORS = ["heat", "vibration", "power", "speed"] as const;

export type Kind = (typeof KINDS)[number];
export type Sensor = (typeof SENSORS)[number];
export type Machine = {
  id: string;
  name: string;
  kind: Kind;
  /** What each sensor reads on an ordinary day. */
  normal: { heat: number; vibration: number; power: number };
  /** MQTT topics, when they differ from `<factory id>/<machine id>/<sensor>`. */
  topics?: Partial<Record<Sensor, string>>;
};
export type Factory = {
  id: string;
  name: string;
  product: (typeof PRODUCTS)[number];
  /** Items per minute when the line runs well. */
  speed: number;
  machines: Machine[];
};

export const UNIT: Record<Sensor, string> = { heat: "°C", vibration: "mm/s", power: "kW", speed: "per min" };
export const SENSOR_NAME: Record<Sensor, string> = { heat: "heat", vibration: "vibration", power: "power", speed: "speed" };

const ID = /^[a-z][a-z0-9-]{0,30}$/;
const TOPIC = /^[^#+\0]{1,200}$/;
const RANGE = { heat: [25, 400], vibration: [0.1, 50], power: [0.05, 2000] } as const;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Returns the factory, or every problem found, in words that say how to fix it. */
export function readFactory(input: unknown): { factory: Factory } | { problems: string[] } {
  const problems: string[] = [];
  if (!isObject(input)) return { problems: ["The file must hold one JSON object."] };
  const text = (value: unknown, where: string) => {
    if (typeof value !== "string" || !value.trim() || value.length > 40) problems.push(`${where} must be text of 1 to 40 characters.`);
  };
  const id = (value: unknown, where: string) => {
    if (typeof value !== "string" || !ID.test(value)) problems.push(`${where} must be small letters, digits and dashes, and start with a letter.`);
  };
  const number = (value: unknown, where: string, [low, high]: readonly [number, number]) => {
    if (typeof value !== "number" || !(value >= low && value <= high)) problems.push(`${where} must be a number from ${low} to ${high}.`);
  };
  const choice = (value: unknown, where: string, options: readonly string[]) => {
    if (!options.includes(value as string)) problems.push(`${where} must be one of: ${options.join(", ")}.`);
  };

  id(input.id, "id");
  text(input.name, "name");
  choice(input.product, "product", PRODUCTS);
  number(input.speed, "speed", [1, 2000]);
  const machines = Array.isArray(input.machines) ? input.machines : [];
  if (machines.length < 2 || machines.length > 10) problems.push("machines must be a list of 2 to 10 machines, in the order the product meets them.");
  const seen = new Set<unknown>();
  machines.slice(0, 10).forEach((machine: unknown, i) => {
    const at = `machines[${i}]`;
    if (!isObject(machine)) return void problems.push(`${at} must be an object.`);
    id(machine.id, `${at}.id`);
    if (seen.has(machine.id)) problems.push(`${at}.id is used twice. Each machine needs its own.`);
    seen.add(machine.id);
    text(machine.name, `${at}.name`);
    choice(machine.kind, `${at}.kind`, KINDS);
    const normal = isObject(machine.normal) ? machine.normal : {};
    for (const sensor of ["heat", "vibration", "power"] as const) number(normal[sensor], `${at}.normal.${sensor}`, RANGE[sensor]);
    if (machine.topics === undefined) return;
    if (!isObject(machine.topics)) return void problems.push(`${at}.topics must be an object.`);
    for (const [sensor, topic] of Object.entries(machine.topics)) {
      choice(sensor, `${at}.topics key`, SENSORS);
      if (typeof topic !== "string" || !TOPIC.test(topic)) problems.push(`${at}.topics.${sensor} must be one full MQTT topic, without # or +.`);
    }
  });
  return problems.length ? { problems } : { factory: input as Factory };
}

export const normalOf = (factory: Factory, machine: Machine, sensor: Sensor) => (sensor === "speed" ? factory.speed : machine.normal[sensor]);
export const topicOf = (factory: Factory, machine: Machine, sensor: Sensor) => machine.topics?.[sensor] ?? `${factory.id}/${machine.id}/${sensor}`;
