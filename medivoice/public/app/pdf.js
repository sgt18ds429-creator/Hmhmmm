// pdf.js — قالب الملزمة: يبني صفحة HTML مستقلة تُحوَّل إلى PDF (A4) بمتصفح Chrome على الخادم،
// أو تُطبع مباشرة من جهاز المستخدم. كل نص يأتي من المستخدم أو من النماذج يُهرَّب قبل إدراجه.
//
// الهوية من اللوكو: تدرّج بنفسجي → أرجواني، مربعات بزوايا مدوّرة، أعمدة الصوت، وخط El Messiri للعناوين.
// الملزمة بلغتين: جزء بلغة المحاضرة ثم جزء مترجم (doc.alt)، وبعدهما الأسئلة والقاموس والمصادر. ويمكن تنزيل
// كل لغة وحدها (opts.lang).
//
// تنسيق «آمن للـ PDF»: لا ظلال مموّهة ولا text-shadow ولا filter ولا أقنعة CSS ولا تدرّجات بألوان شفافة.
// Chrome يطبعها كطبقات بقناع شفافية (SMask)، وعارض PDF في iPhone يرسمها مربعات داكنة فوق النص.
// اختبار test/pdf-safe.test.mjs يمنع رجوعها.

import { inlineRuns, blockText, stripMarkup, isNotes, isPdfMode, MODE_LABEL } from './text.js';
import { creditLine } from './images.js';
import { pagedRuntime } from './paged.js';
import { mindMapParts, MINDMAP_CSS, MM_HEAD, layoutMindMaps } from './mindmap.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cssStr = (s) => String(s ?? '').replace(/[\\"\n\r]/g, ' ').replace(/\s+/g, ' ').trim();

const MONTHS = ['كانون الثاني', 'شباط', 'آذار', 'نيسان', 'أيار', 'حزيران', 'تموز', 'آب', 'أيلول', 'تشرين الأول', 'تشرين الثاني', 'كانون الأول'];
export function fmtDate(iso) {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return '';
  return `${+m[3]} ${MONTHS[+m[2] - 1]} ${m[1]}`;
}
export function fmtDuration(sec) {
  sec = Math.round(sec || 0);
  const h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60);
  if (h) return `${h} س ${m} د`;
  if (m) return `${m} دقيقة`;
  return `${sec} ثانية`;
}
const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function fmtDateEn(iso) {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${+m[3]} ${MONTHS_EN[+m[2] - 1]} ${m[1]}` : '';
}
function fmtDurationEn(sec) {
  sec = Math.round(sec || 0);
  const h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60);
  if (h) return `${h} h ${m} min`;
  if (m) return `${m} min`;
  return `${sec} s`;
}

const arabicRatio = (s) => {
  const ar = (s.match(/[؀-ۿ]/g) || []).length, la = (s.match(/[A-Za-z]/g) || []).length;
  return ar + la ? ar / (ar + la) : 1;
};
/** اتجاه نص: المصطلحات بين [[ ]] لا تُحسب. */
export const dirOf = (text) => (arabicRatio(String(text).replace(/\[\[[^\]]*\]\]/g, '')) >= 0.3 ? 'rtl' : 'ltr');

/**
 * نص بترميز المصطلحات إلى HTML. في النص العربي تُعزل المقاطع الإنجليزية (مثل «(Introduction to Chest X-ray)»)
 * حتى لا تنقلب أقواسها وشرطاتها عند التفاف السطر؛ والقصيرة منها لا تنكسر بين سطرين.
 */
export function inlineHtml(text) {
  const rtl = dirOf(text) === 'rtl';
  const term = (t) => `<span class="t${t.length <= 30 ? ' nw' : ''}">${esc(t)}</span>`;
  const latin = (t) => `<span class="lt${t.length <= 36 ? ' nw' : ''}">${esc(t)}</span>`;
  // المقاطع الإنجليزية المربوطة (AP/PA، [[CT]]/[[MRI]]) تبقى معاً باتجاه إنجليزي داخل السطر العربي
  return inlineRuns(text, rtl).map((r) => (r.group
    ? `<span class="lt${r.text.length <= 36 ? ' nw' : ''}">${r.group.map((x) => (x.term ? term(x.text) : esc(x.text))).join('')}</span>`
    : r.term ? term(r.text) : r.latin ? latin(r.text) : esc(r.text))).join('');
}

/** أعمدة صوت (زخرفة من اللوكو): ارتفاعات متناظرة تشبه الموجة الصوتية */
function soundBars(n = 41, max = 18) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1; // -1 .. 1
    const env = Math.exp(-x * x * 2.2);
    const wave = 0.55 + 0.45 * Math.abs(Math.sin(i * 1.7) * 0.7 + Math.cos(i * 0.9) * 0.3);
    const hgt = Math.max(2.2, max * env * wave);
    const op = (0.35 + 0.65 * env).toFixed(2);
    out.push(`<i style="height:${hgt.toFixed(1)}mm;opacity:${op}"></i>`);
  }
  return out.join('');
}

const GRAD = 'linear-gradient(135deg, #4a2fe0 0%, #8521d5 55%, #c923c1 100%)';

const CSS = `
@page { size: A4; margin: 22mm 17mm 20mm; }
@page :first { margin: 0; }
* { box-sizing: border-box; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; font-family: 'IBM Plex Sans Arabic', 'El Messiri', 'IBM Plex Sans', 'Noto Sans Arabic', sans-serif; font-size: 11.2pt; line-height: 1.95; color: #1d1434; background: #fff; }
.t { font-family: 'IBM Plex Sans', 'IBM Plex Sans Arabic', sans-serif; font-weight: 600; color: #5b21b6; direction: ltr; unicode-bidi: isolate; }
.ltr { direction: ltr; unicode-bidi: isolate; }
.lt { direction: ltr; unicode-bidi: isolate; }
.nw { white-space: nowrap; }
.en { font-family: 'IBM Plex Sans', 'IBM Plex Sans Arabic', sans-serif; line-height: 1.75; }
.en .t { color: #5b21b6; }

/* ── الغلاف: كل طبقة معتمة أو بشفافية ثابتة فقط (لا ظلال ولا أقنعة) ── */
.cover { position: relative; width: 210mm; height: 297mm; overflow: hidden; color: #fff; background: ${GRAD}; break-after: page; page-break-after: always; }
.cover .ghost { position: absolute; width: 150mm; inset-inline-end: -38mm; bottom: -24mm; opacity: .08; }
.cover .ghost img { display: block; width: 100%; height: auto; }
.cover .brand { position: absolute; top: 18mm; inset-inline-start: 18mm; display: flex; align-items: center; gap: 3.4mm; }
.cover .brand .mark { width: 15mm; height: 15mm; display: grid; place-items: center; }
.cover .brand .mark img { display: block; max-width: 100%; max-height: 100%; }
.cover .brand b { display: block; font-family: 'El Messiri', 'IBM Plex Sans Arabic', sans-serif; font-weight: 700; font-size: 19pt; line-height: 1; }
.cover .brand span { display: block; font-family: 'IBM Plex Sans', sans-serif; font-size: 7.6pt; letter-spacing: .22em; color: #e4d6ff; margin-top: 1.6mm; }
.cover .kind { position: absolute; top: 21mm; inset-inline-end: 18mm; font: 600 9.4pt/1 'IBM Plex Sans', sans-serif; letter-spacing: .04em; padding: 2.6mm 5mm; border-radius: 99mm; background: #fff; color: #4a2fe0; }
.cover .head { position: absolute; inset-inline: 18mm; top: 78mm; }
.cover .subject { font-family: 'El Messiri', sans-serif; font-size: 13pt; font-weight: 600; color: #efe6ff; margin-bottom: 4mm; display: flex; align-items: center; gap: 3mm; }
.cover .subject::before { content: ''; width: 9mm; height: 1.1mm; border-radius: 1mm; background: #fff; }
.cover h1 { margin: 0; font-family: 'El Messiri', 'IBM Plex Sans Arabic', 'IBM Plex Sans', sans-serif; font-weight: 700; line-height: 1.45; color: #fff; }
.cover h1 .t { color: #fff; font-weight: 700; }
.cover .alt-title { margin-top: 5mm; font-family: 'IBM Plex Sans', 'IBM Plex Sans Arabic', sans-serif; font-size: 14pt; font-weight: 500; line-height: 1.5; color: #f1e9ff; }
.cover .alt-title .t { color: #fff; }
.cover .bars { position: absolute; inset-inline: 18mm; top: 182mm; height: 22mm; display: flex; align-items: center; justify-content: space-between; gap: 1mm; }
.cover .bars i { display: block; width: 2.1mm; border-radius: 2mm; background: #fff; }
.cover .meta { position: absolute; inset-inline: 18mm; bottom: 40mm; display: grid; grid-template-columns: repeat(3, 1fr); gap: 4mm; }
.cover .meta div { padding: 3.2mm 4.4mm 2.8mm; border-radius: 3.4mm; background: #fff; color: #2a1a4d; }
.cover .meta small { display: block; font-size: 8pt; color: #7c5fc4; margin-bottom: .6mm; }
.cover .meta b { display: block; font-size: 12pt; font-weight: 700; line-height: 1.4; color: #2a1a4d; }
.cover .audit { position: absolute; inset-inline-start: 18mm; bottom: 27mm; display: inline-flex; align-items: center; gap: 2.2mm; font-size: 8.6pt; font-weight: 600; color: #2a1a4d; padding: 1.4mm 4.2mm 1.4mm 4mm; background: #fff; border-radius: 99mm; }
.cover .audit i { flex: none; width: 3.4mm; height: 3.4mm; border-radius: 50%; background: #12b886; position: relative; }
.cover .audit i::after { content: ''; position: absolute; left: 1.2mm; top: .7mm; width: .9mm; height: 1.6mm; border: solid #fff; border-width: 0 .45mm .45mm 0; transform: rotate(45deg); }
.cover .foot { position: absolute; inset-inline: 18mm; bottom: 15mm; font-size: 8pt; color: #eadfff; }

/* ── فاصل اللغة ── */
.part { break-before: page; page-break-before: always; display: flex; align-items: center; justify-content: space-between; gap: 6mm; margin: 0 0 8mm; padding: 6mm 7mm; border-radius: 4.2mm; background: ${GRAD}; color: #fff; break-inside: avoid; page-break-inside: avoid; }
.part b { display: block; font-family: 'El Messiri', 'IBM Plex Sans', sans-serif; font-size: 17pt; font-weight: 700; line-height: 1.3; }
.part span { display: block; font-size: 9.6pt; color: #f3ecff; margin-top: 1mm; }
.part .t { color: #fff; font-weight: 600; }
.part .pbars { display: flex; align-items: center; gap: 1.1mm; flex: none; }
.part .pbars i { display: block; width: 1.7mm; border-radius: 2mm; background: #fff; }

/* ── المتن ── */
main { padding: 0; }
h2 { font-family: 'El Messiri', 'IBM Plex Sans Arabic', 'IBM Plex Sans', sans-serif; font-weight: 700; font-size: 16pt; line-height: 1.45; color: #2a1a4d; margin: 9mm 0 3.5mm; padding-bottom: 2.2mm; border-bottom: .3mm solid #e9e2fb; break-after: avoid; page-break-after: avoid; display: flex; align-items: flex-start; gap: 3.4mm; }
h2 .num { flex: none; width: 8.6mm; height: 8.6mm; border-radius: 2.4mm; background: ${GRAD}; color: #fff; font: 700 10.5pt/8.6mm 'El Messiri', 'IBM Plex Sans', sans-serif; text-align: center; margin-top: 1mm; }
h2 .hx { flex: 1; min-width: 0; }
h2 .t { color: inherit; }
h2.plain::before { content: ''; flex: none; width: 4.6mm; height: 4.2mm; margin-top: 2.6mm; background: ${GRAD}; clip-path: polygon(0 0, 50% 55%, 100% 0, 100% 45%, 50% 100%, 0 45%); }
main > h2:first-child, .pg-body > h2:first-child { margin-top: 0; }
h3 { font-family: 'El Messiri', 'IBM Plex Sans Arabic', sans-serif; font-size: 13pt; font-weight: 700; color: #5b21b6; margin: 6mm 0 2mm; break-after: avoid; page-break-after: avoid; display: flex; align-items: flex-start; gap: 2.4mm; }
h3::before { content: ''; flex: none; width: 3.2mm; height: 2.9mm; margin-top: 2.9mm; background: ${GRAD}; clip-path: polygon(0 0, 50% 55%, 100% 0, 100% 45%, 50% 100%, 0 45%); }
h3 .hx { flex: 1; min-width: 0; }
p { margin: 0 0 3.6mm; orphans: 2; widows: 2; }
/* ترجمة PDF ثنائية: الفقرة الإنجليزية تحت فقرتها العربية */
.tw { font-family: 'IBM Plex Sans', 'IBM Plex Sans Arabic', sans-serif; font-size: 9.8pt; line-height: 1.7; color: #3d3360; background: #f8f5ff; border-inline-start: .8mm solid #cdbcf6; padding: 2mm 3.6mm; margin-top: -1.6mm; margin-bottom: 4.6mm; }
ul.tw, ol.tw { padding: 2mm 3.6mm .6mm; }
table.tw { padding: 0; background: none; border-inline-start-width: .3mm; }
ul, ol { margin: 0 0 3.6mm; padding: 0; list-style: none; }
li { position: relative; padding-inline-start: 6.6mm; margin-bottom: 1.5mm; break-inside: avoid; }
ul > li::before { content: ''; position: absolute; inset-inline-start: 1mm; top: 3.3mm; width: 2.7mm; height: 2.4mm; background: ${GRAD}; clip-path: polygon(0 0, 50% 55%, 100% 0, 100% 45%, 50% 100%, 0 45%); }
ol { counter-reset: n; }
ol > li { counter-increment: n; }
ol > li::before { content: counter(n); position: absolute; inset-inline-start: 0; top: 1.3mm; width: 4.9mm; height: 4.9mm; border-radius: 50%; background: ${GRAD}; color: #fff; font: 600 7.8pt/4.9mm 'IBM Plex Sans', sans-serif; text-align: center; }
.note { margin: 4.4mm 0 5mm; padding: 3mm 4.6mm 3mm 4.4mm; background: #f5f0ff; border-inline-start: 1.3mm solid #c923c1; border-start-end-radius: 3mm; border-end-end-radius: 3mm; break-inside: avoid; }
.note b.tag { display: inline-block; margin-inline-end: 2.4mm; font-size: 8.4pt; font-weight: 700; color: #fff; background: ${GRAD}; padding: 0 2.8mm; line-height: 1.8; border-radius: 99mm; vertical-align: .3mm; }
figure { margin: 6mm 0 7mm; break-inside: avoid; page-break-inside: avoid; text-align: center; }
figure .frame { display: inline-block; max-width: 100%; padding: 2.4mm; border: .35mm solid #ddd2f6; border-radius: 3.2mm; background: #fff; }
figure img { display: block; max-width: 100%; max-height: 98mm; height: auto; margin: 0 auto; border-radius: 1.6mm; }
figcaption { margin-top: 2.8mm; font-size: 9.6pt; line-height: 1.7; color: #2f2550; }
figcaption b { display: inline-block; color: #fff; background: ${GRAD}; font: 700 8pt/1.9 'El Messiri', 'IBM Plex Sans', sans-serif; padding: 0 2.8mm; border-radius: 99mm; margin-inline-end: 2mm; vertical-align: .4mm; }
figcaption small { display: block; font-size: 7.4pt; color: #8a7cab; margin-top: .8mm; }

ul.box { margin: 2mm 0 5mm; padding: 4mm 5mm 2.4mm; border-radius: 3.4mm; border: .5mm solid transparent; background: linear-gradient(#f8f5ff, #f8f5ff) padding-box, ${GRAD} border-box; }
.mcq { margin: 0 0 4.4mm; padding: 3.4mm 4.4mm 2.6mm; border: .3mm solid #e3dbf7; border-radius: 3.2mm; break-inside: avoid; page-break-inside: avoid; }
.mcq .q { font-weight: 600; color: #2a1a4d; margin-bottom: 1.8mm; display: flex; gap: 2.4mm; align-items: flex-start; }
.mcq .q b { flex: none; min-width: 6.6mm; height: 6.6mm; line-height: 6.6mm; text-align: center; border-radius: 2mm; background: ${GRAD}; color: #fff; font: 600 8.5pt/6.6mm 'IBM Plex Sans', sans-serif; margin-top: 1mm; }
.mcq ol { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: 1fr 1fr; gap: .9mm 5mm; counter-reset: none; }
.mcq ol li { padding-inline-start: 7.2mm; margin: 0; font-size: 10.2pt; counter-increment: none; }
.mcq ol li::before { content: attr(data-l); position: absolute; inset-inline-start: 0; top: .3mm; width: 5.3mm; height: 5.3mm; border-radius: 50%; border: .35mm solid #b9aadb; color: #5b21b6; background: #fff; font: 600 8pt/4.8mm 'IBM Plex Sans', 'IBM Plex Sans Arabic', sans-serif; text-align: center; }
table.tbl, table.answers, table.gloss { width: 100%; border-collapse: separate; border-spacing: 0; border: .3mm solid #e3dbf7; border-radius: 3mm; overflow: hidden; margin: 2mm 0 5mm; }
.tbl { font-size: 10pt; line-height: 1.7; }
.tbl th, .answers th, .gloss th { text-align: start; font-weight: 700; color: #fff; background: ${GRAD}; padding: 2mm 2.8mm; vertical-align: bottom; font-size: 9.6pt; }
th .t, .en th .t { color: #fff; }
.tbl td { padding: 1.8mm 2.8mm; vertical-align: top; border-bottom: .25mm solid #ebe5fa; overflow-wrap: anywhere; }
.tbl tr, .answers tr, .gloss tr { break-inside: avoid; page-break-inside: avoid; }
.tbl tbody tr:nth-child(even) td, .gloss tbody tr:nth-child(even) td, .answers tbody tr:nth-child(even) td { background: #faf7ff; }
.tbl tbody tr:last-child td, .gloss tbody tr:last-child td, .answers tbody tr:last-child td { border-bottom: 0; }
.answers { font-size: 9.6pt; line-height: 1.65; }
.answers td { padding: 1.7mm 2.6mm; vertical-align: top; border-bottom: .25mm solid #ebe5fa; }
.answers td.n { width: 10mm; font: 600 9.5pt 'IBM Plex Sans', sans-serif; color: #5b21b6; }
.answers td.a { width: 11mm; font: 700 10pt 'IBM Plex Sans', 'IBM Plex Sans Arabic', sans-serif; color: #2a1a4d; text-align: center; }
/* الخريطة الذهنية بآخر الملزمة (mindmap.js) */
${MINDMAP_CSS}
.mm { font-size: 9.6pt; line-height: 1.5; margin: 0; }
.mmr { font-size: calc(10pt * var(--k, 1)); }
.mm-alt { display: none !important; }
.mm-head { margin-bottom: 3mm; }
.gloss { table-layout: fixed; font-size: 9.7pt; line-height: 1.7; }
.gloss th.en { width: 30%; }
.gloss th.ar { width: 24%; }
.gloss td { padding: 2mm 2.6mm; vertical-align: top; border-bottom: .25mm solid #ebe5fa; overflow-wrap: anywhere; }
.gloss td.ar { font-weight: 600; color: #2a1a4d; }
.sources { font-size: 8.4pt; line-height: 1.7; color: #4a4067; }
.sources li { padding-inline-start: 0; margin-bottom: 2.2mm; }
.sources li::before { display: none; }
.sources a { display: block; color: #5b21b6; text-decoration: none; word-break: break-all; }
.endnote { margin-top: 9mm; padding-top: 3mm; border-top: .25mm solid #e3dbf7; font-size: 8pt; color: #8a7cab; line-height: 1.7; }
.section-break { break-before: page; page-break-before: always; }

/* ── صفحات ثابتة: تُبنى بسكربت paged.js عند التوليد على الخادم ── */
.pg { position: relative; width: 210mm; height: 296mm; overflow: hidden; display: grid; grid-template-rows: 22mm minmax(0, 1fr) 19mm; padding: 0 17mm; background: #fff; break-after: page; page-break-after: always; break-inside: avoid; page-break-inside: avoid; }
.pg:last-of-type { break-after: auto; page-break-after: auto; }
.pg-head { position: relative; display: flex; align-items: center; justify-content: space-between; gap: 10mm; padding: 8mm 0 0; font-size: 8.2pt; line-height: 1.5; white-space: nowrap; }
.pg-head::after { content: ''; position: absolute; inset-inline: 0; bottom: 3.6mm; height: .45mm; border-radius: 1mm; background: ${GRAD}; }
.pg-title { min-width: 0; overflow: hidden; text-overflow: ellipsis; color: #7c6ca3; font-weight: 500; }
.pg-brand { flex: none; display: flex; align-items: center; gap: 2mm; color: #5b21b6; font-family: 'El Messiri', sans-serif; font-weight: 700; font-size: 9.4pt; }
.pg-brand img { width: 5.6mm; height: 5.6mm; object-fit: contain; }
.pg-body { min-height: 0; padding-top: 1mm; }
.pg-body > :first-child { margin-top: 0 !important; }
.pg-body > .section-break, .pg-body > .part { break-before: auto; page-break-before: auto; }
.pg-foot { display: flex; align-items: flex-start; justify-content: center; gap: 1.6mm; padding-top: 5.2mm; font: 600 8.6pt/1 'IBM Plex Sans', sans-serif; color: #5b21b6; direction: ltr; }
.pg-foot b { display: inline-block; min-width: 9mm; padding: 1.3mm 2.6mm; border-radius: 99mm; background: ${GRAD}; color: #fff; text-align: center; }
.pg-foot i { font-style: normal; font-weight: 500; color: #a99bc9; line-height: 1; padding-top: 1.4mm; }
li.cont::before { display: none !important; }
ol > li.cont { counter-increment: none; }
`;

// يُضاف بعد اكتمال بناء الصفحات: الورقة بلا هوامش لأن كل صفحة تحمل هوامشها
const PAGED_CSS = `
@page { size: A4; margin: 0; }
@page { @top-left { content: none; } @top-right { content: none; } @bottom-center { content: none; } }
html, body { background: #fff; }
`;

const PAGED_FONTS = [400, 500, 600, 700].map((w) => `${w} 15px "IBM Plex Sans Arabic"`)
  .concat([400, 500, 600, 700].map((w) => `${w} 15px "IBM Plex Sans"`), ['600 15px "El Messiri"', '700 15px "El Messiri"']);

// JSON آمن داخل <script>
const scriptJson = (v) => JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

const KEYPOINT_HEADINGS = new Set(['أهم النقاط للمراجعة', 'Key points for review']);
const MCQ_HEADINGS = new Set(['أسئلة اختيار من متعدد للمراجعة', 'Self-assessment MCQs']);
const L = ['a', 'b', 'c', 'd'];

/** اللغات المتاحة للتنزيل: لغة الملزمة، ولغة الترجمة إن وُجدت. */
export function pdfLangs(doc) {
  const main = mainLangOf(doc);
  const alt = isNotes(doc.meta?.mode) && doc.alt?.blocks?.length ? doc.alt.lang : null;
  return alt && alt !== main ? [main, alt] : [main];
}
const mainLangOf = (doc) => doc.lang || (dirOf((doc.blocks || []).filter((b) => b.t !== 'fig').map(blockText).join(' ')) === 'ltr' ? 'en' : 'ar');

/** نصوص الغلاف والأقسام الثابتة بلغة الملف */
const LABELS = {
  ar: {
    subject: 'المادة', lecturer: 'التدريسي', date: 'التاريخ', duration: 'مدة التسجيل', words: 'عدد الكلمات', terms: 'المصطلحات',
    audit: (a, g) => `${a ? 'روجعت كاملة مقابل التسجيل' : ''}${a && g ? ' وفُحصت كل صفحاتها' : g ? 'فُحصت كل صفحاتها' : ''} قبل التسليم`,
    foot: (notes) => (notes ? 'شرح مكتوب آلياً من تسجيل المحاضرة. راجعه مع المحاضرة الأصلية قبل الاعتماد عليه.' : 'نص مفرّغ آلياً من تسجيل صوتي. راجعه مع المحاضرة الأصلية قبل الاعتماد عليه.'),
    gloss: 'قاموس المصطلحات', gTerm: 'المصطلح', gAr: 'بالعربية', gDef: 'التعريف', sources: 'مصادر الصور',
    endnote: (notes) => `أُعدّت هذه الملزمة بواسطة ميدي فويز من تسجيل صوتي للمحاضرة. ${notes ? 'كتابة الشرح والترجمة' : 'التفريغ'} والقاموس واختيار الصور تمت آلياً وقد تحتوي أخطاء؛ المرجع النهائي هو المحاضر والمصادر المعتمدة.`,
    date_: fmtDate, dur_: fmtDuration, tag: 'AR', pages: 'صفحات الملف',
    pdfFoot: 'ترجمة آلية لملف PDF المحاضرة، كاملة بلا اختصار. راجعها مع الملف الأصلي قبل الاعتماد عليها.',
    pdfEnd: 'أُعدّت هذه الملزمة بواسطة ميدي فويز من ملف PDF المحاضرة: الترجمة والترتيب تمّا آلياً وقد يحتويان أخطاء، والصور من ملف المحاضرة نفسه؛ المرجع النهائي هو المحاضر والمصادر المعتمدة.',
  },
  en: {
    subject: 'Subject', lecturer: 'Lecturer', date: 'Date', duration: 'Recording', words: 'Words', terms: 'Terms',
    audit: (a, g) => `${a ? 'Fully reviewed against the recording' : ''}${a && g ? ' and every page checked' : g ? 'Every page checked' : ''} before delivery`,
    foot: (notes) => (notes ? 'Notes written automatically from the lecture recording. Review them against the original lecture before relying on them.' : 'Text transcribed automatically from an audio recording. Review it against the original lecture before relying on it.'),
    gloss: 'Glossary of terms', gTerm: 'Term', gAr: 'Arabic', gDef: 'Definition', sources: 'Image sources',
    endnote: (notes) => `This booklet was prepared by MediVoice from an audio recording of the lecture. ${notes ? 'The notes, translation' : 'The transcript'}, glossary and image selection were produced automatically and may contain errors; the lecturer and approved references remain the final authority.`,
    date_: fmtDateEn, dur_: fmtDurationEn, tag: 'EN', pages: 'PDF pages',
    pdfFoot: 'Automatic translation of the lecture PDF, complete and unabridged. Review it against the original file before relying on it.',
    pdfEnd: 'This booklet was prepared by MediVoice from the lecture PDF: the translation and layout were produced automatically and may contain errors, and the images come from the lecture file itself; the lecturer and approved references remain the final authority.',
  },
};

/**
 * @param doc المستند (meta, blocks, alt, terms, duration, stats)
 * @param opts.paged  true عند التوليد على الخادم: يُضاف سكربت يبني صفحات ثابتة بترويسة وأرقام
 * @param opts.images خريطة (معرّف الصورة ← dataUrl) لصور مصغّرة بدل الأصلية
 * @param opts.brand  { logo, logoSmall, mark, cover, head } روابط (data:) لأصول الهوية
 * @param opts.lang   'both' (الافتراضي: اللغتان) أو رمز لغة واحدة ('ar' / 'en') لملف بتلك اللغة وحدها
 * @param opts.screen true لمعاينة الشاشة
 */
export function buildPdfHtml(doc, opts = {}) {
  return buildPdfParts(doc, opts).html;
}

/**
 * مثل buildPdfHtml لكن يرجع أيضاً إعدادات تقسيم الصفحات، لمن يشغّل pagedRuntime بنفسه
 * (الطباعة من جهاز المستخدم: opts.paged = 'external' فلا يُضمَّن السكربت).
 * @returns {{ html: string, pagedCfg: object }}
 */
export function buildPdfParts(doc, opts = {}) {
  const meta = doc.meta || {};
  const notes = isNotes(meta.mode);
  const pdfMode = isPdfMode(meta.mode);
  const mainLang = mainLangOf(doc);
  const alt = notes && doc.alt?.blocks?.length ? doc.alt : null;
  // ملف بلغة واحدة: الملزمة الأصلية وحدها، أو الترجمة وحدها
  const only = opts.lang && opts.lang !== 'both' ? opts.lang : null;
  const altOnly = !!alt && only === alt.lang && only !== mainLang;
  const both = !!alt && !only;
  const fileLang = altOnly ? alt.lang : mainLang;
  const T = LABELS[fileLang === 'en' ? 'en' : 'ar'];
  const title = String((altOnly ? alt.title : '') || meta.title || (fileLang === 'en' ? 'Lecture' : 'محاضرة'));
  const dir = fileLang === 'en' ? 'ltr' : 'rtl';
  const plainTitle = stripMarkup(title);
  const titleSize = plainTitle.length <= 28 ? 36 : plainTitle.length <= 56 ? 29 : plainTitle.length <= 90 ? 24 : 20;
  const brand = opts.brand || {};
  const logoUrl = brand.logo || '/logo.png';
  const figById = new Map(doc.blocks.filter((b) => b.t === 'fig').map((b) => [b.id, b]));

  const sources = [];
  const seenSources = new Set();

  /** يحوّل كتل جزء واحد (لغة واحدة) إلى HTML. الأسئلة تُعرض مرة واحدة في آخر الملزمة. */
  function renderPart(blocks, lang) {
    const en = lang === 'en';
    const cls = en ? ' class="en"' : '';
    const parts = [];
    let figNo = 0, secNo = 0;
    for (const b of blocks) {
      const tw = b.tw ? ' tw' : '';
      const twc = b.tw ? ` class="tw${en ? ' en' : ''}"` : cls;
      if (b.t === 'h') {
        const d = dirOf(b.text);
        if (b.level === 3) parts.push(`<h3${cls} dir="${d}"><span class="hx">${inlineHtml(b.text)}</span></h3>`);
        else if (KEYPOINT_HEADINGS.has(stripMarkup(b.text).trim()) || MCQ_HEADINGS.has(stripMarkup(b.text).trim())) {
          if (MCQ_HEADINGS.has(stripMarkup(b.text).trim())) continue; // عنوان الأسئلة يُبنى مع الأسئلة
          parts.push(`<h2 class="plain${en ? ' en' : ''}" dir="${d}"><span class="hx">${inlineHtml(b.text)}</span></h2>`);
        } else parts.push(`<h2${cls} dir="${d}"><span class="num">${++secNo}</span><span class="hx">${inlineHtml(b.text)}</span></h2>`);
      } else if (b.t === 'p') {
        parts.push(`<p${twc} dir="${dirOf(b.text)}">${inlineHtml(b.text)}</p>`);
      } else if (b.t === 'ul' || b.t === 'ol') {
        const from = b.t === 'ol' && b.start > 1 ? ` style="counter-reset:n ${b.start - 1}"` : '';
        parts.push(`<${b.t}${b.box ? ` class="box${en ? ' en' : ''}"` : twc}${from} dir="${dirOf(b.items.join(' '))}">${b.items.map((i) => `<li>${inlineHtml(i)}</li>`).join('')}</${b.t}>`);
      } else if (b.t === 'table' && b.rows?.length) {
        const cols = b.head.length;
        // خلية مصطلح فقط (مثل [[PA view]]) تتبع اتجاه لغتها، لا الاتجاه العربي الافتراضي
        const cellDir = (t) => (stripMarkup(String(t).replace(/\[\[[^\]]*\]\]/g, '')).trim() ? dirOf(t) : en ? 'ltr' : 'rtl');
        const row = (cells, tag) => `<tr>${Array.from({ length: cols }, (_, c) => `<${tag} dir="${cellDir(cells[c] || '')}">${inlineHtml(cells[c] || '')}</${tag}>`).join('')}</tr>`;
        parts.push(`<table class="tbl${en ? ' en' : ''}${tw}" dir="${dirOf(blockText(b))}"><thead>${row(b.head, 'th')}</thead><tbody>${b.rows.map((r) => row(r, 'td')).join('')}</tbody></table>`);
      } else if (b.t === 'note') {
        const d = dirOf(b.text);
        parts.push(`<div class="note${en ? ' en' : ''}${tw}" dir="${d}"><b class="tag">${d === 'rtl' ? 'مهم' : 'Important'}</b>${inlineHtml(b.text)}</div>`);
      } else if (b.t === 'fig') {
        const src = b.ref ? figById.get(b.ref) : b;
        if (!src?.img?.dataUrl) continue;
        figNo++;
        const d = en ? 'ltr' : dirOf(b.caption || plainTitle);
        const label = d === 'rtl' ? `شكل ${figNo}` : `Figure ${figNo}`;
        if (src.pick && src.pick.source !== 'slides' && !seenSources.has(src.id)) { seenSources.add(src.id); sources.push({ n: figNo, label, ...src.pick }); }
        const srcUrl = opts.images?.[src.id] || src.img.dataUrl;
        parts.push(`<figure${cls}><div class="frame"><img src="${esc(srcUrl)}" alt=""></div><figcaption dir="${d}"><b>${label}</b>${inlineHtml(b.caption || '')}${src.pick ? `<small dir="ltr">${esc(creditLine(src.pick))}</small>` : ''}</figcaption></figure>`);
      }
    }
    return parts;
  }

  const partBanner = (lang, subtitle) => {
    const en = lang === 'en';
    const bars = Array.from({ length: 9 }, (_, i) => `<i style="height:${[3, 6, 9, 12, 14, 12, 9, 6, 3][i]}mm"></i>`).join('');
    return `<div class="part${en ? ' en' : ''}" dir="${en ? 'ltr' : 'rtl'}" data-dir="${en ? 'ltr' : 'rtl'}"><div><b>${en ? 'English edition' : 'النسخة العربية'}</b>${subtitle ? `<span dir="${dirOf(subtitle)}">${inlineHtml(subtitle)}</span>` : ''}</div><div class="pbars">${bars}</div></div>`;
  };

  // أسئلة الاختيار بلغة كل ملف: ملف العربية بالعربي (b.ar، والسؤال اللي ما انترجم يبقى بالإنجليزية)، وملف
  // الإنجليزية بالإنجليزي. الأسئلة في الملزمة الأصلية فقط (الترجمة لا تحملها)، ومفتاح الإجابات واحد بالملفين
  const seenQ = new Set();
  const mcqs = [...doc.blocks, ...(alt?.blocks || [])].filter((b) => b.t === 'mcq' && b.q && Array.isArray(b.opts) && !seenQ.has(b.q) && seenQ.add(b.q));
  const MQ = {
    en: { head: 'Self-assessment MCQs', key: 'Answer key', q: 'Q', a: 'Answer', why: 'Explanation', L },
    ar: { head: 'أسئلة اختيار من متعدد للمراجعة', key: 'مفتاح الإجابات', q: 'السؤال', a: 'الجواب', why: 'التعليل', L: ['أ', 'ب', 'ج', 'د'] },
  };
  const mcqSection = (lang) => {
    if (!mcqs.length) return '';
    const en = lang === 'en';
    const m = MQ[en ? 'en' : 'ar'], d = en ? 'ltr' : 'rtl', c = en ? ' en' : '';
    const tx = (b) => (!en && b.ar?.q && b.ar.opts?.length === 4 ? b.ar : b);
    // خيار هو مصطلح فقط ([[Pneumothorax]]) ياخذ اتجاه سؤاله، حتى ما ينقلب مكانه
    const od = (o, qd) => (stripMarkup(String(o).replace(/\[\[[^\]]*\]\]/g, '')).trim() ? dirOf(o) : qd);
    return `
<h2 class="plain${c} section-break" dir="${d}" data-dir="${d}"><span class="hx">${m.head}</span></h2>
${mcqs.map((b, i) => { const t = tx(b); const ql = dirOf(t.q) === 'ltr' ? MQ.en.L : m.L; return `<div class="mcq${dirOf(t.q) === 'ltr' ? ' en' : ''}" dir="${dirOf(t.q)}"><div class="q"><b>${i + 1}</b><span>${inlineHtml(t.q)}</span></div><ol>${t.opts.map((o, k) => `<li data-l="${ql[k]}" style="position:relative" dir="${od(o, dirOf(t.q))}">${inlineHtml(o)}</li>`).join('')}</ol></div>`; }).join('\n')}
<h2 class="plain${c} section-break" dir="${d}"><span class="hx">${m.key}</span></h2>
<table class="answers${c}" dir="${d}">
  <thead><tr><th>${m.q}</th><th>${m.a}</th><th>${m.why}</th></tr></thead>
  <tbody>${mcqs.map((b, i) => { const t = tx(b); return `<tr><td class="n">${i + 1}</td><td class="a">${esc((dirOf(t.q) === 'ltr' ? MQ.en.L : m.L)[b.ans] || '?')}</td><td dir="${dirOf(t.why || '')}">${inlineHtml(t.why || '')}</td></tr>`; }).join('')}</tbody>
</table>`;
  };

  // الخريطة الذهنية بلغة كل ملف (doc.mindmap فيها اللغتين)، بصفحة جديدة بعد الأسئلة
  const mapSection = (lang) => {
    const parts = notes ? mindMapParts(doc.mindmap, lang) : [];
    if (!parts.length) return '';
    const en = lang === 'en', d = en ? 'ltr' : 'rtl';
    return `<h2 class="plain${en ? ' en' : ''} section-break mm-head" dir="${d}" data-dir="${d}"><span class="hx">${MM_HEAD[en ? 'en' : 'ar']}</span></h2>\n${parts.join('\n')}`;
  };

  // الملف بلغتين: كل جزء أسئلته وخريطته بلغته بعده. الملف بلغة واحدة: الأسئلة ثم الخريطة بآخره
  const body = both
    ? [partBanner(mainLang, ''), ...renderPart(doc.blocks, mainLang), mcqSection(mainLang), mapSection(mainLang),
      partBanner(alt.lang, alt.title || ''), ...renderPart(alt.blocks, alt.lang), mcqSection(alt.lang), mapSection(alt.lang)]
    : altOnly ? renderPart(alt.blocks, alt.lang) : renderPart(doc.blocks, mainLang);
  const mcqHtml = both ? '' : mcqSection(fileLang) + mapSection(fileLang);

  const terms = doc.terms || [];
  const gloss = terms.length ? `
<h2 class="plain section-break" dir="${dir}" data-dir="${dir}"><span class="hx">${T.gloss}</span></h2>
<table class="gloss" dir="${dir}">
  <thead><tr><th class="en">${T.gTerm}</th><th class="ar">${T.gAr}</th><th>${T.gDef}</th></tr></thead>
  <tbody>${terms.map((t) => `<tr><td class="en"><span class="t">${esc(t.en)}</span></td><td class="ar" dir="rtl">${esc(t.ar)}</td><td dir="${dirOf(t.def || '')}">${esc(t.def)}</td></tr>`).join('')}</tbody>
</table>` : '';

  const src = sources.length ? `
<h2 class="plain" dir="${dir}" data-dir="${dir}"><span class="hx">${T.sources}</span></h2>
<ul class="sources" dir="${dir}">${sources.map((s) => `<li><b>${esc(s.label)}:</b> <span dir="ltr" class="ltr">${esc(s.title || '')}</span> — <span dir="ltr" class="ltr">${esc(creditLine(s))}</span>${/^https:\/\//.test(s.page || '') ? `<a dir="ltr" href="${esc(s.page)}">${esc(s.page)}</a>` : ''}</li>`).join('')}</ul>` : '';

  const metaItems = [
    [T.subject, meta.subject], [T.lecturer, meta.lecturer], [T.date, T.date_(meta.date)],
    [T.duration, doc.duration ? T.dur_(doc.duration) : ''], [T.pages, pdfMode && doc.stats?.pages ? String(doc.stats.pages) : ''], [T.words, doc.stats?.words ? doc.stats.words.toLocaleString('en-US') : ''],
    [T.terms, terms.length ? String(terms.length) : ''],
  ].filter(([, v]) => v);

  const header = cssStr(plainTitle).slice(0, 70);
  // الترويسة تتكرر في كل صفحة: نسخة صغيرة من العلامة حتى لا يتضخم الملف
  const headLogo = brand.head || brand.logoSmall || logoUrl;
  const pageHead = `<header class="pg-head"><span class="pg-title" dir="${dirOf(title)}">${esc(plainTitle)}</span><span class="pg-brand" dir="rtl"><img src="${esc(headLogo)}" alt="">ميدي فويز</span></header><div class="pg-body"></div><footer class="pg-foot"><b class="pg-num"></b><i class="pg-total"></i></footer>`;
  const pagedCfg = { dir, firstPage: 2, fonts: PAGED_FONTS, pagedCss: PAGED_CSS, pageHtml: pageHead };
  const paged = opts.paged === true ? `<script>(${pagedRuntime.toString()})(${scriptJson(pagedCfg)}, null, ${layoutMindMaps.toString()});</script>` : '';
  const kindLabel = pdfMode ? `PDF · ${meta.mode === 'pdfbi' ? 'AR + EN' : 'AR'}` : notes ? `${MODE_LABEL[meta.mode] || 'Notes'} · ${both ? 'AR + EN' : T.tag}` : (fileLang === 'en' ? 'Lecture transcript' : 'ملزمة محاضرة');
  const audit = doc.stats?.audit || (doc.stats?.gate && !doc.stats.gate.onOpen);
  // العلامة على الغلاف بلا مربعها (صورة بشفافية، لا قناع CSS)، والعلامة الكبيرة الخافتة خلف البطاقات المعتمة
  const coverMark = brand.cover || logoUrl;
  const ghost = brand.mark ? `<div class="ghost" aria-hidden="true"><img src="${esc(brand.mark)}" alt=""></div>` : '';

  const html = `<!doctype html>
<html lang="${fileLang === 'en' ? 'en' : 'ar'}" dir="${dir}">
<head>
<meta charset="utf-8">
<title>${esc(plainTitle)} — ميدي فويز</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=El+Messiri:wght@600;700&family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&family=IBM+Plex+Sans:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>${CSS}
@page {
  @top-${dir === 'rtl' ? 'right' : 'left'} { content: "${header}"; font: 500 8.2pt 'IBM Plex Sans Arabic', sans-serif; color: #7c6ca3; vertical-align: bottom; padding-bottom: 5mm; }
  @top-${dir === 'rtl' ? 'left' : 'right'} { content: "ميدي فويز · MediVoice"; font: 600 8.2pt 'IBM Plex Sans Arabic', sans-serif; color: #5b21b6; vertical-align: bottom; padding-bottom: 5mm; }
  @bottom-center { content: counter(page); font: 600 9pt 'IBM Plex Sans', sans-serif; color: #5b21b6; vertical-align: top; padding-top: 6mm; }
}
@page :first { @top-left { content: none; } @top-right { content: none; } @bottom-center { content: none; } }
${opts.screen ? '@media screen { body { background: #2a1a4d; } .cover, main { margin: 12px auto; } main { width: 210mm; background: #fff; padding: 23mm 17mm; } }' : ''}
</style>
</head>
<body>
<section class="cover" dir="${dir}">
  ${ghost}
  <div class="brand"><span class="mark"><img src="${esc(coverMark)}" alt=""></span><div><b>ميدي فويز</b><span dir="ltr">MediVoice</span></div></div>
  <div class="kind"><span dir="ltr">${esc(kindLabel)}</span></div>
  <div class="head" dir="${dir}">
    ${meta.subject ? `<div class="subject" dir="${dir}"><span dir="auto">${esc(meta.subject)}</span></div>` : ''}
    <h1 style="font-size:${titleSize}pt" dir="${dirOf(title)}">${inlineHtml(title)}</h1>
    ${both && alt?.title ? `<div class="alt-title" dir="${dirOf(alt.title)}">${inlineHtml(alt.title)}</div>` : ''}
  </div>
  <div class="bars" aria-hidden="true">${soundBars()}</div>
  <div class="meta">${metaItems.map(([k, v]) => `<div><small>${esc(k)}</small><b dir="auto">${esc(v)}</b></div>`).join('')}</div>
  ${audit ? `<div class="audit"><i></i>${T.audit(!!doc.stats?.audit, !!(doc.stats?.gate && !doc.stats.gate.onOpen))}</div>` : ''}
  <div class="foot">${pdfMode ? T.pdfFoot : T.foot(notes)}</div>
</section>
<main id="flow">
${body.join('\n')}
${mcqHtml}
${gloss}
${src}
<div class="endnote" dir="${dir}" data-dir="${dir}">${pdfMode ? T.pdfEnd : T.endnote(notes)}</div>
</main>
${paged}
</body>
</html>`;
  return { html, pagedCfg };
}
