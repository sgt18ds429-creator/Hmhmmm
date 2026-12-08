// arfix.js — نص عربي مقروء من ملفات PDF «المرسومة»: كثير من ملفات المحاضرات (من وورد أو برامج قديمة) تخزّن العربي
// بأشكال الحروف المرسومة (ﺗ ﺤ ﻀ — Arabic Presentation Forms) وبترتيب العرض من اليسار لليمين. قارئ PDF ينقله كما هو،
// فيطلع بالملزمة حروفاً مقطّعة ومقلوبة، والنموذج نفسه ما يفهمه فيفشل الشرح.
// هنا: كل سطر فيه هالأشكال يُعرف اتجاهه من شكل أول وآخر حرف بكل كلمة (الكلمة الصحيحة تبدأ بحرف «أولي» وتنتهي
// بحرف «أخير»؛ المقلوبة بالعكس)، والمقلوب يُعدل (والكلمات الإنجليزية والأرقام تبقى بترتيبها)، ثم ترجع الحروف عادية.

const FORMS = /[\uFB50-\uFDFF\uFE70-\uFEFF]/;
const FORMS_G = /[\uFB50-\uFDFF\uFE70-\uFEFF]/g;
// أشكال الحرف أول الكلمة (Initial) وآخرها (Final) — من أسماء Unicode
const INITIAL = new Set('\uFB54\uFB58\uFB5C\uFB60\uFB64\uFB68\uFB6C\uFB70\uFB74\uFB78\uFB7C\uFB80\uFB90\uFB94\uFB98\uFB9C\uFBA2\uFBA8\uFBAC\uFBD5\uFBE6\uFBE8\uFBF8\uFBFB\uFBFE\uFE8B\uFE91\uFE97\uFE9B\uFE9F\uFEA3\uFEA7\uFEB3\uFEB7\uFEBB\uFEBF\uFEC3\uFEC7\uFECB\uFECF\uFED3\uFED7\uFEDB\uFEDF\uFEE3\uFEE7\uFEEB\uFEF3');
const FINAL = new Set('\uFB51\uFB53\uFB57\uFB5B\uFB5F\uFB63\uFB67\uFB6B\uFB6F\uFB73\uFB77\uFB7B\uFB7F\uFB83\uFB85\uFB87\uFB89\uFB8B\uFB8D\uFB8F\uFB93\uFB97\uFB9B\uFB9F\uFBA1\uFBA5\uFBA7\uFBAB\uFBAF\uFBB1\uFE82\uFE84\uFE86\uFE88\uFE8A\uFE8E\uFE90\uFE94\uFE96\uFE9A\uFE9E\uFEA2\uFEA6\uFEAA\uFEAC\uFEAE\uFEB0\uFEB2\uFEB6\uFEBA\uFEBE\uFEC2\uFEC6\uFECA\uFECE\uFED2\uFED6\uFEDA\uFEDE\uFEE2\uFEE6\uFEEA\uFEEE\uFEF0\uFEF2\uFEF6\uFEF8\uFEFA\uFEFC');
const AR_WORD = /[\u0600-\u06FF\uFB50-\uFDFF\uFE70-\uFEFF]+/g;
const LTR_RUN = /[A-Za-z0-9À-ɏ](?:[A-Za-z0-9À-ɏ]|[.,\-\/'\u2019:](?=[A-Za-z0-9À-ɏ]))*/g;
const MIRROR = { '(': ')', ')': '(', '[': ']', ']': '[', '{': '}', '}': '{', '<': '>', '>': '<', '«': '»', '»': '«' };

/** السطر مخزّن بترتيب العرض (مقلوب)؟ تصويت كلماته حسب شكل أول وآخر حرف. */
function visualOrder(line) {
  let logical = 0, visual = 0;
  for (const w of line.match(AR_WORD) || []) {
    const a = w[0], z = w[w.length - 1];
    if (INITIAL.has(a) || FINAL.has(z)) logical++;
    if (FINAL.has(a) || INITIAL.has(z)) visual++;
  }
  if (logical + visual) return visual > logical;
  // بلا أشكال: كلمات تبدأ بـ«ة» أو «ى» (مستحيل بالعربي الصحيح) و«ال» التعريف بآخر الكلمات بدل أولها
  const words = line.match(/[\u0621-\u064A]{2,}/g) || [];
  const impossible = words.filter((w) => /^[\u0629\u0649]/.test(w)).length;
  const back = words.filter((w) => w.endsWith('\u0644\u0627') && w.length >= 4).length;
  const front = words.filter((w) => w.startsWith('\u0627\u0644') || /[\u0629\u0649]$/.test(w)).length;
  return impossible >= 1 && impossible + back >= 3 && impossible + back > front * 2;
}

const reverse = (s) => [...s].reverse().join('');
const formsToLetters = (s) => s.replace(FORMS_G, (c) => c.normalize('NFKC'));

/** أقواس مقلوبة (يبدأ السطر بقوس إغلاق قبل أي فتح): تنعكس */
function fixBrackets(s) {
  const first = s.match(/[()[\]{}]/);
  return first && ')]}'.includes(first[0]) ? s.replace(/[()[\]{}<>«»]/g, (c) => MIRROR[c]) : s;
}

/** سطر واحد. base: يكشف أيضاً العربي المقلوب بحروف عادية (بلا أشكال مرسومة) */
export function fixArabicLine(line, base = true) {
  if (!line) return line;
  const forms = FORMS.test(line);
  if (!forms && (!base || !/[\u0621-\u064A]/.test(line))) return line;
  let s = line;
  if (visualOrder(s)) {
    s = reverse(s).replace(LTR_RUN, reverse);
    s = s.replace(/[()[\]{}<>«»]/g, (c) => MIRROR[c]);
  } else if (forms) {
    s = fixBrackets(s);
  } else {
    return line;
  }
  return formsToLetters(s).replace(/[ \t]{2,}/g, ' ');
}

/**
 * نص كامل (سطر سطر). نص بلا عربي مرسوم أو مقلوب يرجع كما هو.
 * base: العربي المقلوب بحروف عادية يُكشف أيضاً (لقارئ PDF فقط؛ نص الملزمة المكتوب ما يُمس إلا إذا بيه أشكال مرسومة)
 */
export function fixArabicText(text, { base = true } = {}) {
  if (!text || typeof text !== 'string' || !/[\u0600-\u06FF\uFB50-\uFDFF\uFE70-\uFEFF]/.test(text)) return text;
  if (!base && !FORMS.test(text)) return text;
  return text.split('\n').map((l) => fixArabicLine(l, base)).join('\n');
}

/** ملزمة محفوظة فيها نص مرسوم: تُصلَح كل نصوص كتلها (والنسخة الثانية). يرجع true إذا تغيّر شي. */
export function fixDocArabic(doc) {
  let changed = false;
  const fix = (s) => { const t = fixArabicText(s, { base: false }); if (t !== s) changed = true; return t; };
  const walk = (blocks) => {
    for (const b of blocks || []) {
      if (typeof b.text === 'string') b.text = fix(b.text);
      if (typeof b.caption === 'string') b.caption = fix(b.caption);
      if (Array.isArray(b.items)) b.items = b.items.map((x) => (typeof x === 'string' ? fix(x) : x));
      if (Array.isArray(b.head)) b.head = b.head.map((x) => (typeof x === 'string' ? fix(x) : x));
      if (Array.isArray(b.rows)) b.rows = b.rows.map((r) => (Array.isArray(r) ? r.map((x) => (typeof x === 'string' ? fix(x) : x)) : r));
    }
  };
  walk(doc.blocks);
  walk(doc.alt?.blocks);
  walk(doc.transcript);
  if (doc.meta?.title) doc.meta.title = fix(doc.meta.title);
  return changed;
}
