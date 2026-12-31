// تنزيل نفس الملزمة مرة ثانية (حتى بعد إعادة فتح الموقع) يطلع من الجهاز بلا طلب للخادم، فما يُحسب من الحد اليومي؛
// وبعد تعديل الملزمة ينطلب ملف جديد. خادم الـ PDF وهمي هنا.
//   BASE=... ADMIN_PW=... node test/pdfcache.e2e.mjs
import assert from 'node:assert/strict';
import { launch, BASE } from './browser.mjs';
const J = { 'x-mv': '1', 'content-type': 'application/json' };
const login = await fetch(`${BASE}/api/admin/login`, { method: 'POST', headers: J, body: JSON.stringify({ password: process.env.ADMIN_PW }) });
const adm = (login.headers.get('set-cookie') || '').split(';')[0];
const { created } = await (await fetch(`${BASE}/api/admin/codes`, { method: 'POST', headers: { ...J, cookie: adm }, body: JSON.stringify({ label: 'pdfcache' }) })).json();
const act = await fetch(`${BASE}/api/activate`, { method: 'POST', headers: J, body: JSON.stringify({ code: created[0], fp: { os: 'Android', scr: '390x844@2' } }) });
const cookie = (act.headers.get('set-cookie') || '').split(';')[0];
const { browser, context, page } = await launch({ mobile: true });
await page.route(/\/api\/session/, async (route) => { const res = await route.fetch(); const j = await res.json().catch(() => null); if (j?.keys) j.keys.gemini = { linked: true, hint: 'x', count: 1 }; await route.fulfill(j ? { response: res, json: j } : { response: res }); });
let hits = 0, limited = false;
await page.route(/\/api\/pdf/, (r) => { hits++; return limited ? r.fulfill({ status: 429, json: { error: 'pdf_limit' } }) : r.fulfill({ status: 200, contentType: 'application/pdf', body: '%PDF-1.4 test' }); });
await context.addCookies([{ name: cookie.split('=')[0], value: cookie.split('=')[1], domain: new URL(BASE).hostname, path: '/' }]);
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
const doc = { id: 'pc-1', createdAt: Date.now(), lang: 'ar', duration: 600, meta: { title: 'مقدمة في علم الأحياء', mode: 'notes', bilingual: false }, blocks: [{ id: 'a', t: 'h', level: 2, text: 'مقدمة' }, { id: 'b', t: 'p', text: 'علم الأحياء [[Biology]] يدرس الكائنات الحية.' }], mindmap: { title: 'x', branches: [] }, terms: [], stats: { words: 10 } };
const save = (d) => page.evaluate(async (x) => { const db = await import('/app/db.js'); await db.saveLecture(x); }, d);
const openDoc = async () => { await page.goto(BASE + '/'); await page.waitForSelector('.lec', { timeout: 20000 }); await page.locator('.lec').first().click(); await page.waitForSelector('.paper', { timeout: 20000 }); };
const press = async () => { await page.locator('.docbar-actions .btn', { hasText: 'PDF' }).first().click(); };
const ready = async () => { await page.locator('.sheet.open a[download]').waitFor({ timeout: 30000 }); await page.keyboard.press('Escape'); await page.waitForTimeout(600); };
await page.goto(BASE + '/'); await page.waitForSelector('.view', { timeout: 20000 }); await save(doc);
await openDoc(); await press(); await ready(); assert.equal(hits, 1);
await press(); await ready(); assert.equal(hits, 1, 'نفس الملزمة: من الجهاز');
limited = true; // وصل الحد اليومي
await openDoc(); await press(); await ready(); assert.equal(hits, 1, 'بعد إعادة الفتح وحتى مع الحد: تنزل من الجهاز');
await save({ ...doc, blocks: [...doc.blocks, { id: 'c', t: 'p', text: 'فقرة جديدة.' }] });
await openDoc(); await press(); await page.locator('.sheet.open', { hasText: 'حد اليوم' }).waitFor({ timeout: 30000 }); assert.equal(hits, 2, 'ملزمة معدلة: ملف جديد');
console.log('✔ نفس الملزمة تنزل من الجهاز بلا حد، والمعدلة تطلب ملفاً جديداً');
await browser.close();
await fetch(`${BASE}/api/admin/codes/${created[0]}`, { method: 'DELETE', headers: { ...J, cookie: adm } });
