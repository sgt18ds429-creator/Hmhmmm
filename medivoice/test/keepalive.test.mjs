// رد Gemini المغلّف: الخادم يرد فوراً ويبقي الاتصال حياً بمسافات (حتى ما تقطعه حافة Cloudflare بـ 524 بعد 100 ثانية)،
// والمتصفح يفك الغلاف فيرجع نفس الحالة والجسم كأن الرد جاء مباشرة.
import test from 'node:test';
import assert from 'node:assert/strict';
import { keepAlive } from '../src/keepalive.js';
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
