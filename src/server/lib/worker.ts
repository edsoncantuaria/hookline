import type { Db } from "../db/database.js";
import { claimNextDelivery, processDelivery, recoverStaleLeases, type HttpSender } from "./delivery.js";
import type { Clock } from "./retry.js";
import type { DnsLookup } from "./ssrf.js";
import { DEFAULT_RETRY_POLICY, type RetryPolicy } from "./retry.js";
import type { Mailer } from "./mailer.js";

export interface WorkerOptions {
  db: Db;
  clock: Clock;
  pollMs: number;
  batch: number;
  allowPrivateNetworks: boolean;
  lookup?: DnsLookup;
  sender?: HttpSender;
  mailer?: Mailer;
  policy?: RetryPolicy;
  random?: () => number;
}

export class DeliveryWorker {
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private opts: WorkerOptions;

  constructor(opts: WorkerOptions) {
    this.opts = opts;
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.tick();
    }, this.opts.pollMs);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async tick(): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    let processed = 0;
    try {
      recoverStaleLeases(this.opts.db, this.opts.clock.now());
      for (let i = 0; i < this.opts.batch; i++) {
        const claimed = claimNextDelivery(this.opts.db, this.opts.clock.now());
        if (!claimed) break;
        await processDelivery(claimed.id, {
          db: this.opts.db,
          clock: this.opts.clock,
          policy: this.opts.policy ?? DEFAULT_RETRY_POLICY,
          lookup: this.opts.lookup,
          sender: this.opts.sender,
          mailer: this.opts.mailer,
          allowPrivateNetworks: this.opts.allowPrivateNetworks,
          random: this.opts.random,
        });
        processed++;
      }
    } finally {
      this.running = false;
    }
    return processed;
  }
}
