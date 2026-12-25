import type { NextRequest } from 'next/server';

/** Same-origin doorway to the backend, so the strict refresh cookie works and no cross-origin access is opened. */
const API = process.env.FEMME_API_URL ?? 'http://127.0.0.1:4000';
const FORWARD = ['authorization', 'content-type', 'cookie', 'idempotency-key', 'user-agent'];
const RETURN = ['content-type', 'retry-after', 'x-femme-demonstration'];

async function proxy(request: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params;
  if (path.some((part) => part === '..' || part === '.')) return new Response(null, { status: 404 });
  const headers = new Headers();
  for (const name of FORWARD) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const body = ['GET', 'HEAD'].includes(request.method) ? undefined : await request.arrayBuffer();
  let response: Response;
  try {
    response = await fetch(`${API}/${path.map(encodeURIComponent).join('/')}${request.nextUrl.search}`, { method: request.method, headers, body, redirect: 'manual', cache: 'no-store' });
  } catch {
    return Response.json({ message: 'FEMME can’t be reached right now. Try again in a moment.' }, { status: 502 });
  }
  const out = new Headers({ 'cache-control': 'no-store' });
  for (const name of RETURN) {
    const value = response.headers.get(name);
    if (value) out.set(name, value);
  }
  // The backend scopes its refresh cookie to /auth; here it lives under /api/auth.
  for (const cookie of response.headers.getSetCookie()) out.append('set-cookie', cookie.replace(/Path=\/auth/i, 'Path=/api/auth'));
  return new Response([204, 304].includes(response.status) ? null : response.body, { status: response.status, headers: out });
}

export { proxy as GET, proxy as POST, proxy as PUT, proxy as PATCH, proxy as DELETE };
