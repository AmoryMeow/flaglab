const BASE_MS = 1_000;
const CAP_MS = 30_000;

/** Exponential backoff with full jitter: each delay is random up to a ceiling that doubles. */
export class Backoff {
  private ceiling = BASE_MS;

  constructor(private readonly random: () => number) {}

  next(): number {
    const delay = Math.floor(this.random() * this.ceiling);
    this.ceiling = Math.min(CAP_MS, this.ceiling * 2);
    return delay;
  }

  reset(): void {
    this.ceiling = BASE_MS;
  }
}
