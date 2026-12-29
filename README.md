<div align="center">

# Living Factory

**See your factory live in 3D, and ask it what's wrong.**

[![CI](https://github.com/alshadnjr/living-factory/actions/workflows/ci.yml/badge.svg)](https://github.com/alshadnjr/living-factory/actions/workflows/ci.yml)
[![MIT licence](https://img.shields.io/badge/licence-MIT-14211c)](LICENSE)
[![Node 22.18+](https://img.shields.io/badge/node-22.18%2B-4d7f6d)](package.json)

[**Break the factory in your browser**](https://alshadnjr.github.io/living-factory/) · [Use your own line](#your-own-factory) · [Connect real sensors](#real-sensors) · [The score](#the-score)

<a href="https://alshadnjr.github.io/living-factory/"><img src="docs/demo.webp" width="900" alt="A bottling line in 3D. The overheating motor button is pressed, a machine turns red and smokes, and the panel answers: the motor is overheating, with its heat, power and speed readings." /></a>

</div>

A sensor on a factory line says a motor is too hot. Is the motor failing, or only the sensor? Stopping the line for a broken sensor is expensive. Ignoring a failing motor is worse.

Living Factory looks at all the readings of a machine together. A failing motor gets hot, pulls more power and slows down. A broken sensor is on its own. You get one plain answer, and the readings that prove it.

- **It finds five problems.** Three are the machine: an overheating motor, a worn bearing and a jam. Two are the sensor: stuck on one number, or slowly drifting.
- **It shows them.** The machine turns red in the 3D factory, products pile up behind a jam, and a worker walks over to look.
- **It answers from the readings.** The website needs no account and no API key, and nothing you do there leaves your browser.
- **It publishes its misses.** See [the score](#the-score).

## Try it

Open the [website](https://alshadnjr.github.io/living-factory/), press **Break something**, wait a few seconds, then press **What's wrong?**

Or run it on your computer, with Node 22.18 or newer:

```sh
npx github:alshadnjr/living-factory run
```

The first start takes a minute, because it builds the website.

## Your own factory

**Describe it.** Add the skill to Claude Code, Codex or another coding agent:

```sh
npx skills add alshadnjr/living-factory
```

Then write something like: _"We make biscuits: a mixer, a cutter, an oven, a camera and a robot that fills boxes. Show me the line."_ The agent writes the factory file, checks it and opens it.

**Or write the file yourself.** It is short:

```json
{
  "id": "biscuits",
  "name": "Biscuit line",
  "product": "disc",
  "speed": 90,
  "machines": [
    { "id": "mixer", "name": "Mixer", "kind": "tank", "normal": { "heat": 41, "vibration": 3.4, "power": 11 } },
    { "id": "oven", "name": "Oven", "kind": "oven", "normal": { "heat": 72, "vibration": 1.2, "power": 38 } }
  ]
}
```

```sh
npx github:alshadnjr/living-factory check factory.json
npx github:alshadnjr/living-factory run factory.json
```

`check` lists every mistake and how to fix it. There are eleven kinds of machine and four kinds of product. The [skill](skills/living-factory/SKILL.md) explains every field, and [`factories/`](factories) has two complete examples.

## Real sensors

```sh
npx github:alshadnjr/living-factory run factory.json --mqtt mqtt://localhost
```

Send each reading to `<factory id>/<machine id>/<sensor>`, for example `biscuits/oven/heat`. The sensors are `heat` in °C, `vibration` in mm/s, `power` in kW and `speed` in items per minute. A message is a number, or `{"value": 48.2}`. If your topics have other names, add them to the machine as `"topics": { "heat": "plant2/oven/temp" }`.

- The first 60 readings of each sensor teach the checker what normal is, so start while the line runs well.
- Sensors may be missing or slow. One that goes quiet is reported.
- If the address holds a password, put it in the `MQTT_URL` variable instead of the command.
- The page is served to your own computer only.

It only listens. It can't control a machine, and it doesn't replace safety equipment.

## How it decides

|                       | Heat                                | Vibration | Power       | Speed |
| --------------------- | ----------------------------------- | --------- | ----------- | ----- |
| **Overheating motor** | up                                  |           | up          | down  |
| **Worn bearing**      | a little up                         | up        | a little up |       |
| **Jam**               |                                     | down      | up          | stops |
| **Stuck sensor**      | one reading repeats the same number |           |             |       |
| **Drifting sensor**   | one reading moves, the others don't |           |             |       |

1. It learns the usual level and the usual noise of every sensor.
2. It looks for readings that moved further than that noise explains. If the whole line slows down, that is taken into account first.
3. If several readings of a machine moved together, the pattern names the problem. If one moved alone, it waits for the others, because heat is slow. If they never follow, it's the sensor.

This is ordinary code, about 150 lines in [`src/check.ts`](src/check.ts). No AI model decides what is wrong.

### Questions in your own words

"What's wrong?", "Why?", "What should I do?" and "How is the packer?" are answered by prepared sentences filled with the live readings. For any other question, the website can ask Claude with **your own API key**. The key stays in the tab's memory and goes only to Anthropic. The model gets the readings and what the checker found, and has to say which readings it used. Every number in its answer is looked up again, and one that isn't in the readings is pointed out. It uses `claude-opus-5-6`, which needs 30-day data retention on your Anthropic account.

## The score

3,000 runs on each example line: 500 for each problem, and 500 ordinary days. Only the first answer counts, and it has to name the right machine and the right problem.

| What broke               | Bottling line | Biscuit line | When it was wrong                                  |
| ------------------------ | ------------- | ------------ | -------------------------------------------------- |
| Overheating motor        | 486 of 500    | 483 of 500   | mostly called it a drifting sensor                 |
| Worn bearing             | 498 of 500    | 498 of 500   | called it a drifting sensor                        |
| Jam                      | 499 of 500    | 500 of 500   | one false alarm before the jam                     |
| Stuck sensor             | 499 of 500    | 499 of 500   | called it a drifting sensor                        |
| Drifting sensor          | 469 of 500    | 467 of 500   | mostly called it a bearing or an overheating motor |
| Nothing, an ordinary day | 488 of 500    | 465 of 500   | false alarm, nearly always a drifting sensor       |
| **Total**                | **98.0%**     | **96.9%**    |                                                    |

Please read this with care:

- **These are simulated problems.** The same person wrote the simulator and the checker. A real factory is messier, and this has not been tested in one.
- The checker never sees the simulator. The runs in this table use random seeds that were not used while tuning it.
- In two of every five runs someone also slows the line down, to try to fool it.
- **The first answer is not the whole story.** In 48 of the 3,000 bottling runs, and 261 of the 3,000 biscuit runs, a healthy machine was blamed at some point, usually after the right answer. Most of the biscuit ones happen while a motor overheats and slows the line.
- The worst mistake is calling a failing machine a broken sensor. That happened 16 times in 1,500 machine problems on the bottling line, and 17 times on the biscuit line.

Run it yourself. The tests fail if the published numbers are no longer true.

```sh
npx github:alshadnjr/living-factory score factory.json   # your own line, 200 runs of each
```

## Working on the code

```sh
git clone https://github.com/alshadnjr/living-factory
cd living-factory && npm install
npm run dev           # the website, with live reload
npm run check         # types and lint
npm test              # checker, command, MQTT with a real broker
npm run test:browser  # every button, five browsers and phones
npm run score         # record the score again after changing the checker
```

| Where                         | What                                                                                      |
| ----------------------------- | ----------------------------------------------------------------------------------------- |
| `src/factory.ts`              | the factory file and its rules                                                            |
| `src/sim.ts`                  | the simulated line and its problems                                                       |
| `src/check.ts`                | finds what is wrong                                                                       |
| `src/answer.ts`, `src/ask.ts` | plain answers, and questions for Claude                                                   |
| `src/serve.ts`, `src/cli.ts`  | the command and MQTT                                                                      |
| `site/`                       | the website. The 3D machines are built from simple shapes in `site/src/world/machines.ts` |

The website uses [three.js](https://threejs.org), [GSAP](https://gsap.com), [Lenis](https://lenis.darkroom.engineering) and the [Archivo](https://github.com/Omnibus-Type/Archivo) typeface. It has no trackers and loads nothing from other sites.

Reading a floor plan from a picture is planned for version 2.

## Licence

[MIT](LICENSE)
