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

/**
 * رد Gemini المتدفق (streamGenerateContent?alt=sse) ← نفس رد generateContent العادي.
 * الطلب العادي ما يرجع أي شي لحد ما يخلص الجواب كله، والطلب الطويل (أكثر من 100 ثانية) كانت تقطعه
 * Cloudflare بين خادمنا وGoogle بخطأ 524. المتدفق يبدأ يرجع فوراً، فما ينقطع، ونجمعه هنا قطعة قطعة.
 */
export async function sseToJson(up, limits) {
  const text = limits ? await readAlive(up, limits) : await up.text();
  const out = {};
  const parts = [];
  let cand = null, seen = 0;
  for (const line of text.split('\n')) {
    if (!line.startsWith('data:')) continue;
    let o;
    try { o = JSON.parse(line.slice(5)); } catch { continue; }
    seen++;
    if (o.error) {
      const code = Number(o.error.code) || 503;
      return new Response(JSON.stringify({ error: o.error }), { status: code >= 400 && code < 600 ? code : 503, headers: { 'content-type': 'application/json' } });
    }
    if (o.promptFeedback) out.promptFeedback = o.promptFeedback;
    if (o.usageMetadata) out.usageMetadata = o.usageMetadata;
    if (o.modelVersion) out.modelVersion = o.modelVersion;
    const c = o.candidates?.[0];
    if (!c) continue;
    cand ||= {};
    for (const p of c.content?.parts || []) {
      const last = parts[parts.length - 1];
      // نص يكمّل اللي قبله (نفس النوع: تفكير أو جواب) يُلصق به؛ غيره (صورة، توقيع تفكير) قطعة مستقلة
      if (typeof p.text === 'string' && last && typeof last.text === 'string' && !!last.thought === !!p.thought && !last.thoughtSignature && Object.keys(p).every((k) => k === 'text' || k === 'thought' || k === 'thoughtSignature')) {
        last.text += p.text;
        if (p.thoughtSignature) last.thoughtSignature = p.thoughtSignature;
      } else parts.push({ ...p });
    }
    if (c.content?.role) cand.role = c.content.role;
    for (const k of ['finishReason', 'finishMessage', 'safetyRatings', 'citationMetadata', 'groundingMetadata']) if (c[k] !== undefined) cand[k] = c[k];
  }
  // ما وصل ولا حدث (انقطع التدفق أو صيغة غير متوقعة): خطأ مؤقت يعيده المتصفح، لا رد فارغ يُحسب «جواب»
  if (!seen) return new Response(JSON.stringify({ error: { code: 502, message: 'empty stream' } }), { status: 502, headers: { 'content-type': 'application/json' } });
  if (cand) {
    const { role = 'model', ...rest } = cand;
    out.candidates = [{ content: { role, parts }, ...rest, index: 0 }];
  }
  return new Response(JSON.stringify(out), { status: 200, headers: { 'content-type': 'application/json' } });
}

/** Google ساكت: ما بدأ يرد أو وقف بنص الرد. المتصفح يعامله كنموذج عالق (524): يتركه ويجرّب غيره */
export class HungError extends Error { constructor() { super('upstream hung'); this.name = 'HungError'; } }

/** ينتظر وعداً لحد ms ثم يرمي HungError وينادي onHung (لإلغاء الطلب نفسه) */
export function within(promise, ms, onHung = () => {}) {
  let t;
  const limit = new Promise((_, reject) => { t = setTimeout(() => { reject(new HungError()); try { onHung(); } catch {} }, Math.max(0, ms)); });
  return Promise.race([promise, limit]).finally(() => clearTimeout(t));
}

/**
 * يقرأ الرد المتدفق كاملاً ما دام يتحرك: firstMs لأول قطعة، و idleMs بين قطعة والثانية. رد طويل يتحرك ما ينقطع،
 * والعالق ينكشف بسرعة بدل ما ينتظره الطالب للمهلة الكلية (400 ثانية).
 */
export async function readAlive(up, { firstMs, idleMs, abort = () => {} }) {
  if (!up.body) return '';
  const reader = up.body.getReader();
  const dec = new TextDecoder();
  let text = '', first = true;
  for (;;) {
    const { done, value } = await within(reader.read(), first ? firstMs : idleMs, abort);
    if (done) return text + dec.decode();
    text += dec.decode(value, { stream: true });
    first = false;
  }
}
