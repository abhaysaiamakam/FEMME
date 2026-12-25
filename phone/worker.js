// FEMME's permanent address. Paste this into a Cloudflare Worker that has a VPC service binding named WEB.
// It passes every request to the FEMME website on your laptop, through your own tunnel, and keeps nothing.
export default {
  async fetch(request, env) {
    const { pathname, search } = new URL(request.url);
    const headers = new Headers(request.headers);
    headers.delete('host');
    const body = ['GET', 'HEAD'].includes(request.method) ? undefined : request.body;
    try {
      const answer = await env.WEB.fetch(`http://web${pathname}${search}`, { method: request.method, headers, body, redirect: 'manual' });
      const out = new Response(answer.body, answer);
      out.headers.set('x-robots-tag', 'noindex, nofollow');
      return out;
    } catch {
      return Response.json({ message: 'FEMME is not running on the laptop right now.' }, { status: 503, headers: { 'cache-control': 'no-store' } });
    }
  },
};
