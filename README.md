# VVM Enterprise LMS

Pure static Student and Administrator frontend for **Velammal Vidyalaya Mangadu (VVMG)**, connected directly to the deployed single-file Google Apps Script backend (`Code.gs`).

No TypeScript, bundler, build step, or `npm install` is required.

## Architecture

- **Frontend**: Native HTML5, CSS3 (`styles.css`), and browser ES Modules (`js/`). Designed to deploy straight from a GitHub branch via GitHub Pages.
- **Backend**: Deployed Google Apps Script Web App (`POST` with `Content-Type: text/plain;charset=utf-8` to avoid CORS preflight, `GET ?action=ping` for connectivity checks).
- **Test Repository (`VVM-test/DB-en`)**: Holds strictly `questions.txt` and `answers.txt` published atomically by the backend.
- **Security**: Zero GitHub PATs, Discord webhooks, admin passwords, or student credential CSVs exist in this frontend repository.

## Configuration

Public non-secret settings live in `js/config.js`:

- `GAS_API_URL` — Deployed Google Apps Script Web App `/exec` URL.
- `DEFAULT_PAGES_BASE_URL` — Public read-only fallback base URL for `DB-en`.

## Local Preview

Because the site uses native ES modules (`<script type="module">`), serve the repository root over HTTP:

```bash
python3 -m http.server 8000
```

Then open `http://localhost:8000`.

## GitHub Pages Deployment (From Branch)

1. Push this repository to GitHub (e.g., branch `main`).
2. In GitHub: **Settings → Pages → Build and deployment → Source: Deploy from a branch**.
3. Select branch `main` and folder `/ (root)`, then click **Save**.

The `.nojekyll` file at the repository root ensures all static assets serve cleanly without Jekyll processing.

## One-Time Backend Initialization Checklist

Before users can sign in, run these functions inside the Google Apps Script editor in order:

1. `setupInfrastructure()` — generates `PEPPER`, creates Drive folder `VVM-LMS`, and creates the Results/Audit spreadsheet ledger.
2. Add Script Properties `INIT_SUPERADMIN_USERNAME`, `INIT_SUPERADMIN_PASSWORD`, `INIT_ADMIN1_USERNAME`, `INIT_ADMIN1_PASSWORD`, `INIT_ADMIN2_USERNAME`, `INIT_ADMIN2_PASSWORD`, then run `initializeSystem()` (these properties are deleted automatically after creation).
3. Add Script Properties `GITHUB_TOKEN`, `DISCORD_SUBMISSION_WEBHOOK`, `DISCORD_SECURITY_WEBHOOK`, `DISCORD_SYSTEM_WEBHOOK`.
4. Run `installTriggers()` — schedules the 5-minute scheduler/notification queue tick and daily 02:00 IST backup.
5. Verify with `testGitHubConnection()` and `testDiscordConnection()`.
