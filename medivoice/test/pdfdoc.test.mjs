// شرح ملف PDF (pdfdoc.js): تنظيف نص الصفحات، نصها بعلامات [صN]، صفحات كل قسم، ووضع كل صور المحاضرة.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanPages, pagesToSource, placePdfFigures } from '../public/app/pdfdoc.js';
import { pdfPagesOf, notesSectionPrompt, notesPlanPrompt, reviewNotesPrompt } from '../public/app/prompts.js';
import { countWords } from '../public/app/text.js';

const page = (n, text) => ({ page: n, text, big: `data:image/jpeg;base64,P${n}`, small: { mime: 'image/jpeg', base64: 'AAAA' } });
const FOOT = 'Al-Nukhba University · Radiology Department';

test('رقم الصفحة والتذييل المكرر بأغلب الصفحات ينشالون، والنص يبقى كامل', () => {
  const pages = cleanPages([
    page(1, `Chest Radiography\nBasic interpretation\n${FOOT}\n1`),
    page(2, `Projections\nThe PA view is the standard projection.\n${FOOT}\n2`),
    page(3, `Pleural Effusion\nThe first sign is blunting of the costophrenic angle.\n${FOOT}\nPage 3 of 5`),
    page(4, `Key Signs\nSilhouette sign\n${FOOT}\n4`),
  ]);
  assert.ok(pages.every((p) => !p.text.includes('Nukhba') && !/^\d+$/m.test(p.text) && !/Page 3/.test(p.text)));
  assert.equal(pages[1].text, 'Projections\nThe PA view is the standard projection.');
  assert.equal(pages[2].words, countWords('Pleural Effusion The first sign is blunting of the costophrenic angle.'));
});

test('ملف قصير (صفحتين): لا يُحذف سطر مكرر (ممكن يكون محتوى)', () => {
  const pages = cleanPages([page(1, 'Normal anatomy\nheart'), page(2, 'Normal anatomy\nlungs')]);
  assert.equal(pages[0].text, 'Normal anatomy\nheart');
});

test('نص الملف: فقرة لكل صفحة برقمها، والصفحات الفارغة تنترك، وصفحات كل قسم تنعرف من العلامات', () => {
  const src = pagesToSource(cleanPages([page(1, 'Title\nSub'), page(2, ''), page(3, 'Effusion\nmeniscus sign')]));
  assert.deepEqual(src.map((b) => b.text), ['[ص1] Title ⁄ Sub', '[ص3] Effusion ⁄ meniscus sign']);
  const texts = ['[ص1] a', 'continued text', '[ص2] b', '[ص3] c', 'more'];
  assert.deepEqual(pdfPagesOf(texts, 1, 2), [1], 'فقرة بلا علامة تتبع صفحة ما قبلها');
  assert.deepEqual(pdfPagesOf(texts, 1, 4), [1, 2, 3]);
  assert.deepEqual(pdfPagesOf(texts, 4, 5), [3]);
});

test('كل صور المحاضرة توضع: المطلوبة بمكانها، وصورتان بنفس الصفحة، وغير المطلوبة جنب فقرتها', async () => {
  const pages = cleanPages([page(2, 'x'), page(3, 'y'), page(6, 'z')]);
  const figs = [
    { page: 2, box: [0, 0, 500, 500], what: 'صورة [[PA view]]', kind: 'radiograph' },
    { page: 2, box: [500, 0, 1000, 500], what: 'صورة [[AP view]]', kind: 'radiograph' },
    { page: 3, box: [0, 0, 1000, 1000], what: 'رسم [[pleural effusion]]', kind: 'diagram' },
    { page: 6, box: [0, 0, 1000, 1000], what: 'صورة [[pneumothorax]]', kind: 'radiograph' },
  ];
  const crops = [];
  const io = { cropImage: async (big, box) => { crops.push([big, box]); return { dataUrl: `data:image/jpeg;base64,${big.slice(-2)}${box[0]}`, w: 400, h: 300 }; } };
  const blocks = [
    { t: 'h', level: 2, text: 'المساقط' },
    { t: 'p', text: 'شرح المسقطين' },
    { t: 'slidereq', page: 2, caption: 'تعليق الكاتب' },
    { t: 'slidereq', page: 2, caption: '' },
    { t: 'slidereq', page: 2, caption: 'طلب ثالث لصفحة فيها صورتان' },
    { t: 'h', level: 2, text: 'الانصباب' },
    { t: 'p', text: 'شرح [[pleural effusion]]' },
    { t: 'h', level: 2, text: 'الاسترواح' },
    { t: 'p', text: 'شرح [[pneumothorax]]' },
    { t: 'slidereq', page: 6, caption: '' },
  ];
  const out = await placePdfFigures(blocks, figs, pages, io);
  const figsOut = out.filter((b) => b.t === 'fig');
  assert.equal(figsOut.length, 4, 'كل الصور، ولا صورة مكررة');
  assert.equal(new Set(crops.map((c) => c[0] + c[1].join())).size, 4, 'كل صورة انقصت مرة');
  assert.ok(!out.some((b) => b.t === 'slidereq'));
  assert.equal(figsOut[0].caption, 'تعليق الكاتب');
  assert.equal(figsOut[1].caption, 'صورة [[AP view]]', 'بلا تعليق: تعليق الفحص');
  // صورة ص3 ما طلبها الكاتب: جنب الفقرة اللي تذكر مصطلحها، بعد صور الصفحة قبلها
  const i3 = out.findIndex((b) => b.t === 'fig' && b.caption.includes('pleural'));
  assert.equal(out[i3 - 1].text, 'شرح [[pleural effusion]]');
  // بلا مصطلح يطابق فقرة: بعد آخر صورة من صفحة قبلها
  const out2 = await placePdfFigures([{ t: 'h', level: 2, text: 'أ' }, { t: 'slidereq', page: 2 }, { t: 'p', text: 'نص' }], [figs[0], { page: 3, box: [1, 1, 9, 9], what: 'رسم', kind: 'diagram' }], pages, io);
  assert.deepEqual(out2.map((b) => b.t), ['h', 'fig', 'fig', 'p']);
  assert.ok(figsOut.every((f) => f.pick.source === 'slides' && !('page' in f)));
});

test('عبارات الطلبات: شرح بالعربي من نص الملف (لا تسجيل)، وصور الجزء بقائمتها', () => {
  const meta = { source: 'pdf', mode: 'notes', subject: 'Radiology' };
  const s = notesSectionPrompt(meta, { index: 0, title: 'المساقط', part: 1, parts: 1 }, { lang: 'ar', outline: ['المساقط'], source: '[ص2] Projections', words: 2, known: [], mode: 'notes', slideFigs: [{ page: 2, what: 'صورة' }] });
  assert.match(s.system, /ملف محاضرة جامعية/);
  assert.match(s.system, /@slide: رقم الصفحة/);
  assert.match(s.user, /نص هذا الجزء من ملف المحاضرة \(2 كلمة\)/);
  assert.match(s.user, /- ص2: صورة/);
  assert.match(s.user, /بالعربية وفق القواعد/);
  for (const r of [s, notesPlanPrompt(meta, '[0] x', { lang: 'ar' }), reviewNotesPrompt(meta, 'n', 's', { lang: 'ar' })]) {
    assert.ok(!/تفريغ|التسجيل/.test(r.system + r.user), 'ولا كلمة عن التسجيل');
  }
  // ملزمة التسجيل نفسها ما تتغير
  const audio = notesSectionPrompt({ mode: 'notes' }, { index: 0, title: 'x', part: 1, parts: 1 }, { lang: 'ar', source: 'y', words: 1, known: [], mode: 'notes' });
  assert.match(audio.user, /تفريغ هذا الجزء/);
});
