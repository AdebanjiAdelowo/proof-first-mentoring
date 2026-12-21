import { neon } from '@neondatabase/serverless';

export const KEEP = '12 months';
export const STATUSES = { new: 'New', replied: 'Replied', interested: 'Interested', scheduled: 'Scheduled', client: 'Client', closed: 'Closed' };
export const PAGE_SIZE = 25;
let query, ready;

/** Tests and the local server pass their own Postgres here. */
export function useDatabase(fn) { query = fn; ready = undefined; }

// One statement per call: Neon's HTTP driver does not run several at once.
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS applications (
    id uuid PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT now(), kind text NOT NULL,
    name text NOT NULL, email text NOT NULL, topics text[] NOT NULL, other text NOT NULL,
    level text, format text, hours text, goal text NOT NULL, link text)`,
  'CREATE TABLE IF NOT EXISTS application_rate_limits (ip_hash text PRIMARY KEY, window_start timestamptz NOT NULL, count integer NOT NULL)',
  // Added after launch; rows stored before it start as "new".
  "ALTER TABLE applications ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'new'",
  // Feedback after a review: whether the person allowed a quote.
  'ALTER TABLE applications ADD COLUMN IF NOT EXISTS quote boolean NOT NULL DEFAULT false',
  // When the owner published this feedback on the site; empty means not shown.
  'ALTER TABLE applications ADD COLUMN IF NOT EXISTS published_at timestamptz',
];

async function sql(text, params = []) {
  if (!query) {
    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');
    const remote = neon(process.env.DATABASE_URL);
    query = (t, p) => remote.query(t, p);
  }
  ready ??= SCHEMA.reduce((done, statement) => done.then(() => query(statement, [])), Promise.resolve())
    .catch(e => { ready = undefined; throw e; });
  await ready;
  return query(text, params);
}
const purge = () => sql(`DELETE FROM applications WHERE created_at < now() - interval '${KEEP}'`);
export async function purgeExpired() {
  await purge();
  await sql("DELETE FROM application_rate_limits WHERE window_start < now() - interval '2 days'");
}
/** Counts a submission from one (hashed) source in the current hour. True while under the limit. */
export async function allowSubmission(ipHash, limit = 5) {
  const rows = await sql(`INSERT INTO application_rate_limits (ip_hash, window_start, count)
    VALUES ($1, date_trunc('hour', now()), 1)
    ON CONFLICT (ip_hash) DO UPDATE SET
      count = CASE WHEN application_rate_limits.window_start < date_trunc('hour', now()) THEN 1 ELSE application_rate_limits.count + 1 END,
      window_start = date_trunc('hour', now())
    RETURNING count`, [ipHash]);
  return rows[0].count <= limit;
}

export async function recentCount() {
  return (await sql(`SELECT count(*)::int AS n FROM applications WHERE created_at > now() - interval '1 hour'`))[0].n;
}
/** Stores a form. Returns false when this id was already stored (the same form sent twice). */
export async function add(v) {
  await purge();
  // The id comes from the page, so pressing send twice stores one row.
  const rows = await sql(`INSERT INTO applications (id,kind,name,email,topics,other,level,format,hours,goal,link,status,quote)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) ON CONFLICT (id) DO NOTHING RETURNING id`,
    [v.id, v.kind, v.name, v.email, v.topics, v.other, v.level, v.format, v.hours, v.goal, v.link, v.kind === 'interest' ? 'interested' : 'new', !!v.quote]);
  return rows.length === 1;
}
const LIKE_SPECIAL = new Set(['%', '_', String.fromCharCode(92)]);
/** Newest first, filtered. Without a page number it returns every match, for the CSV. */
export async function list({ status = '', kind = '', q = '', page } = {}) {
  await purge();
  const where = [], params = [];
  if (Object.hasOwn(STATUSES, status)) { params.push(status); where.push(`status = $${params.length}`); }
  if (['apply', 'interest', 'feedback'].includes(kind)) { params.push(kind); where.push(`kind = $${params.length}`); }
  if (q) {
    const escaped = [...q].map(c => LIKE_SPECIAL.has(c) ? String.fromCharCode(92) + c : c).join('');
    params.push('%' + escaped + '%');
    const n = params.length;
    where.push(`(name ILIKE $${n} OR email ILIKE $${n} OR goal ILIKE $${n} OR other ILIKE $${n})`);
  }
  let text = `SELECT a.*, count(*) OVER ()::int AS total, ${IS_CLIENT} AS is_client FROM applications a${where.length ? ' WHERE ' + where.join(' AND ') : ''} ORDER BY created_at DESC, id`;
  if (page) { params.push(PAGE_SIZE, (page - 1) * PAGE_SIZE); text += ` LIMIT $${params.length - 1} OFFSET $${params.length}`; }
  return sql(text, params);
}
export async function counts() {
  return Object.fromEntries((await sql('SELECT status, count(*)::int AS n FROM applications GROUP BY status')).map(r => [r.status, r.n]));
}
export async function setStatus(id, status) {
  if (!Object.hasOwn(STATUSES, status)) throw new Error('Unknown status');
  await sql('UPDATE applications SET status = $2 WHERE id = $1', [id, status]);
}
/** True when this email address also sent an enquiry that the owner marked as Client. */
const IS_CLIENT = `EXISTS (SELECT 1 FROM applications c WHERE c.kind = 'apply' AND c.status = 'client' AND lower(c.email) = lower(a.email))`;
/**
 * Shows feedback on the site. Only feedback whose sender allowed a quote, and whose email
 * belongs to an enquiry marked Client, can be published. Returns false when that is not met.
 */
export async function publish(id) {
  const rows = await sql(`UPDATE applications a SET published_at = now()
    WHERE a.id = $1 AND a.kind = 'feedback' AND a.quote AND ${IS_CLIENT} RETURNING a.id`, [id]);
  return rows.length === 1;
}
export async function unpublish(id) { await sql('UPDATE applications SET published_at = NULL WHERE id = $1', [id]); }
/** What the public page shows: the first name and the feedback text, nothing else. */
export async function published() {
  await purge();
  const rows = await sql(`SELECT name, goal FROM applications
    WHERE kind = 'feedback' AND quote AND published_at IS NOT NULL ORDER BY published_at DESC LIMIT 12`);
  return rows.map(r => ({ name: r.name.trim().split(/\s+/)[0], text: r.goal }));
}
export async function remove(id) { await sql('DELETE FROM applications WHERE id = $1', [id]); }
