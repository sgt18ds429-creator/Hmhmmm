// نت ضعيف: تحميل المحرك (pipeline.js) فشل أول مرة. كان الفشل ينحفظ فكل تحويل بعده يفشل لحد تحديث الصفحة.
//   BASE=... ADMIN_PW=... node test/engineload.e2e.mjs
import assert from 'node:assert/strict';
import { launch, BASE } from './browser.mjs';

const J = { 'x-mv': '1', 'content-type': 'application/json' };
const login = await fetch(`${BASE}/api/admin/login`, { method: 'POST', headers: J, body: JSON.stringify({ password: process.env.ADMIN_PW }) });
const adm = (login.headers.get('set-cookie') || '').split(';')[0];
const { created } = await (await fetch(`${BASE}/api/admin/codes`, { method: 'POST', headers: { ...J, cookie: adm }, body: JSON.stringify({ label: 'engineload' }) })).json();
const act = await fetch(`${BASE}/api/activate`, { method: 'POST', headers: J, body: JSON.stringify({ code: created[0], fp: { os: 'Android', scr: '390x844@2' } }) });
const cookie = (act.headers.get('set-cookie') || '').split(';')[0];
const { browser, context, page } = await launch({ mobile: true });
await context.addCookies([{ name: cookie.split('=')[0], value: cookie.split('=')[1], domain: new URL(BASE).hostname, path: '/' }]);
let failed = 0, ok = 0;
// كل طلبات المحرك تفشل لحد ما نسمح (مثل نت انقطع وقت فتح الموقع)
let block = true;
await page.route(/\/app\/pipeline\.js/, (r) => { if (block) { failed++; return r.abort('internetdisconnected'); } ok++; return r.continue(); });
await page.goto(BASE + '/');
await page.waitForSelector('.view', { timeout: 20000 });
const first = await page.evaluate(async () => { const m = await import(document.querySelector('script[src*="/app/main.js"]')?.src?.replace('main.js', 'run.js') || '/app/run.js'); try { await m.loadEngine(); return 'ok'; } catch { return 'fail'; } }).catch((e) => 'err ' + e.message);
console.log('أثناء الانقطاع:', first, `(${failed} محاولة)`);
block = false;
const second = await page.evaluate(async () => {
  const src = [...performance.getEntriesByType('resource')].map((e) => e.name).find((n) => /\/app\/run\.js/.test(n));
  const m = await import(src);
  const e = await m.loadEngine();
  return typeof e.runLecture === 'function' ? 'ok' : 'missing';
});
assert.equal(second, 'ok', 'بعد رجوع النت المحرك يتحمّل بدون تحديث الصفحة');
assert.ok(ok >= 1);
console.log(`✔ المحرك تحمّل بعد رجوع النت بدون تحديث الصفحة (فشل ${failed} مرات قبلها)`);
await browser.close();
await fetch(`${BASE}/api/admin/codes/${created[0]}`, { method: 'DELETE', headers: { ...J, cookie: adm } });
