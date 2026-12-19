/**
 * Timestamped Sneak-Out Tracker for tab/app switching during active exams.
 */

import { CONFIG } from '../core/config.js';

export class SneakOutTracker {
  constructor({ initialCount = 0, initialLog = [], onUpdate, onMaxReached }) {
    this.sneakOutCount = initialCount;
    this.sneakOutLog = Array.isArray(initialLog) ? [...initialLog] : [];
    this.openEntry = null;
    this.lastLeaveMs = 0;
    this.onUpdate = onUpdate;
    this.onMaxReached = onMaxReached;
  }

  recordLeave(source) {
    const nowMs = Date.now();
    if (this.openEntry || nowMs - this.lastLeaveMs < 600) return;

    this.lastLeaveMs = nowMs;
    this.sneakOutCount += 1;

    const nowDate = new Date(nowMs);
    this.openEntry = {
      index: this.sneakOutCount,
      source,
      leftAtMs: nowMs,
      leftAt: nowDate.toISOString(),
      leftLocal: nowDate.toLocaleTimeString([], { hour12: false })
    };

    if (typeof this.onUpdate === 'function') {
      this.onUpdate({
        count: this.sneakOutCount,
        max: CONFIG.MAX_SNEAK_OUTS,
        log: this.getLog(),
        justLeft: true
      });
    }

    if (this.sneakOutCount >= CONFIG.MAX_SNEAK_OUTS && typeof this.onMaxReached === 'function') {
      this.onMaxReached(this.getLog());
    }
  }

  recordReturn() {
    if (!this.openEntry) return;
    const nowMs = Date.now();
    const nowDate = new Date(nowMs);
    const durationSeconds = Math.max(1, Math.round((nowMs - this.openEntry.leftAtMs) / 1000));

    const closedEntry = {
      ...this.openEntry,
      returnedAt: nowDate.toISOString(),
      returnedLocal: nowDate.toLocaleTimeString([], { hour12: false }),
      durationSeconds
    };
    this.sneakOutLog.push(closedEntry);
    this.openEntry = null;

    if (typeof this.onUpdate === 'function') {
      this.onUpdate({
        count: this.sneakOutCount,
        max: CONFIG.MAX_SNEAK_OUTS,
        log: this.getLog(),
        justLeft: false,
        lastEntry: closedEntry
      });
    }
  }

  getLog() {
    if (this.openEntry) return [...this.sneakOutLog, { ...this.openEntry }];
    return [...this.sneakOutLog];
  }
}
