// ملزمة انحفظت بلا نسخة ثانية (الترجمة ما كملت لأن المحرك كان مضغوطاً): عند فتحها تنترجم بالخلفية، يظهر زر
// اللغتين بدون إعادة فتح، وتنحفظ. ردود Gemini الوهمية مغلّفة مثل الخادم (مسافات ثم {"__mv":1,…}).
//   BASE=... ADMIN_PW=... node test/altrepair.e2e.mjs
import assert from 'node:assert/strict';
import { launch, BASE } from './browser.mjs';

const J = { 'x-mv': '1', 'content-type': 'application/json' };
const login = await fetch(`${BASE}/api/admin/login`, { method: 'POST', headers: J, body: JSON.stringify({ password: process.env.ADMIN_PW }) });
const adm = (login.headers.get('set-cookie') || '').split(';')[0];
const { created } = await (await fetch(`${BASE}/api/admin/codes`, { method: 'POST', headers: { ...J, cookie: adm }, body: JSON.stringify({ label: 'altrepair' }) })).json();
const act = await fetch(`${BASE}/api/activate`, { method: 'POST', headers: J, body: JSON.stringify({ code: created[0], fp: { os: 'Android', scr: '390x844@2' } }) });
const cookie = (act.headers.get('set-cookie') || '').split(';')[0];

const { browser, context, page } = await launch({ mobile: true });
await page.route(/\/api\/session/, async (route) => {
  const res = await route.fetch();
  const j = await res.json().catch(() => null);
  if (j?.keys) j.keys.gemini = { linked: true, hint: 'AIza…test', count: 1 };
  await route.fulfill(j ? { response: res, json: j } : { response: res });
});
await page.route(/\/api\/models/, (r) => r.fulfill({ json: { groq: [], gemini: [] } }));
let wrapped = 0, translated = 0;
await page.route(/\/api\/gemini/, async (route) => {
  const req = route.request();
  if (req.headers()['x-mv-wrap'] === '1') wrapped++;
  const body = JSON.parse(req.postData());
  const system = body.systemInstruction?.parts?.[0]?.text || '';
  const user = body.contents[0].parts.filter((p) => p.text).map((p) => p.text).join('\n');
  let status = 200, text = null;
  if (/medical translator|مترجم طبي/.test(system)) {
    translated++;
    const src = user.match(/<<<\n([\s\S]*)\n>>>/)[1];
    text = src.split('\n').map((l) => { const m = l.match(/^(#{2,3} |- |\d+\. |> )(.*)$/); return m ? `${m[1]}EN ${m[2]}` : /^\||^\s*$/.test(l) ? l : `EN ${l}`; }).join('\n');
  } else if (/metadata|بيانات ملزمة/.test(system)) text = JSON.stringify({ title: 'EN Pneumothorax', captions: [] });
  else status = 400;
  const up = status === 200 ? { candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }], usageMetadata: {} } : { error: { message: 'unexpected' } };
  await route.fulfill({ status: 200, headers: { 'content-type': 'application/json', 'x-mv-wrapped': '1' }, body: '   ' + JSON.stringify({ __mv: 1, status, retryAfter: null, body: up }) });
});
await context.addCookies([{ name: cookie.split('=')[0], value: cookie.split('=')[1], domain: new URL(BASE).hostname, path: '/' }]);
page.on('pageerror', (e) => console.log('[pageerror]', e.message));

const doc = {
  id: 'alt-1', createdAt: Date.now(), lang: 'ar', duration: 1800,
  meta: { title: 'استرواح الصدر', subject: 'الأشعة', mode: 'notes', images: true },
  blocks: [
    { id: 'a', t: 'h', level: 2, text: 'استرواح الصدر [[pneumothorax]]' },
    { id: 'b', t: 'p', text: 'استرواح الصدر هو دخول الهواء إلى المسافة الجنبية [[pleural space]] ويظهر بالأشعة كخط واضح.' },
    { id: 'c', t: 'ul', items: ['ظهور خط الجنبة الحشوية [[visceral pleural line]]', 'غياب العلامات الرئوية [[lung markings]] خلفه'] },
    { id: 'd', t: 'h', level: 2, text: 'الانصباب الجنبي [[pleural effusion]]' },
    { id: 'e', t: 'p', text: 'الانصباب تجمع سائل في المسافة الجنبية، وأول علامة [[blunting]] للزاوية [[costophrenic angle]].' },
    { id: 'f', t: 'h', level: 2, text: 'أهم النقاط للمراجعة' },
    { id: 'g', t: 'ul', box: true, items: ['[[pneumothorax]] هواء بالمسافة الجنبية ويحتاج تدخل سريع أحياناً', '[[pleural effusion]] سائل يبين كـ [[meniscus sign]] بالصورة'] },
  ],
  mindmap: { title: 'x', branches: [] }, terms: [], stats: { words: 80 },
};
await page.goto(BASE + '/');
await page.waitForSelector('.view', { timeout: 20000 });
await page.evaluate(async (d) => { const db = await import('/app/db.js'); await db.saveLecture(d); }, doc);
await page.goto(BASE + '/');
await page.waitForSelector('.lec', { timeout: 20000 });
await page.locator('.lec').first().click();
await page.waitForSelector('.paper', { timeout: 20000 });
await page.waitForSelector('.lang-seg', { timeout: 30000 });
assert.ok(wrapped > 0 && translated > 0, `الطلبات مغلّفة (${wrapped}) والترجمة انطلبت (${translated})`);
await page.locator('.lang-seg button[data-v="alt"]').click();
const txt = await page.locator('.paper').innerText();
assert.match(txt, /EN استرواح الصدر/);
assert.match(txt, /Key points for review/);
assert.ok(!/could not be translated/.test(txt));
// انحفظت: بعد إعادة الفتح الزر موجود بلا طلب جديد
await page.waitForTimeout(800);
const before = translated;
await page.goto(BASE + '/');
await page.waitForSelector('.lec', { timeout: 20000 });
await page.locator('.lec').first().click();
await page.waitForSelector('.lang-seg', { timeout: 5000 });
await page.waitForTimeout(1500);
assert.equal(translated, before, 'ما انعادت الترجمة');
console.log(`✔ النسخة الثانية كملت بالخلفية (${translated} طلب ترجمة، ${wrapped} طلب مغلّف) وانحفظت، وزر اللغة ظهر بدون إعادة فتح`);
await browser.close();
await fetch(`${BASE}/api/admin/codes/${created[0]}`, { method: 'DELETE', headers: { ...J, cookie: adm } });
