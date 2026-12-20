// The existing push service exposes only its public VAPID key on GET.
export async function GET() {
  try {
    const response = await fetch('https://opurnota-bd.vercel.app/api/push', { cache: 'no-store' });
    if (!response.ok) throw new Error('Push key unavailable');
    const { publicKey } = await response.json() as { publicKey?: unknown };
    if (typeof publicKey !== 'string' || !publicKey) throw new Error('Push key unavailable');
    return Response.json({ publicKey }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return Response.json({ error: 'Push unavailable' }, { status: 503 });
  }
}
