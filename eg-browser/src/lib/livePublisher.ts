import { LiveError, type Room, writeRoom } from "./liveApi";
import type { LiveView } from "./liveView";

// Serialize writes, retaining just the latest view during a drag or slow request.
// A late PUT must finish before End can delete its new revision.
export class Publisher {
  private last: string;
  private latest: LiveView | null = null;
  private timer?: ReturnType<typeof setTimeout>;
  private pending?: Promise<void>;
  private stopping = false;
  private delay = 600;

  constructor(
    readonly room: Room,
    initial: LiveView,
    private report: (message: string) => void,
  ) {
    this.last = JSON.stringify(initial);
  }

  offer(view: LiveView | null) {
    if (this.stopping) return;
    this.latest = view;
    this.schedule();
  }

  private schedule() {
    if (this.stopping || this.pending || this.timer || !this.latest) return;
    const json = JSON.stringify(this.latest);
    if (json === this.last) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      if (!this.latest || this.stopping) return;
      const view = this.latest;
      const sent = JSON.stringify(view);
      if (sent === this.last) return;
      this.pending = writeRoom(this.room, view)
        .then(() => {
          this.last = sent;
          this.delay = 600;
          if (!this.stopping) this.report("");
        })
        .catch((error) => {
          // A lost acknowledgement might have committed. Republish even if
          // the presenter moved back to the previous coordinate meanwhile.
          this.last = "";
          this.delay = Math.min(15000, this.delay * 3);
          if (!this.stopping) {
            this.report(error instanceof LiveError ? error.message : "Reconnecting…");
          }
        })
        .finally(() => {
          this.pending = undefined;
          this.schedule();
        });
    }, this.delay);
  }

  stop() {
    this.stopping = true;
    clearTimeout(this.timer);
    this.latest = null;
  }

  async end() {
    this.stop();
    if (this.pending) await this.pending;
    await writeRoom(this.room);
  }
}
