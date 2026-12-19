import { neon } from '@neondatabase/serverless';

export const KEEP = '12 months';
let query, ready;

/** Tests and the local server pass their own Postgres here. */
export function useDatabase(fn) { query = fn; ready = undefined; }

async function sql(text, params = []) {
  if (!query) {
    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');
    const remote = neon(process.env.DATABASE_URL);
    query = (t, p) => remote.query(t, p);
  }
  ready ??= query(`CREATE TABLE IF NOT EXISTS applications (
    id uuid PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT now(), kind text NOT NULL,
    name text NOT NULL, email text NOT NULL, topics text[] NOT NULL, other text NOT NULL,
    level text, format text, hours text, goal text NOT NULL, link text)`, []).then(() =>
    query('CREATE TABLE IF NOT EXISTS application_rate_limits (ip_hash text PRIMARY KEY, window_start timestamptz NOT NULL, count integer NOT NULL)', [])
  ).catch(e => { ready = undefined; throw e; });
  await ready;
  return query(text, params);
}
const purge = () => sql(`DELETE FROM applications WHERE created_at < now() - interval '${KEEP}'`);
export async function purgeExpired() {
  await purge();
  await sql("DELETE FROM application_rate_limits WHERE window_start < now() - interval '2 days'");
}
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
export async function add(v) {
  await purge();
  // The id comes from the page, so pressing send twice stores one row.
  await sql(`INSERT INTO applications (id,kind,name,email,topics,other,level,format,hours,goal,link)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT (id) DO NOTHING`,
    [v.id, v.kind, v.name, v.email, v.topics, v.other, v.level, v.format, v.hours, v.goal, v.link]);
}
export async function list() { await purge(); return sql('SELECT * FROM applications ORDER BY created_at DESC'); }
export async function remove(id) { await sql('DELETE FROM applications WHERE id = $1', [id]); }
