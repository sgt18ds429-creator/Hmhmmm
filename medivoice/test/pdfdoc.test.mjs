// ترجمة ملف PDF (pdfdoc.js): تنظيف نص الصفحات، تقسيمها، الاحتياط الحرفي، ومطابقة الترجمة كتلة مقابل كتلة.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanPages, chunkPages, rawBlocks, aligned } from '../public/app/pdfdoc.js';
import { countWords, blockText } from '../public/app/text.js';

const page = (n, text, extra = {}) => ({ page: n, text, big: 'data:image/jpeg;base64,AAAA', small: { mime: 'image/jpeg', base64: 'AAAA' }, ...extra });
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

test('الصفحات المصوّرة بمجموعات وحدها، ومجموعات النص لا تتجاوز حدها', () => {
  const long = Array.from({ length: 300 }, (_, i) => `w${i}`).join(' ');
  const pages = cleanPages([page(1, long), page(2, long), page(3, ''), page(4, ''), page(5, long), page(6, 'x'), page(7, long)]);
  const chunks = chunkPages(pages);
  assert.deepEqual(chunks.map((c) => c.map((p) => p.page)), [[1, 2], [3, 4], [5], [6], [7]]);
  assert.ok(chunks[1].every((p) => p.image) && chunks[0].every((p) => !p.image));
  // بلا Gemini: لا قراءة صور، كل الصفحات نص
  assert.ok(chunkPages(pages, { images: false }).flat().every((p) => !p.image));
});

test('الاحتياط الحرفي: كل كلمات الصفحات موجودة، بعنوان ونقاط وفقرات', () => {
  const pages = cleanPages([page(1, 'Projections\n• The PA view is the standard\nprojection for most patients\n• The AP view magnifies the heart.\nA lateral view localizes lesions.\nIt is taken at 2 m.')]);
  const blocks = rawBlocks(pages);
  assert.equal(blocks[0].t, 'h');
  assert.deepEqual(blocks[1], { ...blocks[1], t: 'ul', items: ['The PA view is the standard projection for most patients', 'The AP view magnifies the heart.'] });
  assert.equal(blocks[2].t, 'p');
  const out = blocks.reduce((n, b) => n + countWords(blockText(b)), 0);
  assert.equal(out, pages[0].words); // ولا كلمة ناقصة
});

test('الترجمة لازم تطابق الكتل: نفس النوع والنقاط والصفوف، وبلا اختصار', () => {
  const src = [
    { t: 'h', level: 2, text: 'Pleural Effusion' },
    { t: 'p', text: 'The first sign of a [[pleural effusion]] on an erect film is blunting of the [[costophrenic angle]] and it appears early.' },
    { t: 'ul', items: ['The [[PA view]] is the standard projection.', 'The [[AP view]] magnifies the heart.'] },
  ];
  const ok = [
    { t: 'h', level: 2, text: 'الانصباب الجنبي (Pleural Effusion)' },
    { t: 'p', text: 'أول علامة على [[pleural effusion]] في الصورة الواقفة هي طمس [[costophrenic angle]] وتظهر مبكراً.' },
    { t: 'ul', items: ['المسقط [[PA view]] هو المسقط المعياري.', 'المسقط [[AP view]] يكبّر ظل القلب.'] },
  ];
  assert.ok(aligned(src, ok, 'ar'));
  assert.equal(aligned(src, ok.slice(0, 2), 'ar'), false, 'كتلة ناقصة');
  assert.equal(aligned(src, [ok[0], ok[1], { t: 'ul', items: ['المسقطان [[PA view]] و[[AP view]].'] }], 'ar'), false, 'نقطتان صارت وحدة');
  assert.equal(aligned(src, [ok[0], { t: 'p', text: 'علامة [[pleural effusion]].' }, ok[2]], 'ar'), false, 'فقرة مختصرة');
  assert.equal(aligned(src, [ok[0], ok[2], ok[1]], 'ar'), false, 'ترتيب مختلف');
});
