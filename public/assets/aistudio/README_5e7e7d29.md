# Velammal Vidyalaya Mangadu (VVMG) — Enterprise Exam Portal

> **Developed by:** Indian Software Development Association  
> **Prepared for:** Velammal Vidyalaya Mangadu (VVMG)

A zero-dependency, offline-resilient, mobile-first online assessment portal built with semantic HTML5, modular CSS3, and single-responsibility ES6 modules (`type="module"`), ready for **GitHub Pages**.

---

## Modular 47-File Architecture

Every responsibility lives in its own small file so you can edit any feature independently:

- **Root Pages & Data (8):** `index.html`, `auth.html`, `warning.html`, `sw.js`, `data.csv`, `README.md`
- **Styles (`css/` — 8):** `tokens.css`, `animations.css`, `base.css`, `layout.css`, `exam.css`, `results.css`, `auth.css`, `warning.css`
- **Core (`js/core/` — 6):** `config.js`, `storage-adapter.js`, `attempt-lock.js`, `progress-store.js`, `session-store.js`, `sound-fx.js`
- **Crypto & CSV (`js/crypto/` — 4):** `encoding.js`, `hashing.js`, `cipher.js`, `csv-parser.js`
- **Test Parsers (`js/parser/` — 4):** `test-id.js`, `questions-parser.js`, `answers-parser.js`, `payload-builder.js`
- **Security & Telemetry (`js/security/` — 5):** `os-gate.js`, `device-telemetry.js`, `network-telemetry.js`, `sneak-out-tracker.js`, `exam-monitor.js`
- **Discord Reporting (`js/discord/` — 4):** `alert-queue.js`, `submission-embed.js`, `security-embed.js`, `transport.js`
- **Exam Engine (`js/exam/` — 4):** `palette.js`, `timer.js`, `grader.js`, `results-renderer.js`
- **Page Controllers (`js/pages/` — 4):** `auth-page.js`, `warning-page.js`, `teacher-page.js`, `main-page.js`

---

## Quick Start & GitHub Pages Deployment

1. Push all files and folders (`css/`, `js/`, and root files) to your GitHub repository `main` branch.
2. Enable **Settings → Pages → Deploy from a branch (`main` / root)**.
3. Test immediately on Android or Linux with demo student Roll `101` / Password `pass101`, or open `index.html?teacher=1` (passcode `1234`) to configure your Discord Webhook and generate `data.csv`.

---

## Where the test lives

`questions.txt` and `answers.txt` are **not** in this repo. They are hosted in the
`VVM-test/DB-en` repo (published at https://vvm-test.github.io/DB-en/) and fetched fresh each
time a student logs in. Teachers only need write access to `DB-en` to change a test.
This repo holds the portal code and the student roster `data.csv` (roll number, name, password hash).
