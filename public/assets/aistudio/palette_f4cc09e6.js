/**
 * Question Palette state manager and interactive grid renderer.
 * Supports filter tabs: all | unanswered | marked.
 */

export class QuestionPalette {
  constructor(questions, onSelectQuestion) {
    this.questions = questions;
    this.onSelectQuestion = onSelectQuestion;
    this.currentIndex = 0;
    this.answers = new Map();
    this.markedForReview = new Set();
    this.filter = 'all';
    this.containers = [];
  }

  attachContainers(containerElements) {
    this.containers = containerElements.filter(Boolean);
    for (const container of this.containers) {
      container.querySelectorAll('[data-palette-filter]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.setFilter(btn.dataset.paletteFilter || 'all');
        });
      });
    }
    this.render();
  }

  setFilter(mode) {
    if (mode === 'unanswered' || mode === 'marked' || mode === 'all') {
      this.filter = mode;
      this.render();
    }
  }

  setCurrentIndex(index) {
    if (index >= 0 && index < this.questions.length) {
      this.currentIndex = index;
      this.render();
    }
  }

  setAnswer(questionNumber, value) {
    const cleaned = typeof value === 'string' ? value.trim() : value;
    if (cleaned) this.answers.set(questionNumber, cleaned);
    else this.answers.delete(questionNumber);
    this.render();
  }

  getAnswer(questionNumber) {
    return this.answers.get(questionNumber) || null;
  }

  toggleMarkForReview(questionNumber) {
    if (this.markedForReview.has(questionNumber)) {
      this.markedForReview.delete(questionNumber);
    } else {
      this.markedForReview.add(questionNumber);
    }
    this.render();
    return this.markedForReview.has(questionNumber);
  }

  isMarked(questionNumber) {
    return this.markedForReview.has(questionNumber);
  }

  getStatus(index) {
    const q = this.questions[index];
    if (!q) return 'unanswered';
    const isCurrent = index === this.currentIndex;
    const isAnswered = this.answers.has(q.number);
    const isMarked = this.markedForReview.has(q.number);

    if (isCurrent) return 'current';
    if (isMarked && isAnswered) return 'marked-answered';
    if (isMarked) return 'marked';
    if (isAnswered) return 'answered';
    return 'unanswered';
  }

  getCounts() {
    let answered = 0;
    let marked = 0;
    let unanswered = 0;
    for (const q of this.questions) {
      if (this.answers.has(q.number)) answered += 1;
      else unanswered += 1;
      if (this.markedForReview.has(q.number)) marked += 1;
    }
    return { answered, marked, unanswered, total: this.questions.length };
  }

  getAllAnswersObject() {
    const obj = {};
    for (const q of this.questions) {
      obj[q.number] = this.answers.get(q.number) || null;
    }
    return obj;
  }

  render() {
    const counts = this.getCounts();
    for (const container of this.containers) {
      const gridEl = container.querySelector('[data-palette-grid]');
      const summaryEl = container.querySelector('[data-palette-summary]');
      if (summaryEl) {
        summaryEl.textContent = `${counts.answered}/${counts.total} Answered • ${counts.marked} Marked`;
      }

      container.querySelectorAll('[data-palette-filter]').forEach((btn) => {
        const active = (btn.dataset.paletteFilter || 'all') === this.filter;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      });

      if (!gridEl) continue;
      gridEl.innerHTML = '';

      let renderedCount = 0;
      this.questions.forEach((q, idx) => {
        const isAnswered = this.answers.has(q.number);
        const isMarked = this.markedForReview.has(q.number);

        if (this.filter === 'unanswered' && isAnswered) return;
        if (this.filter === 'marked' && !isMarked) return;

        renderedCount += 1;
        const status = this.getStatus(idx);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `palette-tile status-${status}`;
        btn.textContent = String(q.number);
        btn.setAttribute('aria-label', `Question ${q.number} (${status})`);
        btn.addEventListener('click', () => {
          this.setCurrentIndex(idx);
          if (typeof this.onSelectQuestion === 'function') {
            this.onSelectQuestion(idx);
          }
        });
        gridEl.appendChild(btn);
      });

      if (renderedCount === 0) {
        const emptyEl = document.createElement('div');
        emptyEl.className = 'palette-empty';
        emptyEl.textContent =
          this.filter === 'unanswered'
            ? 'All questions answered!'
            : 'No questions marked for review.';
        gridEl.appendChild(emptyEl);
      }
    }
  }
}
