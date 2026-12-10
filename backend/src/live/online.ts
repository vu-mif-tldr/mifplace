import { encodeOnline } from './protocol.js';

// Tells every page how many pages are connected (docs/api.md, "online"). A new page gets the
// count at once (joined). The count changes on every connect and close; at most one message per
// intervalMs goes out, and only to the pages whose last count differs from it, so a wave of
// reconnects after a restart is one message, not thousands, and no page hears the same count
// twice in a row: a page that joined just before the timer already has the count it would send.
export class OnlineAnnouncer<Page> {
  // The count each page was told last
  private readonly told = new Map<Page, number>();
  private timer: NodeJS.Timeout | undefined;
  private closed = false;

  constructor(
    private readonly options: { intervalMs: number },
    // The open connections now
    private readonly count: () => number,
    // registry.send in production, a fake in tests
    private readonly send: (page: Page, data: string) => void
  ) {}

  // A page connected and resumed: it gets the count now, everyone else within intervalMs
  joined(page: Page): void {
    if (this.closed) return;
    const count = this.count();
    this.told.set(page, count);
    this.send(page, encodeOnline(count));
    this.changed();
  }

  // A page left (or a connection closed that never joined): the others hear within intervalMs
  left(page: Page): void {
    this.told.delete(page);
    this.changed();
  }

  private changed(): void {
    if (this.closed || this.timer !== undefined) return;
    this.timer = setTimeout(() => this.flush(), this.options.intervalMs);
  }

  private flush(): void {
    this.timer = undefined;
    const count = this.count();
    const data = encodeOnline(count);
    for (const [page, known] of this.told) {
      if (known === count) continue;
      this.told.set(page, count);
      this.send(page, data);
    }
  }

  close(): void {
    this.closed = true;
    clearTimeout(this.timer);
    this.timer = undefined;
    this.told.clear();
  }
}
