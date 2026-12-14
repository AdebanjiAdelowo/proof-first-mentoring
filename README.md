# Proof-First Mentoring

An advert for mentoring with a form for applying or registering interest, and a private page for reading the answers.

- `public/`: the advert, privacy notice, styles and form script
- `api/apply.js`: checks and stores a form
- `api/applications.js`: the private page at `/applications`, with CSV download and delete
- `lib/fields.js`: the form's choices and limits. Change `public/index.html` to match; a test compares them.

## Run it here

Needs Node 22 or later.

```bash
npm install
```
```bash
ADMIN_PASSWORD=choose-a-long-test-password npm run dev
```

Open `http://localhost:8770` and `http://localhost:8770/applications`. Any user name works. Local answers are kept in `.data/`, which Git ignores.

```bash
npm test
```

## Before publishing

**Status: not published. No database or hosting project exists yet.**

1. Create the Vercel project and add a Neon Postgres database in Frankfurt (`fra1`, where the site also runs), which sets `DATABASE_URL`.
2. Add `ADMIN_PASSWORD` in Vercel yourself, as a secret of at least 16 random characters. `/applications` stays closed until it is set.
3. Confirm the wording on price, dates, results and what happens after applying.
4. Send a test form on the live site, read it at `/applications`, then delete it.

## Limits

- No email is sent when a form arrives. Check `/applications`.
- The form accepts 60 submissions an hour in total. A hidden field stops simple bots. Turn on Vercel Firewall rate limiting if spam becomes a problem.
- Answers older than 12 months are deleted the next time the form or `/applications` is used.

The Bricolage Grotesque font is under the SIL Open Font License (`public/fonts/LICENSE.txt`).
