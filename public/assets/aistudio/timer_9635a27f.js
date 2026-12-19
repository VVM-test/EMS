/**
 * Whole-test countdown timer and MM:SS formatting helper.
 */

export function formatMMSS(totalSeconds) {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export class ExamTimer {
  constructor({ totalMinutes, startedAtMs, timerEl, onExpire }) {
    this.totalSeconds = totalMinutes * 60;
    this.startedAtMs = startedAtMs || Date.now();
    this.timerEl = timerEl;
    this.onExpire = onExpire;
    this.intervalId = null;
  }

  getRemainingSeconds() {
    const elapsed = Math.floor((Date.now() - this.startedAtMs) / 1000);
    return Math.max(0, this.totalSeconds - elapsed);
  }

  getElapsedSeconds() {
    return Math.max(1, Math.min(this.totalSeconds, Math.round((Date.now() - this.startedAtMs) / 1000)));
  }

  updateDisplay() {
    const remaining = this.getRemainingSeconds();
    if (!this.timerEl) return remaining;
    this.timerEl.textContent = formatMMSS(remaining);
    this.timerEl.classList.remove('timer-warn', 'timer-danger');
    if (remaining <= 60) {
      this.timerEl.classList.add('timer-danger');
    } else if (remaining <= 300) {
      this.timerEl.classList.add('timer-warn');
    }
    return remaining;
  }

  start() {
    const remaining = this.updateDisplay();
    if (remaining <= 0) {
      if (typeof this.onExpire === 'function') this.onExpire();
      return;
    }
    this.intervalId = window.setInterval(() => {
      const rem = this.updateDisplay();
      if (rem <= 0) {
        this.stop();
        if (typeof this.onExpire === 'function') this.onExpire();
      }
    }, 1000);
  }

  stop() {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
  }
}
