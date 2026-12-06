// keepalive.js — رد Gemini المغلّف: يبقي الاتصال حياً حتى ما تقطعه حافة Cloudflare بعد 100 ثانية (524)

/**
 * رد فوري بحالة 200 يبقى مفتوحاً: مسافة كل 15 ثانية (JSON يتجاهل المسافات) ثم غلاف فيه الرد الحقيقي:
 * {"__mv":1,"status":…,"retryAfter":…,"body":…}. المتصفح (api.js) يفك الغلاف فيرجع نفس الحالة والجسم.
 */
export function keepAlive(ctx, job, done = () => {}, beatMs = 15_000) {
  const { readable, writable } = new TransformStream();
  const w = writable.getWriter();
  const enc = new TextEncoder();
  let open = true;
  const beat = setInterval(() => { if (open) w.write(enc.encode(' ')).catch(() => { open = false; }); }, beatMs);
  const work = (async () => {
    let up;
    try { up = await job; } catch { up = new Response(JSON.stringify({ error: { code: 502, message: 'upstream failed' } }), { status: 502 }); }
    try { done(up); } catch {}
    const text = await up.text().catch(() => '');
    let body;
    try { body = JSON.parse(text); } catch { body = { raw: text.slice(0, 300) }; }
    const ra = parseFloat(up.headers.get('retry-after'));
    clearInterval(beat);
    if (!open) return;
    await w.write(enc.encode(JSON.stringify({ __mv: 1, status: up.status, retryAfter: Number.isFinite(ra) ? ra : null, body }))).catch(() => {});
    await w.close().catch(() => {});
  })();
  ctx.waitUntil(work);
  return new Response(readable, { status: 200, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store, no-transform', 'x-mv-wrapped': '1' } });
}
