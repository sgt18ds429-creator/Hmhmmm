// ملف الـ PDF «آمن» لكل عارض: عارض PDF في iPhone يرسم الطبقات ذات قناع الشفافية (SMask) مربعات داكنة
// فوق النص (ظلال مموّهة، text-shadow، filter، أقنعة CSS، تدرّجات بألوان شفافة). هذا الاختبار يمنع رجوعها:
// فحص نصي لكل تنسيقات الملزمة، ثم ملف PDF حقيقي من Chromium يُفحص بناؤه.
// ويتحقق من تنزيل كل لغة وحدها.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chromePath } from './chrome.mjs';
import { inflateSync } from 'node:zlib';
import { buildPdfHtml, buildPdfParts, pdfLangs } from '../public/app/pdf.js';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const BRAND = { logo: PNG, logoSmall: PNG, mark: PNG, cover: PNG, head: PNG };
let seq = 0;
const id = () => `b${++seq}`;

function sampleDoc(mode = 'notes', { alt = true } = {}) {
  const fig = { id: 'f1', t: 'fig', img: { dataUrl: PNG }, caption: 'صورة شعاعية للصدر بالمسقط [[PA view]]', pick: { source: 'commons', title: 'Chest X-ray', author: 'X', license: 'CC BY-SA 4.0', page: 'https://commons.wikimedia.org/wiki/File:x.jpg' } };
  const blocks = [
    { id: id(), t: 'h', level: 2, text: 'مقدمة عن [[chest X-ray]]' },
    { id: id(), t: 'p', text: 'يُعد تصوير الصدر بالأشعة السينية [[chest X-ray]] الفحص الأكثر طلباً داخل المستشفيات.' },
    { id: id(), t: 'h', level: 3, text: 'أنواع المساقط' },
    { id: id(), t: 'ul', items: ['المسقط الخلفي الأمامي [[PA view]]', 'المسقط الأمامي الخلفي [[AP view]]'] },
    { id: id(), t: 'ol', items: ['الخطوة الأولى', 'الخطوة الثانية'] },
    { id: id(), t: 'note', text: 'القلب يبدو أكبر في المسقط الأمامي الخلفي.' },
    { id: id(), t: 'table', head: ['المسقط', 'الوصف'], rows: [['[[PA]]', 'خلفي أمامي'], ['[[AP]]', 'أمامي خلفي']] },
    fig,
    { id: id(), t: 'h', level: 2, text: 'أهم النقاط للمراجعة' },
    { id: id(), t: 'ul', box: true, items: ['المسقط الخلفي الأمامي هو المعيار.'] },
  ];
  if (mode === 'highyield') {
    blocks.push({ id: id(), t: 'h', level: 2, text: 'أسئلة اختيار من متعدد للمراجعة' });
    blocks.push({ id: id(), t: 'mcq', q: 'Which projection magnifies the heart?', opts: ['PA', 'AP', 'Lateral', 'Oblique'], ans: 1, why: 'The heart is farther from the detector in AP.',
      ar: { q: 'أي إسقاط يُكبّر صورة القلب؟', opts: ['[[PA]]', '[[AP]]', 'الجانبي', 'المائل'], why: 'القلب أبعد عن الكاشف في [[AP]].' } });
  }
  const altBlocks = [
    { id: id(), t: 'h', level: 2, text: 'Introduction to chest X-ray' },
    { id: id(), t: 'p', text: 'The [[chest X-ray]] is the most requested examination in hospitals.' },
    { id: id(), t: 'fig', ref: 'f1', caption: 'Chest radiograph in the [[PA view]]' },
    { id: id(), t: 'h', level: 2, text: 'Key points for review' },
    { id: id(), t: 'ul', box: true, items: ['PA is the standard projection.'] },
  ];
  return {
    id: 'd1',
    meta: { title: 'أساسيات قراءة [[Chest X-ray]] والمساقط', subject: 'التصوير الشعاعي', lecturer: 'د. مثال', date: '2026-10-15', mode },
    lang: 'ar', duration: 2700, blocks,
    alt: alt ? { lang: 'en', title: 'Fundamentals of Chest X-ray Reading', blocks: altBlocks } : undefined,
    terms: [{ en: 'pleural effusion', ar: 'انصباب جنبي', def: 'تجمع سائل في الحيز الجنبي.' }],
    stats: { words: 911, audit: { fixes: 1, added: 0 }, gate: { repeats: 0 } },
    mindmap: mode === 'transcript' ? undefined : MINDMAP,
  };
}

const MINDMAP = {
  root: { en: 'Chest X-ray basics', ar: 'أساسيات [[chest X-ray]]' },
  branches: [
    { en: 'Projections', ar: 'المساقط', items: [{ en: '[[PA view]] is the standard', ar: 'المسقط [[PA view]] هو المعيار' }, { en: '[[AP view]] magnifies the heart', ar: 'المسقط [[AP view]] يكبّر القلب' }] },
    { en: 'Reading steps', ar: 'خطوات القراءة', items: [{ en: 'Check image quality first', ar: 'التأكد من جودة الصورة أولاً' }, { en: 'Then the [[mediastinum]]', ar: 'ثم [[mediastinum]]' }, { en: 'Then both lungs', ar: 'ثم الرئتان' }] },
    { en: 'Common findings', ar: 'الموجودات الشائعة', items: [{ en: '[[Pleural effusion]]', ar: '[[Pleural effusion]]' }] },
  ],
};

/** كل CSS الملف: كتل <style>، وسمات style، وما يضيفه مقسّم الصفحات */
function cssOf(html, pagedCfg) {
  const styles = [...html.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((m) => m[1]);
  const inline = [...html.matchAll(/\sstyle="([^"]*)"/g)].map((m) => m[1]);
  return [...styles, ...inline, pagedCfg?.pagedCss || ''].join('\n');
}

const FORBIDDEN = [
  [/box-shadow\s*:\s*(?!none\b)/i, 'box-shadow'],
  [/text-shadow\s*:/i, 'text-shadow'],
  [/(^|[;{\s])filter\s*:/i, 'filter'],
  [/backdrop-filter\s*:/i, 'backdrop-filter'],
  [/mix-blend-mode\s*:/i, 'mix-blend-mode'],
  [/(^|[;{\s])(-webkit-)?mask(-image)?\s*:/i, 'CSS mask'],
  [/(?:linear|radial|conic)-gradient\((?:[^()]|\([^()]*\))*?(?:rgba\(|hsla\(|transparent)/i, 'gradient with a transparent stop'],
];

const VARIANTS = [];
for (const mode of ['notes', 'highyield', 'transcript']) for (const lang of ['both', 'ar', 'en']) VARIANTS.push({ mode, lang });

test('تنسيق الملزمة بلا ظلال مموّهة ولا أقنعة ولا تدرّجات شفافة (كل الأنواع واللغات، الخادم والطباعة)', () => {
  for (const { mode, lang } of VARIANTS) {
    for (const paged of [true, 'external']) {
      const { html, pagedCfg } = buildPdfParts(sampleDoc(mode), { paged, brand: BRAND, lang });
      const css = cssOf(html, pagedCfg);
      for (const [re, what] of FORBIDDEN) assert.doesNotMatch(css, re, `${mode}/${lang}: ${what}`);
      assert.doesNotMatch(html, /class="mk\b/, `${mode}/${lang}: علامة بقناع CSS`);
    }
  }
});

test('الخريطة الذهنية بآخر كل ملف بلغته: العربي بالعربي والإنجليزي بالإنجليزي، والملف بلغتين بعد كل جزء، والنص المفرّغ بلاها', () => {
  for (const mode of ['notes', 'highyield']) {
    const doc = sampleDoc(mode);
    const ar = buildPdfHtml(doc, { brand: BRAND, lang: 'ar' });
    assert.match(ar, /خريطة ذهنية للمحاضرة/);
    // الدائرية (الأساسية) والشجرة الاحتياطية المخفية (للخريطة اللي ما تتسع بصفحة)
    assert.match(ar, /class="mm mmr" dir="rtl"/);
    assert.match(ar, /class="mm mm-root mm-alt" dir="rtl"/);
    assert.equal((ar.match(/class="mmr-card /g) || []).length, 3);
    assert.deepEqual([...ar.matchAll(/grid-area:([a-i])"/g)].map((m) => m[1]), ['b', 'g', 'i'], '3 أفكار: فوق، وتحت يمين ويسار');
    assert.match(buildPdfHtml(doc, { brand: BRAND, lang: 'ar', paged: true }), /, null, function layoutMindMaps\(W/, 'رسم الخطوط وتبديل الشجرة مع تقسيم الصفحات');
    assert.match(ar, /خطوات القراءة/);
    assert.match(ar, /<b class="mm-t" dir="ltr">mediastinum<\/b>/, 'المصطلح بالإنجليزية داخل الخريطة العربية');
    assert.doesNotMatch(ar, /Lecture mind map|Reading steps/);
    assert.equal((ar.match(/class="mm mm-br/g) || []).length, 3, 'كل فرع عنصر مستقل');
    assert.equal((ar.match(/class="mm mm-br mm-alt mm-last"/g) || []).length, 1);
    // الخريطة بعد الأسئلة وقبل القاموس
    if (mode === 'highyield') assert.ok(ar.indexOf('مفتاح الإجابات') < ar.indexOf('خريطة ذهنية للمحاضرة'));
    assert.ok(ar.indexOf('خريطة ذهنية للمحاضرة') < ar.indexOf('قاموس'), 'قبل القاموس');

    const en = buildPdfHtml(doc, { brand: BRAND, lang: 'en' });
    assert.match(en, /Lecture mind map/);
    assert.match(en, /class="mm mmr" dir="ltr"/);
    assert.match(en, /Reading steps/);
    assert.doesNotMatch(en, /خريطة ذهنية للمحاضرة|خطوات القراءة/);

    const both = buildPdfHtml(doc, { brand: BRAND });
    const a = both.indexOf('خريطة ذهنية للمحاضرة'), e = both.indexOf('Lecture mind map'), part = both.indexOf('English edition');
    assert.ok(a > 0 && a < part && e > part, 'كل جزء خريطته بعده');
  }
  assert.doesNotMatch(buildPdfHtml({ ...sampleDoc('transcript'), mindmap: MINDMAP }, { brand: BRAND }), /class="mm mmr"|class="mm mm-root/, "النص المفرّغ بلا خريطة");
  // عقدة ناقصة الترجمة: تظهر باللغة الثانية بدل ما تضيع
  const doc = sampleDoc('notes');
  doc.mindmap = structuredClone(MINDMAP);
  doc.mindmap.branches[1].items[2].ar = '';
  assert.match(buildPdfHtml(doc, { brand: BRAND, lang: 'ar' }), /Then both lungs/);
  // ملزمة قديمة بلا خريطة: الملف كما هو
  delete doc.mindmap;
  assert.doesNotMatch(buildPdfHtml(doc, { brand: BRAND, lang: 'ar' }), /class="mm mmr"|class="mm mm-root|خريطة ذهنية للمحاضرة/);
});

test('تنزيل كل لغة وحدها: العربية بمصطلحاتها، والإنجليزية وحدها، والاثنتان', () => {
  const doc = sampleDoc('highyield');
  assert.deepEqual(pdfLangs(doc), ['ar', 'en']);
  assert.deepEqual(pdfLangs(sampleDoc('notes', { alt: false })), ['ar'], 'بلا ترجمة: لغة واحدة');

  const both = buildPdfHtml(doc, { brand: BRAND });
  assert.match(both, /النسخة العربية/);
  assert.match(both, /English edition/);
  assert.match(both, /AR \+ EN/);

  const ar = buildPdfHtml(doc, { brand: BRAND, lang: 'ar' });
  assert.match(ar, /<html lang="ar" dir="rtl">/);
  assert.match(ar, /مقدمة عن/);
  assert.match(ar, /class="t[^"]*">chest X-ray</, 'المصطلحات الإنجليزية داخل النص العربي');
  assert.doesNotMatch(ar, /Introduction to chest X-ray/, 'لا نص من النسخة الإنجليزية');
  assert.doesNotMatch(ar, /class="part/, 'لا فاصل لغات');
  assert.match(ar, /أسئلة اختيار من متعدد للمراجعة/, 'الأسئلة بالعربي في ملف العربية');
  assert.match(ar, /أي إسقاط يُكبّر صورة القلب؟/);
  assert.match(ar, /مفتاح الإجابات/);
  assert.match(ar, /<td class="a">ب<\/td>/, 'مفتاح الإجابة بحروف عربية ونفس الجواب');
  assert.doesNotMatch(ar, /Which projection magnifies the heart\?|Self-assessment MCQs/, 'لا أسئلة إنجليزية بملف العربية');
  assert.match(ar, /قاموس المصطلحات/);
  assert.match(ar, /· AR</, 'نوع الملزمة بلا AR + EN');

  const en = buildPdfHtml(doc, { brand: BRAND, lang: 'en' });
  assert.match(en, /<html lang="en" dir="ltr">/);
  assert.match(en, /Fundamentals of Chest X-ray Reading/, 'عنوان الغلاف بالإنجليزية');
  assert.match(en, /Introduction to chest X-ray/);
  assert.doesNotMatch(en, /مقدمة عن/, 'لا نص من النسخة العربية');
  assert.doesNotMatch(en, /class="part/);
  assert.match(en, /Which projection magnifies the heart\?/, 'الأسئلة من الملزمة الأصلية');
  assert.match(en, /<td class="a">b<\/td>/);
  assert.doesNotMatch(en, /أي إسقاط يُكبّر صورة القلب/, 'لا أسئلة عربية بملف الإنجليزية');
  assert.match(en, /Glossary of terms/);
  assert.match(en, />Subject</);
  assert.match(en, /15 October 2026/);
  assert.match(en, /Figure 1/);
  assert.match(en, /· EN</);
  // الأسئلة لا تتكرر في الملف الكامل
  // الملف الكامل: كل جزء أسئلته بلغته، مرة وحدة
  assert.equal((both.match(/Which projection magnifies the heart\?/g) || []).length, 1);
  assert.equal((both.match(/أي إسقاط يُكبّر صورة القلب؟/g) || []).length, 1);
  assert.ok(both.indexOf('أي إسقاط يُكبّر') < both.indexOf('English edition') && both.indexOf('Which projection') > both.indexOf('English edition'), 'أسئلة كل جزء بعده');
  // سؤال ما انترجم: يظهر بالإنجليزية بملف العربية بدل ما يضيع
  const old = sampleDoc('highyield');
  for (const b of old.blocks) delete b.ar;
  assert.match(buildPdfHtml(old, { brand: BRAND, lang: 'ar' }), /Which projection magnifies the heart\?/);
});

/** نص ملف PDF مع محتوى تدفقاته المضغوطة (لفحص القواميس داخل تدفقات الكائنات أيضاً) */
function pdfText(buf) {
  const raw = buf.toString('latin1');
  const out = [raw];
  const re = /stream\r?\n/g;
  let m;
  while ((m = re.exec(raw))) {
    const start = m.index + m[0].length;
    const end = raw.indexOf('endstream', start);
    if (end < 0) break;
    try { out.push(inflateSync(buf.subarray(start, end)).toString('latin1')); } catch { /* تدفق غير مضغوط أو صورة */ }
    re.lastIndex = end;
  }
  return out.join('\n');
}

const CHROME = chromePath();
test('ملف PDF مطبوع من Chromium بلا أقنعة شفافية ولا أنماط مزج (ما يشوّه العرض على iPhone)', { skip: !existsSync(CHROME) && 'Chromium غير مثبت', timeout: 120_000 }, async () => {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ executablePath: CHROME });
  try {
    const page = await browser.newPage();
    await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
    for (const [mode, lang] of [['highyield', 'both'], ['notes', 'ar'], ['highyield', 'en']]) {
      const html = buildPdfHtml(sampleDoc(mode), { paged: true, brand: BRAND, lang });
      await page.setContent(html, { waitUntil: 'load' });
      await page.waitForSelector('html.mv-ready', { timeout: 30_000 }).catch(() => {});
      const pdf = await page.pdf({ format: 'A4', printBackground: true, preferCSSPageSize: true });
      const text = pdfText(pdf);
      assert.ok(text.includes('/Page'), 'ملف PDF صالح');
      assert.doesNotMatch(text, /\/Type\s*\/Mask\b/, `${mode}/${lang}: قناع شفافية (SMask في حالة الرسم)`);
      assert.doesNotMatch(text, /\/S\s*\/(?:Luminosity|Alpha)\b/, `${mode}/${lang}: قناع شفافية`);
      const blend = [...text.matchAll(/\/BM\s*\/(\w+)/g)].map((x) => x[1]).filter((x) => x !== 'Normal' && x !== 'Compatible');
      assert.deepEqual(blend, [], `${mode}/${lang}: نمط مزج`);
    }
  } finally {
    await browser.close();
  }
});

test('الخريطة الدائرية بمتصفح حقيقي: 3 إلى 7 أفكار بلا تداخل، الخطوط ما تعبر البطاقات، داخل الصفحة، والكبيرة تصير شجرة', { skip: !existsSync(CHROME) && 'Chromium غير مثبت', timeout: 240_000 }, async () => {
  const item = (i, k) => ({ en: `Fact ${k + 1} of theme ${i + 1} about the [[pleural space]]`, ar: `المعلومة ${k + 1} من الفكرة ${i + 1} عن [[pleural space]]` });
  const mapOf = (n, items, long = false) => ({
    root: { en: 'Chest X-ray: reading and key findings', ar: 'قراءة [[chest X-ray]] وأهم الموجودات' },
    branches: Array.from({ length: n }, (_, i) => ({
      en: `Main theme ${i + 1}`, ar: `الفكرة الرئيسية ${i + 1}`,
      items: Array.from({ length: items }, (_, k) => (long ? { en: `${item(i, k).en} with a much longer explanation that keeps going and wraps over several lines in the card, up to the limit`, ar: `${item(i, k).ar} مع شرح أطول بكثير يستمر وينكسر على عدة أسطر داخل البطاقة لحد ما يوصل للحد الأقصى المسموح به` } : item(i, k))),
    })),
  });
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ executablePath: CHROME });
  try {
    const cases = [[3, 3], [4, 3], [5, 3], [6, 3], [7, 3], [7, 5, true]];
    for (const [n, items, long] of cases) {
      for (const lang of ['ar', 'en']) {
        const doc = { ...sampleDoc('notes'), mindmap: mapOf(n, items, long) };
        const page = await browser.newPage();
        const errors = [];
        page.on('pageerror', (e) => errors.push(String(e)));
        await page.setContent(buildPdfHtml(doc, { brand: BRAND, lang, paged: true }), { waitUntil: 'load' });
        await page.waitForSelector('html.mv-ready', { timeout: 60_000 });
        const r = await page.evaluate(() => {
          const rect = (el) => el.getBoundingClientRect();
          const inside = (x, y, b, pad = 0) => x > b.left + pad && x < b.right - pad && y > b.top + pad && y < b.bottom - pad;
          const box = document.querySelector('.mmr');
          const res = {
            err: document.documentElement.dataset.mmError || document.documentElement.dataset.pagedError || '',
            radial: document.querySelectorAll('.mmr').length,
            tree: document.querySelectorAll('.mm-br').length,
            hiddenTree: document.querySelectorAll('.mm-alt').length,
          };
          if (!box) return res;
          const cards = [...box.querySelectorAll('.mmr-card')];
          const root = box.querySelector('.mmr-root');
          const all = [root, ...cards].map(rect);
          let overlaps = 0;
          for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
            const a = all[i], b = all[j];
            if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) overlaps++;
          }
          // كل خط: نقاطه ما تدخل أي بطاقة (إلا نهايته عند بطاقته) ولا العنوان
          const paths = [...box.querySelectorAll('.mmr-lines path')];
          let crossings = 0;
          paths.forEach((p, idx) => {
            const len = p.getTotalLength();
            const ctm = p.getScreenCTM();
            for (let t = 3; t < len - 3; t += 2) {
              const pt = p.getPointAtLength(t).matrixTransform(ctm);
              all.forEach((b, k) => { if (inside(pt.x, pt.y, b, 1.5)) crossings++; });
            }
          });
          // كل خط ينتهي على بطاقته (حافة عنوان الفكرة)
          let ends = 0;
          paths.forEach((p, idx) => {
            const ctm = p.getScreenCTM();
            const e = p.getPointAtLength(p.getTotalLength()).matrixTransform(ctm);
            const bt = rect(cards[idx].querySelector('.mmr-bt'));
            if (e.x >= bt.left - 2 && e.x <= bt.right + 2 && e.y >= bt.top - 2 && e.y <= bt.bottom + 2) ends++;
          });
          const body = rect(box.closest('.pg-body'));
          const b = rect(box);
          return { ...res, n: cards.length, lines: paths.length, overlaps, crossings, ends,
            inPage: b.top >= body.top - 1 && b.bottom <= body.bottom + 1 && b.left >= body.left - 1 && b.right <= body.right + 1,
            k: box.style.getPropertyValue('--k') };
        });
        await page.close();
        const tag = `${n} أفكار × ${items}${long ? ' طويلة' : ''} (${lang})`;
        assert.deepEqual(errors, [], tag);
        assert.equal(r.err, '', tag);
        assert.equal(r.hiddenTree, 0, `${tag}: ما يبقى شي مخفي بالملف`);
        if (long) {
          assert.equal(r.radial, 0, `${tag}: كبيرة على صفحة → شجرة`);
          assert.equal(r.tree, n, tag);
          continue;
        }
        assert.equal(r.radial, 1, tag);
        assert.equal(r.tree, 0, tag);
        assert.equal(r.n, n, tag);
        assert.equal(r.lines, n, `${tag}: خط لكل فكرة`);
        assert.equal(r.overlaps, 0, `${tag}: بلا تداخل`);
        assert.equal(r.crossings, 0, `${tag}: الخطوط ما تعبر البطاقات`);
        assert.equal(r.ends, n, `${tag}: كل خط يوصل لفكرته`);
        assert.ok(r.inPage, `${tag}: داخل الصفحة`);
        assert.ok(Number(r.k) >= 0.9, `${tag}: حجم مقروء (${r.k})`);
      }
    }
  } finally {
    await browser.close();
  }
});
