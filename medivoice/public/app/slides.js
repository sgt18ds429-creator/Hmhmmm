// slides.js — قراءة ملف PDF المحاضرة في المتصفح (pdf.js): نص كل صفحة، وصورة مصغّرة لفحص الأشكال بالنظر،
// وصورة كبيرة تُقصّ منها الأشكال التي تُوضع في الملزمة. كل شيء يبقى على جهاز المستخدم.

import { fixArabicText } from './arfix.js';

const BIG = 1400;   // عرض الصورة الكبيرة (للقص)
const SMALL = 640;  // عرض المصغّرة (للفحص بالنظر)

// آيفون وآيباد (Safari وكل متصفحاتها): ذاكرة الصفحة محدودة، وملف كبير (29 صفحة صور) كان يطفّي الصفحة
// («A problem repeatedly occurred») فترجع للبداية وتعيد نفس القراءة وتطفي مرة ثانية. عليها رسم أصغر،
// ولوحة رسم واحدة تُعاد وتُفرّغ، وتفريغ ذاكرة قارئ PDF كل كم صفحة، واستراحة بين الصفحات.
const IOS = typeof navigator !== 'undefined' && (/iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
const BIG_W = IOS ? 1100 : BIG;
const MAX_AREA = IOS ? 2_000_000 : 4_500_000; // أقصى بكسلات لوحة الرسم

// انطفاء الصفحة أثناء القراءة (ذاكرة الجهاز خلصت) ما يرمي خطأ: الصفحة تنغلق وترجع من البداية. لذلك نكتب علامة
// قبل القراءة ونمسحها بعدها؛ علامة باقية = آخر قراءة لنفس الملف انطفت، فتُقرأ هالمرة أخف، وإذا انطفت مرة ثانية
// فبأخف شي (صور الصفحات صغيرة والصور العملاقة تُترك). هكذا ما تتكرر دوامة الانطفاء على نفس الملف.
const LEVELS = [
  { bigW: BIG_W, area: MAX_AREA, image: 40_000_000 },
  { bigW: Math.min(BIG_W, 850), area: 1_200_000, image: 16_000_000 },
  { bigW: 640, area: 700_000, image: 10_000_000 },
];
const MARK = 'mv-pdf-reading';
const DAY = 86_400_000;
export function readLevel(file, store = globalThis.localStorage, now = Date.now()) {
  const id = `${file.name || ''}|${file.size || 0}`;
  let level = 0;
  try {
    const m = JSON.parse(store.getItem(MARK) || 'null');
    if (m && m.id === id && now - m.at < DAY) level = Math.min(LEVELS.length - 1, (m.level || 0) + 1);
    store.setItem(MARK, JSON.stringify({ id, level, at: now }));
  } catch { /* تخزين ممنوع: قراءة عادية */ }
  return level;
}
export function readDone(store = globalThis.localStorage) { try { store.removeItem(MARK); } catch {} }

let lib = null;
async function pdfjs(build) {
  if (!lib) {
    // قارئ PDF يحتاج متصفحاً حديثاً (Safari 16.4 أو أحدث): فشل تحميله يُبلَّغ برسالة واضحة لا بخطأ عام
    try {
      lib = await import(`/app/pdfjs.js?v=${encodeURIComponent(build || '')}`);
    } catch (e) {
      throw new SlidesError('slides_unsupported', String(e?.message || e));
    }
    lib.GlobalWorkerOptions.workerSrc = `/app/pdfjs.worker.js?v=${encodeURIComponent(build || '')}`;
  }
  return lib;
}

function pageText(content) {
  // نجمع الأسطر حسب موضعها العمودي حتى يبقى ترتيب السلايد مفهوماً. داخل السطر تُرتّب القطع حسب موضعها الأفقي:
  // من اليمين لليسار إذا السطر عربي. ملفات كثيرة تكتب العربي حرفاً حرفاً أو كلمة كلمة بترتيب العرض، فكان يطلع مقلوباً
  const lines = [];
  let cur = null;
  for (const it of content.items) {
    if (!('str' in it)) continue;
    const y = it.transform[5];
    const hgt = Math.abs(it.height || it.transform[3] || 10);
    // نفس السطر: فرق الارتفاع أقل من نص حجم الخط (خط إنجليزي أو حركة «ً» على خط أساس مختلف قليلاً)
    if (!cur || Math.abs(y - cur.y) > Math.max(3, Math.min(hgt, cur.h) * 0.45)) { cur = { y, h: hgt, items: [] }; lines.push(cur); }
    if (it.str) cur.items.push({ s: it.str, x: it.transform[4], w: it.width || 0, h: Math.abs(it.height || it.transform[3] || 10) });
    if (it.hasEOL) cur = null;
  }
  const out = [];
  for (const l of lines) {
    if (!l.items.length) continue;
    const all = l.items.map((i) => i.s).join('');
    const rtl = (all.match(/[\u0600-\u06FF\uFB50-\uFDFF\uFE70-\uFEFF]/g) || []).length > (all.match(/[A-Za-z]/g) || []).length;
    const items = [...l.items].sort((a, b) => (rtl ? b.x - a.x : a.x - b.x));
    let text = '', prev = null;
    for (const it of items) {
      if (prev) {
        const gap = rtl ? prev.x - (it.x + it.w) : it.x - (prev.x + prev.w);
        // فراغ بين القطع إذا بينها مسافة (أو ما نعرف عرضها)، لا بين حروف الكلمة الوحدة
        if ((!prev.w || !it.w || gap > Math.min(prev.h, it.h) * 0.12) && !/\s$/.test(text) && !/^\s/.test(it.s)) text += ' ';
      }
      text += it.s;
      prev = it;
    }
    out.push(text);
  }
  // عربي «مرسوم» (أشكال الحروف بترتيب العرض) يرجع نصاً عادياً بترتيبه الصحيح
  return fixArabicText(out.join('\n').replace(/[ \t]+/g, ' ').replace(/ ([\u064B-\u0652])/g, '$1').replace(/\n{2,}/g, '\n').trim());
}

/** صورة JPEG بعرض محدد. scratch: لوحة مساعدة تُعاد لكل الصفحات بدل لوحة جديدة لكل صورة (تتراكم بذاكرة Safari) */
function jpeg(canvas, width, quality, scratch) {
  const k = Math.min(1, width / canvas.width);
  if (k === 1) return canvas.toDataURL('image/jpeg', quality);
  const c = scratch;
  c.width = Math.round(canvas.width * k); c.height = Math.round(canvas.height * k);
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(canvas, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', quality);
}

export class SlidesError extends Error { constructor(code, message) { super(message || code); this.code = code; } }

/**
 * يقرأ ملف PDF ويرجع صفحاته.
 * @returns {Promise<{ pages: [{ page, text, big, small:{mime, base64} }], count }>}
 */
export async function readSlides(file, { build = '', onProgress = () => {}, signal, maxPages = 160 } = {}) {
  const { getDocument } = await pdfjs(build);
  const lv = LEVELS[readLevel(file)];
  // خروج عادي من الصفحة (تحديث أو إغلاق) ليس انطفاءً: تُمسح العلامة. الانطفاء ما يمر من هنا
  const leave = () => readDone();
  globalThis.addEventListener?.('pagehide', leave);
  try {
    return await readPages(file, lv, getDocument, { onProgress, signal, maxPages });
  } finally {
    globalThis.removeEventListener?.('pagehide', leave);
    readDone();
  }
}

async function readPages(file, lv, getDocument, { onProgress, signal, maxPages }) {
  const data = new Uint8Array(await file.arrayBuffer());
  let pdf;
  try {
    // صورة واحدة داخل الملف أكبر من 40 مليون بكسل ما تُفك (تأكل الذاكرة كلها)؛ الصور العادية والممسوحة أصغر بكثير
    pdf = await getDocument({ data, isEvalSupported: false, disableFontFace: false, maxImageSize: lv.image, ...(IOS ? { canvasMaxAreaInBytes: lv.area * 4 } : {}) }).promise;
  } catch (e) {
    throw new SlidesError(/password/i.test(String(e?.name || e)) ? 'password' : 'bad_pdf', String(e?.message || e));
  }
  const count = pdf.numPages;
  if (count > maxPages) throw new SlidesError('too_many', `${count} pages`);
  const pages = [];
  const canvas = document.createElement('canvas');
  const scratch = document.createElement('canvas');
  const g = canvas.getContext('2d', { willReadFrequently: false });
  try {
    for (let i = 1; i <= count; i++) {
      if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
      const page = await pdf.getPage(i);
      const text = pageText(await page.getTextContent()).slice(0, 6000);
      const base = page.getViewport({ scale: 1 });
      // بعرض الصورة الكبيرة، وبلا تجاوز مساحة معقولة (صفحة طويلة أو بقياس غريب ما تصير لوحة عملاقة)
      const scale = Math.min(lv.bigW / base.width, 2.6, Math.sqrt(lv.area / (base.width * base.height)));
      const vp = page.getViewport({ scale });
      canvas.width = Math.round(vp.width); canvas.height = Math.round(vp.height);
      g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: g, viewport: vp, canvas }).promise;
      const big = jpeg(canvas, lv.bigW, IOS ? 0.78 : 0.82, scratch);
      const smallUrl = jpeg(canvas, SMALL, 0.7, scratch);
      pages.push({ page: i, text, big, w: canvas.width, h: canvas.height, small: { mime: 'image/jpeg', base64: smallUrl.slice(smallUrl.indexOf(',') + 1) } });
      page.cleanup();
      if (IOS && i % 4 === 0) await pdf.cleanup().catch(() => {});
      onProgress(i, count);
      await new Promise((r) => setTimeout(r, IOS ? 30 : 0)); // نفَس للمتصفح يفرّغ الذاكرة
    }
  } finally {
    // تفريغ اللوحات فوراً (Safari ما يحررها لحد ما يجي دورها)
    canvas.width = canvas.height = 0;
    scratch.width = scratch.height = 0;
    await pdf.destroy().catch(() => {});
  }
  if (!pages.some((p) => p.text.length > 20)) {
    // سلايدات مصوّرة بلا نص: يُستخرج نصها بالنظر لاحقاً إن لزم؛ الآن نعلّمها فقط
    pages.forEach((p) => { p.scanned = true; });
  }
  return { pages, count };
}
