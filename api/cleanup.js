import { purgeExpired } from '../lib/db.js';

export async function GET(request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return Response.json({ message: 'Not found' }, { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }
  try {
    await purgeExpired();
    return Response.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('Scheduled retention cleanup failed:', error.code || error.name);
    return Response.json({ message: 'Cleanup failed' }, { status: 500, headers: { 'Cache-Control': 'no-store' } });
  }
}
