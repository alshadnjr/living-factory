/** Products on the belt. They move at the belt's speed, wait behind a slow machine, and never overlap. */
export type Item = { s: number; n: number };

export class Belt {
  items: Item[] = [];
  delivered = 0;
  private made = 0;
  private length: number;
  private stations: number[];
  private gap: number;

  constructor(length: number, stations: number[], gap = 0.62) {
    this.length = length;
    this.stations = stations;
    this.gap = gap;
    for (let s = length - gap; s > 0; s -= gap) this.items.push({ s, n: this.made++ });
  }

  /** `rates` holds how fast each machine works, from 0 to about 1. */
  move(distance: number, rates: number[]) {
    let limit = Number.POSITIVE_INFINITY;
    for (const item of this.items) {
      const m = this.stations.findIndex((s) => Math.abs(item.s - s) < this.gap);
      const step = distance * (m < 0 ? 1 : Math.min(1, rates[m] ?? 1));
      item.s = Math.max(item.s, Math.min(item.s + step, limit - this.gap));
      limit = item.s;
    }
    while (this.items[0] && this.items[0].s >= this.length) {
      this.items.shift();
      this.delivered++;
    }
    const last = this.items.at(-1);
    if (!last || last.s >= this.gap) this.items.push({ s: last ? last.s - this.gap : 0, n: this.made++ });
  }
}
