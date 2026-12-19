/**
 * Keyboard shortcut, context-menu, copy, cut, save, and print blocker.
 */

export class ShortcutBlocker {
  constructor({ onDevToolsShortcut }) {
    this.onDevToolsShortcut = onDevToolsShortcut;
    this.active = false;
    this._onKeyDown = this._onKeyDown.bind(this);
    this._onBlock = this._onBlock.bind(this);
  }

  start() {
    if (this.active) return;
    this.active = true;
    document.addEventListener('keydown', this._onKeyDown, true);
    document.addEventListener('contextmenu', this._onBlock, true);
    document.addEventListener('copy', this._onBlock, true);
    document.addEventListener('cut', this._onBlock, true);
  }

  stop() {
    this.active = false;
    document.removeEventListener('keydown', this._onKeyDown, true);
    document.removeEventListener('contextmenu', this._onBlock, true);
    document.removeEventListener('copy', this._onBlock, true);
    document.removeEventListener('cut', this._onBlock, true);
  }

  _onBlock(e) {
    if (this.active) e.preventDefault();
  }

  _onKeyDown(e) {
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
      if (typeof this.onDevToolsShortcut === 'function') {
        this.onDevToolsShortcut(`Blocked Shortcut (${key || 'F12'})`);
      }
    }
  }
}
