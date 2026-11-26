export type Mode = "reading" | "landscape";

/** Reading position belongs to reading, never to fire interactions. */
export class Experience {
  mode: Mode = "reading";
  readingScroll = 0;
  heldLog: number | null = null;

  enterLandscape(scroll: number): void {
    this.readingScroll = scroll;
    this.mode = "landscape";
  }

  returnToReading(): number {
    this.mode = "reading";
    this.heldLog = null;
    return this.readingScroll;
  }

  pickUp(log: number): boolean {
    if (this.mode !== "landscape" || this.heldLog !== null) return false;
    this.heldLog = log;
    return true;
  }

  release(): number | null {
    const log = this.heldLog;
    this.heldLog = null;
    return log;
  }
}
