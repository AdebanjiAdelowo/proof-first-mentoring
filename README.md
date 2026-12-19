# Proof-First Mentoring

A paid one-to-one technical project-review offer, a form for enquiries or registering interest, and a private applications inbox.

- `public/`: the offer, privacy notice, styles and form script
- `api/apply.js`: validates and stores forms, applies per-IP rate limits, and sends email notifications/receipts when configured
- `api/applications.js`: the private page at `/applications`, with CSV download and delete
- `api/cleanup.js`: authenticated scheduled retention cleanup
- `lib/fields.js`: form choices and validation rules

## Run locally

Needs Node 22 or later.

```bash
npm install
ADMIN_PASSWORD=choose-a-long-test-password npm run dev
npm test
```

Open `http://localhost:8770` and `http://localhost:8770/applications`. Local answers are kept in `.data/`, which Git ignores.

## Production environment variables

Set these in the Vercel project before enabling the related functionality:

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Neon Postgres connection string |
| `ADMIN_PASSWORD` | Private applications inbox password; at least 16 characters |
| `CRON_SECRET` | Secret bearer token for the daily retention endpoint |
| `RESEND_API_KEY` | Resend API key for email delivery |
| `NOTIFICATION_EMAIL` | Address that receives new enquiries |
| `EMAIL_FROM` | Verified sender address/domain in Resend, e.g. `Proof-First Mentoring <hello@your-verified-domain>` |

Email notifications are deliberately best-effort: form submissions remain saved even if an email provider is unavailable. The endpoint logs delivery failures. Do not put secrets in source control.

## Publishing

Live at https://proof-first-mentoring.vercel.app (Vercel project `proof-first-mentoring`, Frankfurt). Answers are stored in the Neon database `proof-first-mentoring-db`.

```bash
vercel deploy --prod
```

Vercel runs `/api/cleanup` daily at 03:00 UTC. Configure `CRON_SECRET` in Vercel so only the scheduled job can invoke it. The private applications page stays closed until `ADMIN_PASSWORD` is set to at least 16 characters.

## Abuse prevention and retention

- The form accepts up to five submissions per source IP per hour. Only a SHA-256 hash is stored for rate limiting; raw IP addresses are not written to the applications table.
- A honeypot catches simple automated submissions. Add Vercel Firewall rules if traffic patterns require stronger edge protection.
- Application records are deleted after 12 months. Rate-limit hashes are deleted after two days.
- Email delivery requires the Resend variables above and a verified sender domain. Confirm both the owner notification and applicant receipt arrive before promoting the form.

The Bricolage Grotesque font is under the SIL Open Font License (`public/fonts/LICENSE.txt`).
