# VVM Enterprise LMS

Production Student and Administrator frontend for **Velammal Vidyalaya Mangadu (VVMG)**, connected to the deployed single-file Google Apps Script backend (`Code.gs`).

## Architecture

- **Frontend**: React 19, TypeScript, Vite (`base: './'`), Tailwind CSS v4, Recharts. Builds a static `dist/` bundle compatible with GitHub Pages.
- **Backend**: Deployed Google Apps Script Web App (`POST` with `Content-Type: text/plain;charset=utf-8` to avoid CORS preflight, `GET ?action=ping` for connectivity checks).
- **Test Repository (`VVM-test/DB-en`)**: Holds strictly `questions.txt` and `answers.txt` published atomically by the backend.
- **Security**: Zero GitHub PATs, Discord webhooks, admin passwords, or student credential CSVs exist in this frontend repository.

## Configuration

Public non-secret environment variables are listed in `.env.example`:

- `VITE_GAS_API_URL` — Deployed Google Apps Script Web App `/exec` URL.
- `VITE_PAGES_BASE_URL` — Public read-only fallback base URL for `DB-en`.

## Local Development

```bash
npm install
npm run dev
```

## Production Build (GitHub Pages)

```bash
npm run build
```

Push to `main` to deploy via `.github/workflows/deploy.yml`.

## One-Time Backend Initialization Checklist

Before users can sign in, run these functions inside the Google Apps Script editor in order:

1. `setupInfrastructure()` — generates `PEPPER`, creates Drive folder `VVM-LMS`, and creates the Results/Audit spreadsheet ledger.
2. Add Script Properties `INIT_SUPERADMIN_USERNAME`, `INIT_SUPERADMIN_PASSWORD`, `INIT_ADMIN1_USERNAME`, `INIT_ADMIN1_PASSWORD`, `INIT_ADMIN2_USERNAME`, `INIT_ADMIN2_PASSWORD`, then run `initializeSystem()` (these properties are deleted automatically after creation).
3. Add Script Properties `GITHUB_TOKEN`, `DISCORD_SUBMISSION_WEBHOOK`, `DISCORD_SECURITY_WEBHOOK`, `DISCORD_SYSTEM_WEBHOOK`.
4. Run `installTriggers()` — schedules the 5-minute scheduler/notification queue tick and daily 02:00 IST backup.
5. Verify with `testGitHubConnection()` and `testDiscordConnection()`.
