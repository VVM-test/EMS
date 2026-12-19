/**
 * Exam Security Monitor: coordinates SneakOutTracker, DevTools shortcuts,
 * docked-DevTools window dimension heuristics, and copy/save/print blocking.
 */

import { CONFIG } from '../core/config.js';
import { setSession } from '../core/storage-adapter.js';
import { detectOperatingSystem } from './os-gate.js';
import { ShortcutBlocker } from './shortcut-blocker.js';
import { SneakOutTracker } from './sneak-out-tracker.js';
import { collectInvestigationData } from './network-telemetry.js';
import { buildSecurityAlertEmbed } from '../discord/security-embed.js';
import { sendDiscordPayload } from '../discord/transport.js';

export class ExamSecurityMonitor {
  constructor({
    session,
    initialSneakOutCount = 0,
    initialSneakOutLog = [],
    onSneakOutUpdate,
    onMaxSneakOuts,
    onDevToolsTriggered
  }) {
    this.session = session;
    this.onDevToolsTriggered = onDevToolsTriggered;
    this.active = false;
    this.devtoolsTriggered = false;
    this.devToolsTimer = null;
    this.shortcutBlocker = new ShortcutBlocker({ onDevToolsShortcut: (reason) => this._triggerDevToolsViolation(reason) });

    this.tracker = new SneakOutTracker({
      initialCount: initialSneakOutCount,
      initialLog: initialSneakOutLog,
      onUpdate: onSneakOutUpdate,
      onMaxReached: onMaxSneakOuts
    });

    this._handleVisibilityChange = this._handleVisibilityChange.bind(this);
    this._handleWindowBlur = this._handleWindowBlur.bind(this);
    this._handleWindowFocus = this._handleWindowFocus.bind(this);
    this._handlePageHide = this._handlePageHide.bind(this);
    this._handleKeyDown = this._handleKeyDown.bind(this);
    this._handleBlockEvent = this._handleBlockEvent.bind(this);
    this._checkDevToolsDimensions = this._checkDevToolsDimensions.bind(this);
  }

  get sneakOutCount() {
    return this.tracker.sneakOutCount;
  }

  getSneakOutLog() {
    return this.tracker.getLog();
  }

  start() {
    if (this.active) return;
    this.active = true;

    document.addEventListener('visibilitychange', this._handleVisibilityChange);
    window.addEventListener('blur', this._handleWindowBlur);
    window.addEventListener('focus', this._handleWindowFocus);
    window.addEventListener('pagehide', this._handlePageHide);
    this.shortcutBlocker.start();
    document.addEventListener('contextmenu', this._handleBlockEvent, true);
    document.addEventListener('copy', this._handleBlockEvent, true);
    document.addEventListener('cut', this._handleBlockEvent, true);

    this.devToolsTimer = window.setInterval(
      this._checkDevToolsDimensions,
      CONFIG.DEVTOOLS_CHECK_INTERVAL_MS
    );
  }

  stop() {
    this.active = false;
    document.removeEventListener('visibilitychange', this._handleVisibilityChange);
    window.removeEventListener('blur', this._handleWindowBlur);
    window.removeEventListener('focus', this._handleWindowFocus);
    window.removeEventListener('pagehide', this._handlePageHide);
    this.shortcutBlocker.stop();
    document.removeEventListener('contextmenu', this._handleBlockEvent, true);
    document.removeEventListener('copy', this._handleBlockEvent, true);
    document.removeEventListener('cut', this._handleBlockEvent, true);

    if (this.devToolsTimer) {
      clearInterval(this.devToolsTimer);
      this.devToolsTimer = null;
    this.shortcutBlocker = new ShortcutBlocker({ onDevToolsShortcut: (reason) => this._triggerDevToolsViolation(reason) });
    }
  }

  _handleVisibilityChange() {
    if (!this.active || this.devtoolsTriggered) return;
    if (document.hidden) this.tracker.recordLeave('visibilitychange');
    else this.tracker.recordReturn();
  }

  _handleWindowBlur() {
    if (!this.active || this.devtoolsTriggered) return;
    this.tracker.recordLeave('window.blur');
  }

  _handleWindowFocus() {
    if (!this.active || this.devtoolsTriggered) return;
    if (!document.hidden) this.tracker.recordReturn();
  }

  _handlePageHide() {
    if (!this.active || this.devtoolsTriggered) return;
    this.tracker.recordLeave('pagehide');
  }

  _handleBlockEvent(e) {
    if (this.active) e.preventDefault();
  }

  _handleKeyDown(e) {
    if (!this.active) return;
    const key = e.key ? e.key.toUpperCase() : '';
    const ctrlOrMeta = e.ctrlKey || e.metaKey;

    const isF12 = e.key === 'F12' || e.keyCode === 123;
    const isInspectShortcut = ctrlOrMeta && e.shiftKey && ['I', 'J', 'C'].includes(key);
    const isMacInspectShortcut = e.metaKey && e.altKey && ['I', 'J', 'C'].includes(key);
    const isViewSource = ctrlOrMeta && key === 'U';
    const isSaveOrPrint = ctrlOrMeta && ['S', 'P'].includes(key);

    if (isSaveOrPrint) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }

    if (isF12 || isInspectShortcut || isMacInspectShortcut || isViewSource) {
      e.preventDefault();
      e.stopPropagation();
      this._triggerDevToolsViolation(`Blocked Shortcut (${key || 'F12'})`);
    }
  }

  _checkDevToolsDimensions() {
    if (!this.active || this.devtoolsTriggered) return;
    if (detectOperatingSystem().osName !== 'Linux') return;

    const widthDiff = Math.abs(window.outerWidth - window.innerWidth);
    const heightDiff = Math.abs(window.outerHeight - window.innerHeight);

    if (
      widthDiff > CONFIG.DEVTOOLS_DIMENSION_THRESHOLD ||
      heightDiff > CONFIG.DEVTOOLS_DIMENSION_THRESHOLD
    ) {
      this._triggerDevToolsViolation(
        `Window Dimension Heuristic (dW=${widthDiff}px, dH=${heightDiff}px)`
      );
    }
  }

  async _triggerDevToolsViolation(triggerReason) {
    if (this.devtoolsTriggered) return;
    this.devtoolsTriggered = true;
    this.stop();

    if (typeof this.onDevToolsTriggered === 'function') {
      this.onDevToolsTriggered(triggerReason);
    }

    const investigationData = await collectInvestigationData();
    const log = this.getSneakOutLog();

    setSession('last_violation_meta', {
      reason: 'devtools',
      trigger: triggerReason,
      timestamp: new Date().toISOString(),
      rollNumber: this.session?.rollNumber || 'Unknown',
      studentName: this.session?.studentName || 'Unknown'
    });

    const webhookUrl = this.session?.test?.webhookUrl;
    if (webhookUrl) {
      const embed = buildSecurityAlertEmbed({
        testTitle: this.session?.test?.title,
        studentName: this.session?.studentName,
        rollNumber: this.session?.rollNumber,
        violationReason: triggerReason,
        sneakOutCount: this.sneakOutCount,
        sneakOutLog: log,
        investigationData
      });
      await sendDiscordPayload(webhookUrl, embed, { queueOnFail: true, type: 'security' });
    }

    const params = new URLSearchParams({ reason: 'devtools', trigger: triggerReason });
    window.location.replace(`./warning.html?${params.toString()}`);
  }
}
