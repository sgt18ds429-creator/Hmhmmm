// رد Gemini المغلّف: الخادم يرد فوراً ويبقي الاتصال حياً بمسافات (حتى ما تقطعه حافة Cloudflare بـ 524 بعد 100 ثانية)،
// والمتصفح يفك الغلاف فيرجع نفس الحالة والجسم كأن الرد جاء مباشرة.
import test from 'node:test';
import assert from 'node:assert/strict';
import { keepAlive, sseToJson, within } from '../src/keepalive.js';
import { makeIO } from '../public/app/api.js';

const ctx = () => { const jobs = []; return { jobs, waitUntil: (p) => jobs.push(p) }; };
const later = (ms, v) => new Promise((r) => setTimeout(() => r(v), ms));

test('الخادم: رد فوري 200 ثم مسافات ثم الغلاف بالحالة الحقيقية', async () => {
  const c = ctx();
  let settled = null;
  const up = new Response(JSON.stringify({ error: { message: 'busy' } }), { status: 503, headers: { 'retry-after': '7' } });
  const res = keepAlive(c, later(120, up), (u) => { settled = u.status; }, 30);
  assert.equal(res.status, 200, 'الحالة ترجع فوراً قبل ما يجهز Google');
  assert.equal(res.headers.get('x-mv-wrapped'), '1');
  const text = await res.text();
  assert.match(text, /^ +\{/, 'مسافات حياة قبل الغلاف');
  const env = JSON.parse(text);
  assert.deepEqual(env, { __mv: 1, status: 503, retryAfter: 7, body: { error: { message: 'busy' } } });
  assert.equal(settled, 503, 'حساب الثواني يتسوى بعد الرد الحقيقي');
  await Promise.all(c.jobs);
});

test('الخادم: فشل الطلب نفسه يرجع 502 داخل الغلاف (ما يعلق الاتصال)', async () => {
  const res = keepAlive(ctx(), Promise.reject(new Error('x')), () => {}, 1000);
  assert.equal(JSON.parse(await res.text()).status, 502);
});

test('المتصفح: يفك الغلاف، ويعامل الرد المقطوع قبل الغلاف كانقطاع شبكة (يُعاد)', async () => {
  const orig = globalThis.fetch;
  const sent = [];
  try {
    const okBody = { candidates: [{ content: { parts: [{ text: 'hi' }] } }] };
    globalThis.fetch = async (url, init) => { sent.push(init.headers); return keepAlive(ctx(), later(20, new Response(JSON.stringify(okBody), { status: 200 })), () => {}, 5); };
    const io = makeIO();
    let r = await io.gemini('m', { contents: [] });
    assert.equal(sent[0]['x-mv-wrap'], '1', 'المتصفح يطلب الرد المغلّف');
    assert.deepEqual(r, { ok: true, status: 200, data: okBody, retryAfter: null });

    globalThis.fetch = async () => keepAlive(ctx(), later(5, new Response('{"error":{"code":429}}', { status: 429, headers: { 'retry-after': '12' } })), () => {}, 1000);
    r = await io.gemini('m', { contents: [] });
    assert.deepEqual(r, { ok: false, status: 429, data: { error: { code: 429 } }, retryAfter: 12 });

    globalThis.fetch = async () => new Response('   ', { status: 200, headers: { 'x-mv-wrapped': '1' } });
    r = await io.gemini('m', { contents: [] });
    assert.equal(r.ok, false);
    assert.equal(r.status, 0, 'انقطع قبل الغلاف: يُعامل كانقطاع شبكة');

    globalThis.fetch = async () => new Response('{"candidates":[]}', { status: 200 }); // خادم قديم بلا غلاف
    r = await io.gemini('m', { contents: [] });
    assert.deepEqual(r.data, { candidates: [] });
  } finally {
    globalThis.fetch = orig;
  }
});

test('رد Google المتدفق يتجمع لنفس الرد العادي (النص، التفكير منفصل، سبب التوقف، العدّاد)', async () => {
  const ev = (o) => `data: ${JSON.stringify(o)}\r\n\r\n`;
  const body = ev({ candidates: [{ content: { role: 'model', parts: [{ text: 'تفكير ', thought: true }] } }] })
    + ev({ candidates: [{ content: { role: 'model', parts: [{ text: '## عنوان\n' }] } }] })
    + ev({ candidates: [{ content: { role: 'model', parts: [{ text: 'فقرة [[term]]' }] } }] })
    + ev({ candidates: [{ content: { role: 'model', parts: [{ text: ' تكملة' }] }, finishReason: 'MAX_TOKENS' }], usageMetadata: { totalTokenCount: 9 }, modelVersion: 'm' });
  const r = await sseToJson(new Response(body));
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), {
    candidates: [{ content: { role: 'model', parts: [{ text: 'تفكير ', thought: true }, { text: '## عنوان\nفقرة [[term]] تكملة' }] }, finishReason: 'MAX_TOKENS', index: 0 }],
    usageMetadata: { totalTokenCount: 9 }, modelVersion: 'm',
  });
  // خطأ وسط التدفق: يرجع بحالته
  const bad = await sseToJson(new Response(ev({ candidates: [{ content: { parts: [{ text: 'x' }] } }] }) + ev({ error: { code: 503, message: 'overloaded' } })));
  assert.equal(bad.status, 503);
  // طلب محجوب: بلا candidates مثل الرد العادي
  const blocked = await (await sseToJson(new Response(ev({ promptFeedback: { blockReason: 'SAFETY' } })))).json();
  assert.deepEqual(blocked, { promptFeedback: { blockReason: 'SAFETY' } });
});

test('Google ساكت: ينكشف بسرعة (أول قطعة، وبنص الرد) ويُلغى الطلب، والرد الطويل اللي يتحرك ما ينقطع', async () => {
  const enc = new TextEncoder();
  const ev = (t) => enc.encode(`data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: t }] } }] })}\n\n`);
  const stream = (gaps, end = true) => new Response(new ReadableStream({ async start(c) { for (const g of gaps) { await later(g); try { c.enqueue(ev('x')); } catch { return; } } if (end) c.close(); } }));
  let aborted = 0;
  const lim = { firstMs: 80, idleMs: 60, abort: () => { aborted++; } };
  await assert.rejects(sseToJson(stream([], false), lim), { name: 'HungError' });
  await assert.rejects(sseToJson(stream([5, 5], false), lim), { name: 'HungError' });
  assert.equal(aborted, 2);
  // المجموع أطول من الحدين، بس كل قطعة توصل بوقتها
  const r = await (await sseToJson(stream(Array(10).fill(25)), lim)).json();
  assert.equal(r.candidates[0].content.parts[0].text, 'x'.repeat(10));
  await assert.rejects(within(new Promise(() => {}), 20), { name: 'HungError' });
});
