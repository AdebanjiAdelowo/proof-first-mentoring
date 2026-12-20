# Proof-First Mentoring

A paid one-to-one technical project-review offer, a form for enquiries or registering interest, and a private applications inbox.

- `public/`: the offer, privacy notice, styles and form script
- `api/apply.js`: validates and stores forms, applies per-IP rate limits, and sends email notifications/receipts when configured
- `api/applications.js`: the private page at `/applications`: status per entry (New, Replied, Interested, Scheduled, Client, Closed), search, filters, pages, CSV download of the current filter, and delete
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
| `CRON_SECRET` | Secret bearer token for the daily retention endpoint. Vercel Cron sends it automatically once it is set |
| `SITE_URL` | Optional. Base address used for the inbox link in owner emails; defaults to `https://proof-first-mentoring.vercel.app` |
| `SEND_RECEIPTS` | Set to `false` to email only the owner. Use this until `EMAIL_FROM` is on a domain verified in Resend: Resend’s test sender (`onboarding@resend.dev`) can only deliver to the Resend account’s own address |
| `RATE_LIMIT_SECRET` | Key for hashing source IP addresses. Falls back to `ADMIN_PASSWORD` if unset; set its own value so changing the password does not reset limits |
| `RESEND_API_KEY` | Resend API key for email delivery |
| `NOTIFICATION_EMAIL` | Address that receives new enquiries |
| `EMAIL_FROM` | Verified sender address/domain in Resend, e.g. `Proof-First Mentoring <hello@your-verified-domain>` |

Email is best-effort: a form is saved even if Resend is down or slow (each call gives up after 8 seconds). A form sent twice is stored and emailed once. The applicant is told a confirmation is on its way only when Resend returned a message id. Failures are logged by type, never with names or addresses. Do not put secrets in source control.

## Publishing

Live at https://proof-first-mentoring.vercel.app (Vercel project `proof-first-mentoring`, Frankfurt). Answers are stored in the Neon database `proof-first-mentoring-db`.

```bash
vercel deploy --prod
```

Vercel runs `/api/cleanup` daily at 03:00 UTC. Configure `CRON_SECRET` in Vercel so only the scheduled job can invoke it. The private applications page stays closed until `ADMIN_PASSWORD` is set to at least 16 characters.

## Abuse prevention and retention

- The form accepts up to five submissions per source IP per hour, and 60 an hour in total. Only a keyed HMAC-SHA-256 of the IP is stored for rate limiting, never the address itself.
- A honeypot catches simple automated submissions. Add Vercel Firewall rules if traffic patterns require stronger edge protection.
- Application records are deleted after 12 months. Rate-limit hashes are deleted after two days.
- Email delivery requires the Resend variables above and a verified sender domain. Confirm both the owner notification and applicant receipt arrive before promoting the form.

The Bricolage Grotesque font is under the SIL Open Font License (`public/fonts/LICENSE.txt`).
