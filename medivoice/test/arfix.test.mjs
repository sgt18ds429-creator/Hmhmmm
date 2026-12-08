// عربي ملفات PDF «المرسومة» (arfix.js): أشكال الحروف بترتيب العرض كانت تطلع بالملزمة حروفاً مقطّعة ومقلوبة.
// الحالات مولّدة بنفس طريقة البرامج اللي تسوي هيج ملفات (تشكيل الحروف ثم ترتيب العرض).
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixArabicText, fixDocArabic } from '../public/app/arfix.js';

const CASES = [
  {
    "ok": "تحضير لقاحات البكتيريا الخيطية (Actinomycetes)",
    "vis": "(Actinomycetes) ﺔﻴﻄﻴﺨﻟﺍ ﺎﻳﺮﻴﺘﻜﺒﻟﺍ ﺕﺎﺣﺎﻘﻟ ﺮﻴﻀﺤﺗ",
    "forms": "ﺗﺤﻀﻴﺮ ﻟﻘﺎﺣﺎﺕ ﺍﻟﺒﻜﺘﻴﺮﻳﺎ ﺍﻟﺨﻴﻄﻴﺔ (Actinomycetes)"
  },
  {
    "ok": "تستخدم البكتيريا الخيطية Actinomycetes في إنتاج البروتين بنسبة 40% من الوزن الجاف.",
    "vis": ".ﻑﺎﺠﻟﺍ ﻥﺯﻮﻟﺍ ﻦﻣ %40 ﺔﺒﺴﻨﺑ ﻦﻴﺗﻭﺮﺒﻟﺍ ﺝﺎﺘﻧﺇ ﻲﻓ Actinomycetes ﺔﻴﻄﻴﺨﻟﺍ ﺎﻳﺮﻴﺘﻜﺒﻟﺍ ﻡﺪﺨﺘﺴﺗ",
    "forms": "ﺗﺴﺘﺨﺪﻡ ﺍﻟﺒﻜﺘﻴﺮﻳﺎ ﺍﻟﺨﻴﻄﻴﺔ Actinomycetes ﻓﻲ ﺇﻧﺘﺎﺝ ﺍﻟﺒﺮﻭﺗﻴﻦ ﺑﻨﺴﺒﺔ 40% ﻣﻦ ﺍﻟﻮﺯﻥ ﺍﻟﺠﺎﻑ."
  },
  {
    "ok": "لا تحتاج إلى ضوء، وتنمو على السليلوز Cellulase في 3 أيام.",
    "vis": ".ﻡﺎﻳﺃ 3 ﻲﻓ Cellulase ﺯﻮﻠﻴﻠﺴﻟﺍ ﻰﻠﻋ ﻮﻤﻨﺗﻭ ،ﺀﻮﺿ ﻰﻟﺇ ﺝﺎﺘﺤﺗ ﻻ",
    "forms": "ﻻ ﺗﺤﺘﺎﺝ ﺇﻟﻰ ﺿﻮﺀ، ﻭﺗﻨﻤﻮ ﻋﻠﻰ ﺍﻟﺴﻠﻴﻠﻮﺯ Cellulase ﻓﻲ 3 ﺃﻳﺎﻡ."
  }
];

test('سطر مرسوم بترتيب العرض: يرجع عربي عادي بترتيبه، والإنجليزي والأرقام والأقواس صحيحة', () => {
  for (const c of CASES) assert.equal(fixArabicText(c.vis), c.ok);
});

test('أشكال مرسومة بالترتيب الصحيح: ترجع حروف عادية فقط', () => {
  for (const c of CASES) assert.equal(fixArabicText(c.forms), c.ok);
});

test('نص عربي سليم وإنجليزي ومختلط: ما يتغير ولا حرف', () => {
  const ok = ['أولاً مثلاً كلا: هذا نص سليم', 'The PA view (posteroanterior) is standard.', ...CASES.map((c) => c.ok), 'الحجم 1.5-2 مايكرون [[Mycelium]]'];
  for (const t of ok) assert.equal(fixArabicText(t), t);
  assert.equal(fixArabicText(ok.join('\n')), ok.join('\n'));
});

test('عربي مقلوب بحروف عادية (بلا أشكال) من قارئ PDF يُعدل، ونص الملزمة المكتوب ما يُمس', () => {
  const ok = 'تستخدم البكتيريا الخيطية في إنتاج البروتين من الوزن الجاف';
  const rev = [...ok].reverse().join('');
  assert.equal(fixArabicText(rev), ok);
  assert.equal(fixArabicText(rev, { base: false }), rev, 'الملزمة: فقط النص اللي بيه أشكال مرسومة');
});

test('ملزمة محفوظة بنص مرسوم: كل كتلها تنصلح (فقرات، نقاط، جداول، تعليقات، النسخة الثانية)، والسليمة ما تتغير', () => {
  const v = CASES[1].vis, ok = CASES[1].ok;
  const doc = {
    meta: { title: CASES[0].vis },
    blocks: [{ t: 'h', text: 'عنوان سليم' }, { t: 'p', text: v }, { t: 'ul', items: [v, 'سليم'] }, { t: 'table', head: [v], rows: [[v, '2']] }, { t: 'fig', caption: v }],
    alt: { blocks: [{ t: 'p', text: v }] },
  };
  assert.equal(fixDocArabic(doc), true);
  assert.equal(doc.meta.title, CASES[0].ok);
  assert.equal(doc.blocks[0].text, 'عنوان سليم');
  assert.equal(doc.blocks[1].text, ok);
  assert.deepEqual(doc.blocks[2].items, [ok, 'سليم']);
  assert.deepEqual(doc.blocks[3].head, [ok]);
  assert.deepEqual(doc.blocks[3].rows, [[ok, '2']]);
  assert.equal(doc.blocks[4].caption, ok);
  assert.equal(doc.alt.blocks[0].text, ok);
  assert.equal(fixDocArabic(doc), false, 'مرة ثانية: ما بقى شي');
});
