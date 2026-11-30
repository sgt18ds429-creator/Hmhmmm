// اختبار بالمتصفح لترجمة ملف PDF (ليس من اختبارات node --test). يحتاج wrangler dev بـ wrangler.dev.jsonc:
//   ADMIN_PW=... node test/pdftr.e2e.mjs lecture.pdf [shots-dir]
// النوعان (عربي، وعربي + English) من واجهة الموقع بنماذج وهمية: الترتيب لا يختصر (رد مختصر يُعاد)، الترجمة كتلة
// مقابل كتلة (رد غير مطابق يُعاد)، صور المحاضرة مقصوصة من صفحاتها، والصفحة المصوّرة تُقرأ من صورتها.
// الطلبات للخادم: تمرير النماذج فقط (/api/gemini)، بلا أي حمل آخر.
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
const code = (await (await fetch(`${BASE}/api/admin/codes`, { method: 'POST', headers: { ...J, cookie: adm }, body: JSON.stringify({ label: 'اختبار ترجمة PDF' }) })).json()).created[0];

// ── نماذج وهمية ──
const TERMS = ['PA view', 'AP view', 'lateral view', 'pleural effusion', 'costophrenic angle', 'meniscus sign', 'mediastinum', 'Ultrasound', 'Silhouette sign', 'Air bronchogram', 'Deep sulcus sign', 'Pneumothorax', 'visceral pleural line', 'Tension pneumothorax', 'Atelectasis'];
const wrap = (s) => TERMS.reduce((t, k) => t.replace(new RegExp(`(?<!\\[\\[)\\b${k}\\b(?!\\]\\])`, 'g'), `[[${k}]]`), s);
const AR = ['المسقط', 'القلب', 'قريب', 'من', 'الكاشف', 'يُستعمل', 'للمرضى', 'الذين', 'لا', 'يستطيعون', 'الوقوف', 'ويكبّر', 'ظل', 'السائل', 'الرئة', 'الجهة'];
let wi = 0;
const arabize = (s) => s.split(/(\[\[[^\]]*\]\])/).map((part) => (part.startsWith('[[') ? part : part.replace(/[A-Za-z][A-Za-z'-]*/g, () => AR[wi++ % AR.length]))).join('');

const calls = { figures: 0, structure: 0, structureStrict: 0, translate: 0, misaligned: 0, other: 0 };
let shortened = false, broke = false;

function structure(user) {
  const figs = [...user.matchAll(/- page (\d+): /g)].map((m) => +m[1]);
  const body = user.slice(user.indexOf('<<<') + 3, user.indexOf('>>>'));
  const out = [];
  for (const sec of body.split(/=== Page /).slice(1)) {
    const n = +sec.match(/^(\d+)/)[1];
    if (/IMAGE/.test(sec.split('\n')[0]) && n === 1) {
      out.push('## Chest Radiography', 'Basic interpretation of the chest X-ray', '');
    } else if (/IMAGE/.test(sec.split('\n')[0])) {
      out.push('## Lung Collapse', '[[Atelectasis]] pulls the [[mediastinum]] toward the affected side.', '', 'Look for volume loss and crowded vessels.', '');
    } else {
      const lines = sec.split('\n').slice(1).map((l) => l.trim()).filter(Boolean);
      if (lines.length) out.push(`## ${wrap(lines[0])}`);
      let para = [];
      for (const l of lines.slice(1)) {
        if (/^(Sign|Silhouette|Air bronchogram|Deep sulcus)/.test(l)) {
          if (para.length) { out.push(wrap(para.join(' ')), ''); para = []; }
          out.push(/^Sign/.test(l) ? '| Sign | Finding |' : `| ${wrap(l.replace(/ (Loss|Air-filled|Pneumothorax on)/, ' | $1'))} |`);
          continue;
        }
        if (/^(The PA|The AP|The lateral|A thin|Tension)/.test(l)) { if (para.length) { out.push(wrap(para.join(' ')), ''); para = []; } out.push(`- ${wrap(l)}`); continue; }
        para.push(l);
        if (/[.]$/.test(l)) { out.push(wrap(para.join(' ')), ''); para = []; }
      }
      if (para.length) out.push(wrap(para.join(' ')), '');
    }
    if (figs.includes(n)) out.push(`@slide ${n}`, '');
  }
  let text = out.join('\n');
  // أول مرة لصفحة الانصباب: رد مختصر (نصف الكلام) يجب أن يُرفض ويُعاد
  if (/Pleural Effusion/.test(user) && !/left out part of the text/.test(user) && !shortened) {
    shortened = true;
    text = text.split('\n').filter((l) => !/Ultrasound|large effusion|opposite side|lung collapse/i.test(l)).join('\n');
  }
  return text;
}

function translate(user) {
  const md = user.slice(user.indexOf('<<<') + 4, user.lastIndexOf('>>>') - 1);
  let lines = md.split('\n').map((l) => {
    const m = l.match(/^(#{2,3} |- |\d+\. |> )?(.*)$/);
    const [, mark = '', rest] = m;
    if (/^\|/.test(l)) return l.split('|').map((c) => (c.trim() && !/^-+$/.test(c.trim()) ? ` ${arabize(c.trim())} ` : c)).join('|');
    if (mark.startsWith('#')) return `${mark}${arabize(rest)} (${rest.replace(/\[\[|\]\]/g, '')})`;
    return `${mark}${arabize(rest)}`;
  });
  // أول ترجمة فيها نقطتان من الاسترواح: تدمجهما (غير مطابقة) فيجب أن تُعاد
  if (/visceral pleural line/.test(md) && !broke) {
    broke = true; calls.misaligned++;
    const i = lines.findIndex((l) => /^- /.test(l));
    if (i >= 0 && /^- /.test(lines[i + 1] || '')) lines.splice(i, 2, `${lines[i]} ${lines[i + 1].slice(2)}`);
  }
  return lines.join('\n');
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
  } else if (/REFORMATTING ONLY/.test(system)) {
    calls.structure++;
    if (/left out part of the text/.test(user)) calls.structureStrict++;
    const images = body.contents[0].parts.filter((p) => p.inline_data).length;
    if (/IMAGE/.test(user)) assert.ok(images >= 1, 'الصفحة المصوّرة تُرسل صورتها');
    text = structure(user);
  } else if (/النسخة العربية من ملزمة/.test(system)) {
    calls.translate++;
    text = translate(user);
  } else { calls.other++; return route.fulfill({ status: 400, json: { error: { message: 'unexpected' } } }); }
  await route.fulfill({ json: { candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }], usageMetadata: {} } });
});

const stored = () => page.evaluate(async () => { const db = await import('/app/db.js'); const list = await db.listLectures(); return db.getLecture(list[0].id); });
const plain = (s) => String(s || '').replace(/\[\[[^\]]*\]\]/g, '');
const arabicRatio = (s) => { const t = plain(s); const a = (t.match(/[؀-ۿ]/g) || []).length, l = (t.match(/[A-Za-z]/g) || []).length; return a / Math.max(1, a + l); };
const text = (b) => (b.items ? b.items.join(' ') : b.rows ? [...b.head, ...b.rows.flat()].join(' ') : b.text || '');

async function convert(mode) {
  await page.goto(`${BASE}/`);
  await page.waitForSelector('.pdf-slab', { timeout: 20000 });
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('.pdf-slab').click()]);
  await chooser.setFiles(pdf);
  await page.waitForSelector('.pdf-types', { timeout: 10000 });
  await page.locator('.pdf-types .type').nth(mode === 'pdfbi' ? 1 : 0).click();
  await page.locator('label.field', { hasText: 'المادة' }).locator('input').fill('التصوير الشعاعي');
  await shot(`${mode}-form`);
  await page.locator('button', { hasText: 'ابدأ الترجمة' }).click();
  await page.waitForSelector('.paper', { timeout: 120000 });
  await page.waitForTimeout(800);
  return stored();
}

try {
  await page.goto(`${BASE}/`);
  await page.waitForSelector('#lock.in', { timeout: 30000 });
  await page.locator('#code').focus();
  await page.keyboard.type(code.replace(/^MV-/, '').replace('-', ''));
  await page.locator('#lock-btn').click();
  await page.waitForSelector('#app .view', { timeout: 30000 });
  await page.waitForSelector('.pdf-slab', { timeout: 20000 });
  await shot('home');
  console.log('✔ زر «ارفع ملف PDF المحاضرة» بالرئيسية');

  // ── عربي ──
  const before = api.length;
  const ar = await convert('pdfar');
  const calls1 = { ...calls };
  assert.equal(ar.meta.mode, 'pdfar');
  const arText = ar.blocks.filter((b) => b.t !== 'fig');
  const all = arText.map(text).join(' ');
  writeFileSync(path.join(shots || '.', 'doc-pdfar.json'), JSON.stringify(ar));
  assert.ok(arabicRatio(all) > 0.9, `النص عربي (${arabicRatio(all).toFixed(2)})`);
  for (const t of ['PA view', 'costophrenic angle', 'meniscus sign', 'Ultrasound', 'Air bronchogram', 'Tension pneumothorax', 'Atelectasis']) assert.ok(all.includes(`[[${t}]]`), `المصطلح ${t} بالإنجليزي`);
  assert.ok(!/Al-Nukhba University/.test(all), 'التذييل المكرر انشال');
  assert.equal(calls1.structureStrict, 1, 'الرد المختصر انرفض وانعاد');
  assert.ok(/\[\[Ultrasound\]\]/.test(all), 'الفقرة اللي حذفها الرد المختصر موجودة');
  assert.equal(calls1.misaligned, 1);
  const pnx = ar.blocks.find((b) => b.t === 'ul' && /visceral pleural line/.test(text(b)));
  assert.equal(pnx?.items.length, 2, 'النقطتان بقت نقطتين بعد الإعادة');
  const figs = ar.blocks.filter((b) => b.t === 'fig');
  assert.equal(figs.length, 2, 'صورتان من المحاضرة');
  assert.ok(figs.every((f) => /^data:image\/jpeg;base64,/.test(f.img?.dataUrl) && f.img.w > 200), 'الصور مقصوصة من الصفحات');
  assert.ok(ar.blocks.findIndex((b) => b === figs[0] || b.id === figs[0].id) > ar.blocks.findIndex((b) => /PA view/.test(text(b))), 'الصورة بعد نصها');
  assert.ok(ar.blocks.some((b) => b.t === 'table' && b.rows.length === 3), 'الجدول بصفوفه');
  assert.ok(/Lung Collapse/.test(all), 'الصفحة المصوّرة انقرت');
  assert.ok(ar.stats.words >= ar.stats.sourceWords * 0.6, `بلا اختصار: ${ar.stats.words} كلمة من ${ar.stats.sourceWords}`);
  assert.equal(ar.stats.untranslated, 0);
  assert.equal(ar.stats.rawChunks, 0);
  assert.ok(!ar.blocks.some((b) => b.tw), 'العربي بلا فقرات إنجليزية');
  const used = [...new Set(api.slice(before))].sort();
  assert.deepEqual(used.filter((u) => !['/api/gemini', '/api/done', '/api/session', '/api/models', '/api/diag'].includes(u)), [], `طلبات الخادم: ${used.join(' ')}`);
  assert.equal(calls.other, 0);
  writeFileSync(path.join(shots || '.', 'doc-pdfar.json'), JSON.stringify(ar));
  await shot('pdfar-doc');
  await shot('pdfar-full');
  console.log(`✔ عربي: ${ar.stats.words} كلمة عربية من ${ar.stats.sourceWords} كلمة بالملف، ${figs.length} صورة، المصطلحات بالإنجليزي، الرد المختصر وغير المطابق انعادوا`);

  // ── عربي + English ──
  const bi = await convert('pdfbi');
  assert.equal(bi.meta.mode, 'pdfbi');
  const tws = bi.blocks.filter((b) => b.tw);
  const arBlocks = bi.blocks.filter((b) => !b.tw && b.t !== 'fig' && b.t !== 'h');
  assert.equal(tws.length, arBlocks.length, 'كل فقرة عربية تحتها فقرتها الإنجليزية');
  bi.blocks.forEach((b, i) => {
    if (!b.tw) return;
    const prev = bi.blocks[i - 1];
    assert.ok(prev && !prev.tw && prev.t === b.t, 'الإنجليزية مباشرة تحت عربيتها وبنفس نوعها');
    assert.ok(arabicRatio(text(prev)) > 0.8 && arabicRatio(text(b)) < 0.2, 'عربي ثم إنجليزي');
    if (b.items) assert.equal(b.items.length, prev.items.length);
  });
  assert.ok(tws.some((b) => /Ultrasound can detect as little as 5 mL/.test(text(b).replace(/\[\[|\]\]/g, ''))), 'الإنجليزي هو نص المحاضرة نفسه');
  assert.equal(bi.blocks.filter((b) => b.t === 'fig').length, 2);
  await page.locator('.blk.tw').first().waitFor();
  assert.ok(await page.locator('.blk.tw').count() >= tws.length - 1);
  writeFileSync(path.join(shots || '.', 'doc-pdfbi.json'), JSON.stringify(bi));
  await shot('pdfbi-doc');
  await shot('pdfbi-full');
  console.log(`✔ عربي + English: ${tws.length} فقرة إنجليزية كل وحدة تحت عربيتها، والصور والجدول بمكانها`);

  // القائمة: النوع وعدد الصفحات
  await page.goto(`${BASE}/`);
  await page.waitForSelector('.lec');
  const card = await page.locator('.lec').first().textContent();
  assert.match(card, /ترجمة PDF عربي \+ English/);
  assert.match(card, /6 صفحة/);
  await shot('list');
  console.log('✔ المحاضرات المترجمة بالقائمة بنوعها وعدد صفحاتها');
} finally {
  await browser.close();
  await fetch(`${BASE}/api/admin/codes/${encodeURIComponent(code)}`, { method: 'DELETE', headers: { ...J, cookie: adm } }).catch(() => {});
}
