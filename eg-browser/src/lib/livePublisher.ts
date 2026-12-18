import { LiveError, type Room, writeRoom } from "./liveApi";
import type { LiveView } from "./liveView";

const checkInInterval = 5 * 60 * 1000;

// Serialize writes, retaining just the latest view during a drag or slow request.
// A late PUT must finish before End can delete its new revision.
export class Publisher {
  private last: string;
  private latest: LiveView | null = null;
  private timer?: ReturnType<typeof setTimeout>;
  private checkTimer?: ReturnType<typeof setTimeout>;
  private pending?: Promise<void>;
  private stopping = false;
  private delay = 600;

  constructor(
    readonly room: Room,
    initial: LiveView,
    private report: (message: string) => void,
    private onExpired: () => void,
  ) {
    this.last = JSON.stringify(initial);
    this.scheduleCheckIn();
  }

  offer(view: LiveView | null) {
    if (this.stopping) return;
    this.latest = view;
    this.schedule();
  }

  private schedule() {
    if (this.stopping || this.pending || this.timer || !this.latest) return;
    if (JSON.stringify(this.latest) === this.last) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      if (!this.latest || this.stopping || this.pending) return;
      if (JSON.stringify(this.latest) !== this.last) this.send(this.latest);
    }, this.delay);
  }

  // A workshop can stay on one locus for a long time. A check-in contains
  // just the revision, even when a different, private session is on screen.
  private scheduleCheckIn(delay = checkInInterval) {
    clearTimeout(this.checkTimer);
    this.checkTimer = setTimeout(() => {
      if (!this.stopping && !this.pending) this.send("check-in");
    }, delay);
  }

  private send(update: LiveView | "check-in") {
    const sent = update === "check-in" ? null : JSON.stringify(update);
    this.pending = writeRoom(this.room, update)
      .then(() => {
        if (sent !== null) this.last = sent;
        if (this.stopping) return;
        this.delay = 600;
        this.report("");
        this.scheduleCheckIn();
      })
      .catch((error) => {
        if (this.stopping) return;
        if (error instanceof LiveError && error.status === 404) {
          this.stop();
          this.onExpired();
          return;
        }
        // A lost acknowledgement might have committed. Republish the latest
        // view on retry, but never send a snapshot to retry a check-in.
        if (sent !== null) this.last = "";
        this.delay = Math.min(15000, this.delay * 3);
        this.report(error instanceof LiveError ? error.message : "Reconnecting…");
        this.scheduleCheckIn(30000);
      })
      .finally(() => {
        this.pending = undefined;
        this.schedule();
      });
  }

  stop() {
    this.stopping = true;
    clearTimeout(this.timer);
    clearTimeout(this.checkTimer);
    this.latest = null;
  }

  async end() {
    this.stop();
    if (this.pending) await this.pending;
    await writeRoom(this.room);
  }
}
