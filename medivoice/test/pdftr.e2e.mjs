// اختبار بالمتصفح لشرح ملف PDF (ليس من اختبارات node --test). يحتاج wrangler dev بـ wrangler.dev.jsonc (أو BASE للموقع):
//   ADMIN_PW=... node test/pdftr.e2e.mjs lecture.pdf [shots-dir]
// من واجهة الموقع بنماذج وهمية: الملف ← شرح تفصيلي بالعربي (المصطلحات بالإنجليزية)، قسم خرج مختصراً يُعاد،
// كل صور المحاضرة مقصوصة من صفحاتها جنب فقراتها (حتى الصورة التي لم يطلبها الكاتب)، الصفحة المصوّرة تُقرأ من صورتها،
// والتذييل المكرر لا يصل للكاتب. الطلبات للخادم: تمرير النماذج فقط (/api/gemini).
import { launch, BASE } from './browser.mjs';
import path from 'node:path';
import { writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const [pdf, shots = ''] = process.argv.slice(2);
assert.ok(pdf, 'ملف PDF');
const J = { 'x-mv': '1', 'content-type': 'application/json' };
const login = await fetch(`${BASE}/api/admin/login`, { method: 'POST', headers: J, body: JSON.stringify({ password: process.env.ADMIN_PW }) });
assert.equal(login.status, 200, 'دخول لوحة التحكم');
const adm = (login.headers.get('set-cookie') || '').split(';')[0];
const code = (await (await fetch(`${BASE}/api/admin/codes`, { method: 'POST', headers: { ...J, cookie: adm }, body: JSON.stringify({ label: 'اختبار شرح PDF' }) })).json()).created[0];

// ── نماذج وهمية ──
const TERMS = ['PA view', 'AP view', 'lateral view', 'pleural effusion', 'costophrenic angle', 'meniscus sign', 'mediastinum', 'Ultrasound', 'Silhouette sign', 'Air bronchogram', 'Deep sulcus sign', 'pneumothorax', 'visceral pleural line', 'Tension pneumothorax', 'Atelectasis'];
// كلمات متنوعة (نص حقيقي لا حلقة تكرار: الكاشف يرفض الشرح الذي يكرر نفس العبارات)
const AR = 'يوضح المسقط القلب قريب الكاشف يستعمل للمرضى الذين يستطيعون الوقوف ظل السائل الرئة الجهة وهذا مهم لفهم الصورة الطبيب يلاحظ العلامة تظهر بوضوح عند الفحص الأول بسبب تجمع الهواء داخل التجويف الصدري ويؤدي إلى انزياح المنصف نحو الجانب المقابل لذلك يجب تقييم الحالة بسرعة ويعتمد التشخيص على الصورة الواقفة والجانبية مع مقارنة الصور السابقة دائماً'.split(' ');
let seed = 7;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const arabic = (n) => Array.from({ length: n }, () => AR[Math.floor(rnd() * AR.length)]).join(' ');
const explain = (line) => {
  const terms = TERMS.filter((t) => new RegExp(`\\b${t}\\b`, 'i').test(line));
  const n = line.split(/\s+/).length;
  return `${arabic(Math.ceil(n * 0.9))} ${terms.map((t) => `[[${t}]]`).join(' و')} ${arabic(Math.ceil(n * 0.6))}.`.replace(/\s+\./, '.');
};
const calls = { figures: 0, ocr: 0, plan: 0, section: 0, retry: 0, review: 0, points: 0, glossary: 0, map: 0, other: 0 };
let shortened = false;
const between = (s, a) => { const i = s.indexOf('<<<', s.indexOf(a)); return s.slice(i + 4, s.indexOf('>>>', i)); };

function plan(user) {
  const paras = between(user, 'فقرات مرقمة').split('\n').filter((l) => /^\[\d+\]/.test(l));
  const at = (p) => paras.findIndex((l) => l.includes(`[ص${p}]`));
  const sections = [{ from: 0, title: 'أساسيات أشعة الصدر (Chest X-ray)', points: 'المساقط' }];
  if (at(3) > 0) sections.push({ from: at(3), title: 'الانصباب الجنبي والعلامات', points: '' });
  if (at(5) > 0) sections.push({ from: at(5), title: 'الانخماص واسترواح الصدر', points: '' });
  return JSON.stringify({ kind: 'lecture', title: 'قراءة أشعة الصدر (Chest Radiography)', sections });
}

function section(user) {
  const src = between(user, 'نص هذا الجزء من ملف المحاضرة');
  assert.ok(!/Al-Nukhba University/.test(src), 'التذييل المكرر ما يوصل للكاتب');
  const head = (user.match(/ابدأ بسطر العنوان: (## .+)/) || [])[1] || '';
  const figs = [...user.matchAll(/^- ص(\d+): (.+)$/gm)].map((m) => +m[1]);
  const out = head ? [head, ''] : [];
  for (const piece of src.split('\n')) {
    const lines = piece.replace(/\[ص\d+\]\s*/, '').split(' ⁄ ').map((l) => l.trim()).filter(Boolean);
    lines.forEach((l, k) => {
      if (k === 0 && l.split(/\s+/).length <= 4) out.push(`### ${explain(l).replace(/\.$/, '')}`, '');
      else out.push(explain(l), '');
    });
    const page = +(piece.match(/\[ص(\d+)\]/) || [])[1];
    // صورة الاسترواح (ص6) لا يطلبها الكاتب عمداً: يجب أن توضع رغم ذلك
    if (figs.includes(page) && page !== 6) out.push(`@slide: ${page} | صورة توضح [[${page === 2 ? 'PA view' : 'pneumothorax'}]]`, '');
  }
  if (/Pleural Effusion/.test(src) && !/كانت مختصرة/.test(user) && !shortened) { shortened = true; return out.slice(0, 4).join('\n'); }
  if (/كانت مختصرة/.test(user)) calls.retry++;
  return out.join('\n');
}

const { browser, page } = await launch();
const shot = (name) => (shots ? page.screenshot({ path: path.join(shots, `${name}.png`), fullPage: name.includes('full') }) : null);
const api = [];
page.on('request', (r) => { const u = new URL(r.url()); if (u.pathname.startsWith('/api/')) api.push(u.pathname); });
await page.route(/\/api\/(session|activate)/, async (route) => {
  const res = await route.fetch();
  const j = await res.json().catch(() => null);
  if (j?.keys) j.keys.gemini = { linked: true, hint: 'AIza…test', count: 1 };
  await route.fulfill(j ? { response: res, json: j } : { response: res });
});
await page.route(/\/api\/models/, (r) => r.fulfill({ json: { groq: [], gemini: [] } }));
await page.route(/\/api\/gemini/, async (route) => {
  const body = JSON.parse(route.request().postData());
  const system = body.systemInstruction?.parts?.[0]?.text || '';
  const user = body.contents[0].parts.filter((p) => p.text).map((p) => p.text).join('\n');
  let text;
  if (/لاستخراج الأشكال/.test(system)) {
    calls.figures++;
    text = JSON.stringify({ figures: [
      { page: 2, box: [380, 280, 960, 720], what: 'صورة شعاعية للصدر بالمسقط [[PA view]]', kind: 'radiograph' },
      { page: 6, box: [330, 280, 960, 720], what: 'استرواح صدر في الجهة اليمنى [[pneumothorax]]', kind: 'radiograph' },
    ] });
  } else if (/read text from images/.test(system)) {
    calls.ocr++;
    const pages = [...user.matchAll(/Page (\d+):/g)].map((m) => +m[1]);
    assert.ok(body.contents[0].parts.some((p) => p.inline_data), 'صورة الصفحة المصوّرة تنرسل');
    text = pages.map((n) => (n === 1 ? `=== Page 1 ===\nChest Radiography\nBasic interpretation of the chest X-ray` : `=== Page ${n} ===\nLung Collapse\nAtelectasis pulls the mediastinum toward the affected side.\nLook for volume loss and crowded vessels.`)).join('\n');
  } else if (/تقسمها إلى أقسام/.test(system)) {
    calls.plan++;
    text = plan(user);
  } else if (/يصلك نص جزء من ملف محاضرة/.test(system)) {
    calls.section++;
    try { text = section(user); } catch (e) { console.log('fake section failed:', e.message, user.slice(-1500)); throw e; }
  } else if (/تراجع ملزمة مكتوبة/.test(system)) {
    calls.review++;
    assert.match(user, /نص ملف المحاضرة/, 'المراجعة مقابل نص الملف');
    text = JSON.stringify({ fixes: [], missing: [], verdict: 'الملزمة مطابقة للملف' });
  } else if (/قائمة مراجعة سريعة/.test(system)) {
    calls.points++;
    text = ['المسقط [[PA view]] هو المعيار لأن القلب قريب من الكاشف.', 'أول علامة على [[pleural effusion]] هي طمس [[costophrenic angle]].', 'علامة [[meniscus sign]] تظهر عند تجمع 200 إلى 300 مل.', '[[Ultrasound]] يكشف 5 مل من السائل ويوجّه البزل.', '[[Tension pneumothorax]] حالة طارئة تُعالج قبل التصوير.'].map((x) => `- ${x}`).join('\n');
  } else if (/قاموس مصطلحات/.test(system)) {
    calls.glossary++;
    text = JSON.stringify({ terms: [{ en: 'pleural effusion', ar: 'انصباب جنبي', def: 'تجمع سائل في الجنب' }, { en: 'PA view', ar: 'المسقط الخلفي الأمامي', def: 'المسقط المعياري' }] });
  } else if (/revision mind maps/.test(system)) {
    calls.map++;
    text = JSON.stringify({ root: { en: 'Chest X-ray', ar: 'أشعة الصدر' }, branches: [
      { en: 'Projections', ar: 'المساقط', items: [{ en: '[[PA view]] standard', ar: '[[PA view]] المعيار' }] },
      { en: 'Effusion', ar: 'الانصباب', items: [{ en: '[[meniscus sign]]', ar: 'علامة [[meniscus sign]]' }] },
      { en: 'Pneumothorax', ar: 'الاسترواح', items: [{ en: '[[visceral pleural line]]', ar: 'خط [[visceral pleural line]]' }] },
    ] });
  } else { calls.other++; if (process.env.DEBUG) console.log('other:', system.slice(0, 90)); return route.fulfill({ status: 400, json: { error: { message: 'unexpected' } } }); }
  await route.fulfill({ json: { candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }], usageMetadata: {} } });
});

const stored = () => page.evaluate(async () => { const db = await import('/app/db.js'); const list = await db.listLectures(); return db.getLecture(list[0].id); });
const plain = (s) => String(s || '').replace(/\[\[[^\]]*\]\]/g, '');
const arabicRatio = (s) => { const t = plain(s); const a = (t.match(/[؀-ۿ]/g) || []).length, l = (t.match(/[A-Za-z]/g) || []).length; return a / Math.max(1, a + l); };
const text = (b) => (b.items ? b.items.join(' ') : b.rows ? [...b.head, ...b.rows.flat()].join(' ') : b.text || '');

try {
  await page.goto(`${BASE}/`);
  await page.waitForSelector('#lock.in', { timeout: 30000 });
  await page.locator('#code').focus();
  await page.keyboard.type(code.replace(/^MV-/, '').replace('-', ''));
  await page.locator('#lock-btn').click();
  await page.waitForSelector('#app .view', { timeout: 30000 });
  await page.waitForSelector('.pdf-slab', { timeout: 20000 });
  await page.waitForTimeout(1500);
  await shot('home');
  console.log('✔ زر «ارفع ملف PDF المحاضرة» بالرئيسية');

  const before = api.length;
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('.pdf-slab').click()]);
  await chooser.setFiles(pdf);
  await page.waitForSelector('.pdf-what', { timeout: 10000 });
  await page.locator('label.field', { hasText: 'المادة' }).locator('input').fill('التصوير الشعاعي');
  await shot('form');
  await page.locator('button', { hasText: 'ابدأ الشرح' }).click();
  await page.waitForSelector('.run', { timeout: 10000 });
  await page.waitForTimeout(1200);
  await shot('run');
  await page.waitForSelector('.paper', { timeout: 180000 });
  await page.waitForTimeout(1200);
  const doc = await stored();
  writeFileSync(path.join(shots || '.', 'doc-pdf.json'), JSON.stringify(doc));

  assert.equal(doc.meta.source, 'pdf');
  assert.equal(doc.meta.mode, 'notes');
  assert.equal(doc.lang, 'ar');
  assert.ok(!doc.alt?.blocks?.length, 'بالعربي بس (بلا نسخة إنجليزية)');
  assert.equal(doc.meta.title, 'قراءة أشعة الصدر (Chest Radiography)');
  const body = doc.blocks.filter((b) => b.t !== 'fig');
  const all = body.map(text).join(' ');
  assert.ok(arabicRatio(all) > 0.9, `الشرح عربي (${arabicRatio(all).toFixed(2)})`);
  for (const t of ['PA view', 'costophrenic angle', 'meniscus sign', 'Ultrasound', 'Air bronchogram', 'Tension pneumothorax', 'Atelectasis']) assert.ok(all.includes(`[[${t}]]`), `المصطلح ${t} بالإنجليزي`);
  assert.equal(calls.retry, 1, 'القسم المختصر انعاد');
  assert.ok(doc.blocks.filter((b) => b.t === 'h' && b.level === 3).length >= 4, 'مرتب بعناوين');
  assert.ok(doc.blocks.some((b) => b.box && b.items?.length === 5), 'أهم النقاط بآخره');
  assert.equal(doc.terms?.length, 2, 'قاموس المصطلحات');
  assert.equal(doc.mindmap?.branches?.length, 3, 'الخريطة الذهنية');
  assert.equal(calls.review, 1, 'المراجعة مقابل الملف');
  const figs = doc.blocks.filter((b) => b.t === 'fig');
  assert.equal(figs.length, 2, 'كل صور المحاضرة');
  assert.ok(figs.every((f) => /^data:image\/jpeg;base64,/.test(f.img?.dataUrl) && f.img.w > 200 && f.pick.source === 'slides'), 'مقصوصة من الصفحات');
  const fi = doc.blocks.indexOf(doc.blocks.find((b) => b.t === 'fig'));
  assert.ok(fi > 0 && doc.blocks.slice(Math.max(0, fi - 4), fi).some((b) => /PA view/.test(text(b))), 'صورة المسقط بنهاية شرح صفحتها');
  const px = doc.blocks.findIndex((b) => b.t === 'fig' && /pneumothorax/.test(b.caption));
  assert.ok(px > 0 && /pneumothorax/.test(text(doc.blocks[px - 1])), 'الصورة اللي ما طلبها الكاتب انحطت جنب فقرتها');
  assert.equal(calls.ocr, 1, 'الصفحات المصوّرة انقرت بطلب واحد');
  assert.ok(doc.transcript?.some((b) => /\[ص5\] Lung Collapse/.test(b.text)), 'نص الصفحة المصوّرة');
  assert.equal(doc.stats.pages, 6);
  const used = [...new Set(api.slice(before))].sort();
  assert.deepEqual(used.filter((u) => !['/api/gemini', '/api/done', '/api/session', '/api/models', '/api/diag'].includes(u)), [], `طلبات الخادم: ${used.join(' ')}`);
  // الشاشة: شارة الملف، بلا «حوّلها لشرح»، والصور ظاهرة
  assert.match(await page.locator('.doc-badges').textContent(), /شرح ملف PDF · 6 صفحة/);
  assert.equal(await page.locator('.blk.note.convert').count(), 0);
  assert.ok(await page.locator('.paper img').count() >= 2);
  await shot('doc');
  await shot('doc-full');
  console.log(`✔ شرح بالعربي: ${doc.stats.words} كلمة، ${doc.stats.sections} أقسام، ${figs.length} صورة من المحاضرة جنب فقراتها، المصطلحات بالإنجليزي، القسم المختصر انعاد (${JSON.stringify(calls)})`);

  await page.goto(`${BASE}/`);
  await page.waitForSelector('.lec');
  const card = await page.locator('.lec').first().textContent();
  assert.match(card, /شرح ملف PDF/);
  assert.match(card, /6 صفحة/);
  console.log('✔ بالقائمة: «شرح ملف PDF» وعدد الصفحات');
} finally {
  if (process.env.DEBUG) console.log('calls', JSON.stringify(calls));
  await browser.close();
  await fetch(`${BASE}/api/admin/codes/${encodeURIComponent(code)}`, { method: 'DELETE', headers: { ...J, cookie: adm } }).catch(() => {});
}
