import { published } from '../lib/db.js';

// Public: the feedback the owner chose to publish, first name and text only.
export async function GET() {
  try {
    return Response.json({ quotes: await published() }, { headers: { 'Cache-Control': 'public, max-age=0, s-maxage=60' } });
  } catch (error) {
    console.error('Reading published feedback failed:', error.code || error.name);
    return Response.json({ quotes: [] }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
