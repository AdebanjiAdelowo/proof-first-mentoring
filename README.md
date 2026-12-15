# Proof-First Mentoring

A project mentoring page with a form for enquiries or registering interest, and a private page for reading the messages.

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

## Publishing

Live at https://proof-first-mentoring.vercel.app (Vercel project `proof-first-mentoring`, Frankfurt). Answers are stored in the Neon database `proof-first-mentoring-db` on the free plan, connected to the live site only.

```bash
vercel deploy --prod
```

`/applications` stays closed until `ADMIN_PASSWORD` in Vercel is at least 16 characters. Publish again after changing it.

## Limits

- No email is sent when a form arrives. Check `/applications`.
- The form accepts 60 submissions an hour in total. A hidden field stops simple bots. Turn on Vercel Firewall rate limiting if spam becomes a problem.
- Answers older than 12 months are deleted the next time the form or `/applications` is used.

The Bricolage Grotesque font is under the SIL Open Font License (`public/fonts/LICENSE.txt`).
