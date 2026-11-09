// اختبار بالمتصفح للخريطة الذهنية بالموقع (ليس من اختبارات node --test). يحتاج wrangler dev بـ wrangler.dev.jsonc:
//   ADMIN_PW=... node test/mindmap.e2e.mjs [shots-dir]
// ملزمة محفوظة بلا خريطة (انعملت قبل الميزة) ← تنفتح ← الخريطة تنرسم بالخلفية (Gemini وهمي) وتنحفظ وتظهر بآخر الملزمة
// بالعربي، وبالنسخة الإنجليزية بالإنجليزي ← فتحة ثانية بلا طلب جديد. ورد فاسد مرتين: الملزمة سليمة وتتوقف المحاولات.
import { launch, BASE } from './browser.mjs';
import path from 'node:path';
import assert from 'node:assert/strict';

const shots = process.argv[2] || '';
const J = { 'x-mv': '1', 'content-type': 'application/json' };
const login = await fetch(`${BASE}/api/admin/login`, { method: 'POST', headers: J, body: JSON.stringify({ password: process.env.ADMIN_PW }) });
assert.equal(login.status, 200, 'دخول لوحة التحكم');
const adm = (login.headers.get('set-cookie') || '').split(';')[0];
const code = (await (await fetch(`${BASE}/api/admin/codes`, { method: 'POST', headers: { ...J, cookie: adm }, body: JSON.stringify({ label: 'اختبار الخريطة' }) })).json()).created[0];

const MAP = {
  root: { en: 'Chest X-ray: reading and key findings', ar: 'قراءة [[chest X-ray]] وأهم الموجودات' },
  branches: [
    { en: 'Projections', ar: 'المساقط', items: [{ en: '[[PA view]] is the standard', ar: 'المسقط [[PA view]] هو المعيار' }, { en: '[[AP view]] magnifies the heart', ar: 'المسقط [[AP view]] يكبّر ظل القلب' }] },
    { en: 'Pleural effusion', ar: 'الانصباب الجنبي', items: [{ en: 'First sign: blunting of the [[costophrenic angle]]', ar: 'أول علامة: طمس [[costophrenic angle]]' }, { en: '[[Meniscus sign]] at 200–300 mL', ar: 'علامة [[meniscus sign]] عند 200–300 مل' }, { en: 'Large effusion shifts the [[mediastinum]]', ar: 'الانصباب الكبير يزيح [[mediastinum]]' }] },
    { en: 'Pneumothorax', ar: 'استرواح الصدر', items: [{ en: 'Thin [[visceral pleural line]]', ar: 'خط رفيع هو [[visceral pleural line]]' }, { en: '[[Tension pneumothorax]] is an emergency', ar: '[[Tension pneumothorax]] حالة طارئة' }] },
    { en: 'Systematic reading', ar: 'القراءة المنهجية', items: [{ en: 'Always compare with previous films', ar: 'المقارنة دائماً مع الصور السابقة' }] },
  ],
};

let n = 0;
const id = () => `b${++n}`;
const lecture = (lid, title) => ({
  id: lid, createdAt: Date.now(), lang: 'ar', duration: 3000,
  meta: { mode: 'notes', title, subject: 'التصوير الشعاعي' },
  blocks: [
    { id: id(), t: 'h', level: 2, text: 'المساقط' },
    { id: id(), t: 'p', text: 'المسقط الخلفي الأمامي [[PA view]] هو المعيار لأن القلب قريب من الكاشف فلا يتكبر، أما [[AP view]] فيُستخدم للمرضى الراقدين ويكبّر ظل القلب.' },
    { id: id(), t: 'p', text: 'لا يُشخَّص تضخم القلب [[cardiomegaly]] على المسقط الأمامي الخلفي، ويُستعمل المسقط الجانبي [[lateral view]] لتحديد مكان الآفة بدقة.' },
    { id: id(), t: 'h', level: 2, text: 'الانصباب الجنبي' },
    { id: id(), t: 'p', text: 'أول علامة على [[pleural effusion]] هي طمس [[costophrenic angle]]، وتظهر علامة [[meniscus sign]] عند تجمع 200 إلى 300 مل.' },
    { id: id(), t: 'p', text: 'الانصباب الكبير يزيح [[mediastinum]] إلى الجهة المقابلة، بينما يسحبه انخماص الرئة [[atelectasis]] نحو الجهة نفسها.' },
    { id: id(), t: 'h', level: 2, text: 'استرواح الصدر' },
    { id: id(), t: 'p', text: 'يظهر [[pneumothorax]] كخط رفيع هو [[visceral pleural line]] مع غياب [[lung markings]] خلفه، و[[tension pneumothorax]] حالة طارئة تحتاج تدخلاً فورياً قبل التصوير.' },
  ],
  alt: { lang: 'en', title: 'Chest X-ray', blocks: [{ id: id(), t: 'h', level: 2, text: 'Projections' }, { id: id(), t: 'p', text: 'The [[PA view]] is the standard projection.' }] },
  terms: [], stats: { words: 120 },
});

const { browser, page } = await launch();
const shot = (name) => (shots ? page.screenshot({ path: path.join(shots, `${name}.png`) }) : null);
await page.route(/\/api\/(session|activate)/, async (route) => {
  const res = await route.fetch();
  const j = await res.json().catch(() => null);
  if (j?.keys) j.keys.gemini = { linked: true, hint: 'AIza…test', count: 1 };
  await route.fulfill(j ? { response: res, json: j } : { response: res });
});
await page.route(/\/api\/models/, (r) => r.fulfill({ json: { groq: [], gemini: [] } }));
let calls = 0;
let reply = MAP;
await page.route(/\/api\/gemini/, async (route) => {
  const body = JSON.parse(route.request().postData());
  const system = body.systemInstruction?.parts?.[0]?.text || '';
  if (!/revision mind maps/.test(system)) return route.fulfill({ status: 400, json: { error: { message: 'unexpected' } } });
  calls++;
  const text = typeof reply === 'string' ? reply : JSON.stringify(reply);
  await route.fulfill({ json: { candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }], usageMetadata: {} } });
});
const open = async (lid) => {
  await page.goto(`${BASE}/`);
  await page.waitForSelector('.lec', { timeout: 20000 });
  await page.locator(`.lec[data-id="${lid}"], .lec`).filter({ hasText: lid === 'mm-1' ? 'محاضرة الخريطة' : 'محاضرة الرد الفاسد' }).first().click();
  await page.waitForSelector('.paper', { timeout: 20000 });
};
const stored = (lid) => page.evaluate(async (x) => { const db = await import('/app/db.js'); return db.getLecture(x); }, lid);

try {
  await page.goto(`${BASE}/`);
  await page.waitForSelector('#lock.in', { timeout: 30000 });
  await page.locator('#code').focus();
  await page.keyboard.type(code.replace(/^MV-/, '').replace('-', ''));
  await page.locator('#lock-btn').click();
  await page.waitForSelector('#app .view', { timeout: 30000 });
  await page.evaluate(async (docs) => { const db = await import('/app/db.js'); for (const d of docs) await db.saveLecture(d); },
    [lecture('mm-1', 'محاضرة الخريطة'), lecture('mm-2', 'محاضرة الرد الفاسد')]);

  // ملزمة قديمة: الخريطة تنرسم بالخلفية وتظهر بآخرها بالعربي
  await open('mm-1');
  await page.locator('.toast', { hasText: 'انضافت خريطة ذهنية' }).waitFor({ timeout: 40000 });
  assert.equal(calls, 1);
  const art = page.locator('.mm-art');
  await art.waitFor();
  assert.equal(await art.getAttribute('dir'), 'rtl');
  assert.equal(await page.locator('.mm-box .blk.h2').textContent(), 'خريطة ذهنية للمحاضرة');
  assert.equal(await art.locator('.mm-br').count(), 4);
  assert.match(await art.locator('.mm-root').textContent(), /قراءة chest X-ray وأهم الموجودات/);
  assert.equal(await art.locator('.mm-br').nth(1).locator('li').count(), 3);
  // الخريطة بآخر الملزمة: بعد كل الفقرات
  const order = await page.evaluate(() => {
    const paras = [...document.querySelectorAll('.paper .blk')].filter((b) => !b.closest('.mm-box'));
    const last = paras[paras.length - 1];
    return !!(last.compareDocumentPosition(document.querySelector('.mm-box')) & Node.DOCUMENT_POSITION_FOLLOWING);
  });
  assert.ok(order, 'الخريطة بعد الشرح');
  await page.waitForTimeout(1200); // الحفظ يتجمّع نص ثانية
  const saved = await stored('mm-1');
  assert.equal(saved.mindmap.branches.length, 4, 'انحفظت');
  await page.locator('.mm-box').scrollIntoViewIfNeeded();
  await page.evaluate(() => scrollBy(0, -60));
  await page.waitForTimeout(500);
  await shot('mm-site-ar');
  // الموبايل: الشجرة ظاهرة والدائرية مخفية (ضيقة عليها)
  assert.ok(await art.locator('.mm-root').isVisible(), 'الشجرة بالموبايل');
  assert.equal(await art.locator('.mmr').isVisible(), false);
  console.log('✔ ملزمة قديمة: الخريطة انرسمت وانحفظت وتظهر بالعربي (شجرة بالموبايل)');

  // شاشة عريضة: الدائرية بخطوطها (خط لكل فكرة)، والشجرة مخفية
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.waitForFunction(() => document.querySelectorAll('.mm-art .mmr-lines path').length === 4, null, { timeout: 10000 });
  assert.ok(await art.locator('.mmr').isVisible(), 'الدائرية بالشاشة العريضة');
  assert.equal(await art.locator('.mm-root').isVisible(), false);
  const geo = await page.evaluate(() => {
    const rs = [...document.querySelectorAll('.mm-art .mmr-card, .mm-art .mmr-root')].map((e) => e.getBoundingClientRect());
    let overlaps = 0;
    for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) {
      const a = rs[i], b = rs[j];
      if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) overlaps++;
    }
    return { overlaps, cards: rs.length - 1 };
  });
  assert.deepEqual(geo, { overlaps: 0, cards: 4 });
  await page.locator('.mm-box').scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await shot('mm-site-wide');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  console.log('✔ الشاشة العريضة: الخريطة الدائرية بخطوطها وبلا تداخل');

  // النسخة الإنجليزية: الخريطة بالإنجليزي
  await page.locator('[data-v="alt"]').click();
  await page.waitForTimeout(300);
  assert.equal(await page.locator('.mm-art').getAttribute('dir'), 'ltr');
  assert.equal(await page.locator('.mm-box .blk.h2').textContent(), 'Lecture mind map');
  assert.match(await page.locator('.mm-art .mm-root').textContent(), /Chest X-ray: reading and key findings/);
  await page.locator('.mm-box').scrollIntoViewIfNeeded();
  await page.evaluate(() => scrollBy(0, -60));
  await page.waitForTimeout(400);
  await shot('mm-site-en');
  console.log('✔ النسخة الإنجليزية: الخريطة بالإنجليزي');

  // فتحة ثانية: بلا طلب جديد
  await open('mm-1');
  await page.locator('.mm-art').waitFor({ timeout: 10000 });
  await page.waitForTimeout(2500);
  assert.equal(calls, 1, 'ما تنعاد');
  console.log('✔ فتحة ثانية بلا طلب جديد');

  // رد فاسد: الملزمة تنفتح عادي بلا خريطة ولا خطأ، والمحاولات تتوقف بعد مرتين
  reply = '{"root": broken';
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  for (let k = 0; k < 3; k++) {
    const before = calls;
    await open('mm-2');
    await page.waitForFunction((b) => true, before);
    await page.waitForTimeout(3500);
    assert.equal(await page.locator('.mm-art').count(), 0, 'بلا خريطة');
    assert.ok(await page.locator('.paper .blk.p').count() > 0, 'الملزمة نفسها سليمة');
  }
  const tries = (await stored('mm-2')).meta.mmTries;
  assert.equal(tries, 2, 'محاولتين بس');
  assert.equal(calls, 1 + 2 * 2, 'كل محاولة طلبين (الأول والإعادة)، والثالثة ما تصير');
  assert.deepEqual(errors, [], 'بلا أخطاء بالصفحة');
  console.log('✔ رد فاسد: الملزمة سليمة، بلا خريطة، والمحاولات تتوقف');
} finally {
  await browser.close();
  await fetch(`${BASE}/api/admin/codes/${encodeURIComponent(code.replace(/^MV-/, '').replace('-', ''))}`, { method: 'DELETE', headers: { ...J, cookie: adm } }).catch(() => {});
}
