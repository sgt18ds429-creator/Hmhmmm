// محاضرات محفوظة بقاعدة أحدث (نسخة سابقة من الموقع رفعت نسخة IndexedDB إلى 2): تظهر كلها بعد التحديث ولا يضيع شيء،
// وحتى لو كانت النسخة على الجهاز أعلى من نسخة الموقع (3). وملزمة جديدة تنحفظ بنفس القاعدة.
//   ADMIN_PW=... node test/dbversion.e2e.mjs
import { launch, BASE } from './browser.mjs';
import assert from 'node:assert/strict';

const J = { 'x-mv': '1', 'content-type': 'application/json' };
const login = await fetch(`${BASE}/api/admin/login`, { method: 'POST', headers: J, body: JSON.stringify({ password: process.env.ADMIN_PW }) });
const adm = (login.headers.get('set-cookie') || '').split(';')[0];
const code = (await (await fetch(`${BASE}/api/admin/codes`, { method: 'POST', headers: { ...J, cookie: adm }, body: JSON.stringify({ label: 'اختبار قاعدة المحاضرات' }) })).json()).created[0];

const seed = async ([version, title]) => {
  await new Promise((r) => { const d = indexedDB.deleteDatabase('medivoice'); d.onsuccess = d.onerror = d.onblocked = () => r(); });
  const db = await new Promise((resolve, reject) => {
    const req = indexedDB.open('medivoice', version);
    req.onupgradeneeded = () => { for (const s of ['lectures', 'index', 'parts', 'kv']) req.result.createObjectStore(s, s === 'lectures' || s === 'index' ? { keyPath: 'id' } : undefined); };
    req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error);
  });
  const doc = { id: `old-${version}`, createdAt: Date.now() - 86400e3, meta: { mode: 'notes', title, subject: 'التشريح' }, lang: 'ar', duration: 1800, blocks: [{ id: 'b1', t: 'h', level: 2, text: 'المقدمة' }, { id: 'b2', t: 'p', text: 'نص محاضرة قديمة محفوظة.' }], terms: [], stats: { words: 4 } };
  await new Promise((resolve, reject) => {
    const t = db.transaction(['lectures', 'index'], 'readwrite');
    t.objectStore('lectures').put(doc);
    t.objectStore('index').put({ id: doc.id, createdAt: doc.createdAt, updatedAt: Date.now(), title, subject: 'التشريح', lecturer: '', duration: 1800, words: 4, figures: 0, terms: 0, mode: 'notes' });
    t.oncomplete = resolve; t.onerror = () => reject(t.error);
  });
  db.close();
};

const { browser, page } = await launch();
// كود اختبار بلا مفاتيح: الجلسة تقول مربوط حتى تظهر الرئيسية (لا طلبات نماذج بهذا الاختبار)
await page.route(/\/api\/(session|activate)/, async (route) => {
  const res = await route.fetch();
  const j = await res.json().catch(() => null);
  if (j?.keys) j.keys.gemini = { linked: true, hint: 'AIza…test', count: 1 };
  await route.fulfill(j ? { response: res, json: j } : { response: res });
});
try {
  await page.goto(`${BASE}/`);
  await page.waitForSelector('#lock.in', { timeout: 30000 });
  await page.evaluate(seed, [2, 'محاضرة من النسخة السابقة']);
  await page.locator('#code').focus();
  await page.keyboard.type(code.replace(/^MV-/, '').replace('-', ''));
  await page.locator('#lock-btn').click();
  await page.waitForSelector('#app .view', { timeout: 30000 });
  if (process.env.DEBUG) {
    await page.waitForTimeout(3000);
    console.log('DBG', await page.evaluate(async () => { const r = await new Promise((res) => { const q = indexedDB.open('medivoice'); q.onsuccess = () => { res({ v: q.result.version, stores: [...q.result.objectStoreNames] }); q.result.close(); }; q.onerror = () => res(String(q.error)); }); let list; try { list = await (await import('/app/db.js')).listLectures(); } catch (e) { list = String(e); } return { r, list, html: document.querySelector('#app')?.innerText.slice(0, 300) }; }));
  }
  await page.waitForSelector('.lec', { timeout: 30000 });
  assert.match(await page.locator('.lec').first().textContent(), /محاضرة من النسخة السابقة/);
  await page.locator('.lec').first().click();
  await page.waitForSelector('.paper', { timeout: 20000 });
  assert.match(await page.locator('.paper').textContent(), /نص محاضرة قديمة محفوظة/);
  console.log('✔ قاعدة بنسخة 2 (النسخة السابقة): المحاضرة ظاهرة وتنفتح');

  // نسخة أعلى من نسخة الموقع: تنفتح كما هي، والحفظ يشتغل
  await page.goto(`${BASE}/`);
  await page.waitForSelector('#app .view', { timeout: 30000 });
  await page.evaluate(seed, [3, 'محاضرة بقاعدة أحدث']);
  await page.reload();
  await page.waitForSelector('.lec', { timeout: 30000 });
  assert.match(await page.locator('.lec').first().textContent(), /محاضرة بقاعدة أحدث/);
  const saved = await page.evaluate(async () => {
    const db = await import('/app/db.js');
    await db.saveLecture({ id: 'new-1', createdAt: Date.now(), meta: { mode: 'notes', title: 'جديدة' }, blocks: [{ id: 'x', t: 'p', text: 'نص' }], terms: [], stats: { words: 1 } });
    return (await db.listLectures()).map((l) => l.title);
  });
  assert.deepEqual(saved.sort(), ['جديدة', 'محاضرة بقاعدة أحدث'].sort());
  console.log('✔ قاعدة بنسخة أعلى (3): المحاضرات ظاهرة والحفظ الجديد يشتغل');
} finally {
  await browser.close();
  await fetch(`${BASE}/api/admin/codes/${encodeURIComponent(code)}`, { method: 'DELETE', headers: { ...J, cookie: adm } }).catch(() => {});
}
