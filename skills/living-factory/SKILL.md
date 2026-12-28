---

name: living-factory
description: Turns a written description of a production line into a live 3D factory that finds broken machines and broken sensors. Use when someone describes a factory, production line, assembly line or plant and wants to see it, simulate it, or connect its MQTT sensors.
---

# Living Factory

You write one small file, `factory.json`. The `living-factory` command checks it, opens the line in 3D, and finds what is wrong from the readings. It needs Node 22.18 or newer.

## Steps

1. Read the description. List the machines in the order the product meets them. Ask only if you can't tell what the line makes or what its machines are. For everything else, choose a sensible value and say that you did.
2. Write `factory.json` with the format below.
3. Check it, and fix everything it reports:
   `npx -y github:alshadnjr/living-factory check factory.json`
4. Open it, and give the person the address it prints:
   `npx -y github:alshadnjr/living-factory run factory.json`
   This keeps running until it is stopped, so start it in the background.
5. Tell the person which numbers you guessed. Say that the readings are simulated until real sensors are connected.

The file can also be opened on https://alshadnjr.github.io/living-factory/ under "Open it". It stays in the browser.

## Format

```json
{
  "id": "biscuits",
  "name": "Biscuit line",
  "product": "disc",
  "speed": 90,
  "machines": [
    { "id": "mixer", "name": "Dough mixer", "kind": "tank", "normal": { "heat": 41, "vibration": 3.4, "power": 11 } },
    { "id": "oven", "name": "Oven", "kind": "oven", "normal": { "heat": 72, "vibration": 1.2, "power": 38 } }
  ]
}
```

- `id`: small letters, digits and dashes, starting with a letter. Each machine needs its own.
- `name`: at most 40 characters. Use the person's own words.
- `product`: what travels on the belt. One of `bottle`, `can`, `box`, `disc`. Pick the closest shape.
- `speed`: items per minute on an ordinary day, 1 to 2000.
- `machines`: 2 to 10. If the line has more, group the small ones, and say so.
- `kind`: how the machine looks. One of:
  - `tank` mixes or stores, `filler` fills, `capper` closes, `labeller` labels or prints
  - `press` cuts, stamps or shapes, `oven` heats, cools, dries or washes
  - `inspector` is a camera, scale or metal detector, `conveyor` only moves things
  - `packer` packs into boxes, `robot` is an arm, `palletiser` stacks boxes
- `normal`: what each sensor reads on an ordinary day.
  - `heat` is the motor in °C, 25 to 400. Most motors run at 40 to 70. For an oven, this is its fan motor, not the oven itself.
  - `vibration` is in mm/s, 0.1 to 50. Small machines are near 1 to 3, heavy presses 4 to 7.
  - `power` is in kW, 0.05 to 2000.

After a `packer` or `robot`, the picture shows boxes. After a `palletiser`, the line ends.

## Real sensors

`npx -y github:alshadnjr/living-factory run factory.json --mqtt mqtt://localhost`

Each sensor sends its number to `<factory id>/<machine id>/<sensor>`, for example `biscuits/oven/heat`. The sensors are `heat`, `vibration`, `power` and `speed`. The message is a number such as `48.2`, or `{"value": 48.2}`.

If the person's topics have other names, add them to the machine. Never invent topic names:

```json
{ "id": "oven", "name": "Oven", "kind": "oven", "normal": { "heat": 72, "vibration": 1.2, "power": 38 }, "topics": { "heat": "plant2/oven/fan/temp" } }
```

If the address holds a password, ask the person to put it in the `MQTT_URL` variable themselves. Don't write it into a file or a command.

The first 60 readings of each sensor teach the checker what normal is. The line should run well during that time.

## Be honest about it

- The published score comes from simulated problems. Never present it as a result from a real factory.
- It only reads sensors. It can't control a machine, and it doesn't replace safety equipment.
