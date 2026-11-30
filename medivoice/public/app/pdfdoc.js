// pdfdoc.js — ملف PDF المحاضرة ← ملزمة مترجمة كاملة بلا اختصار، بصور المحاضرة نفسها.
//
// نوعان (meta.mode):
//   pdfar  عربي: نص المحاضرة كله بالعربي، والمصطلحات الطبية تبقى بالإنجليزية [[ ]]
//   pdfbi  عربي + English: كل فقرة بالعربي وتحتها نفس الفقرة بالإنجليزية من المحاضرة نفسها
//
// كل شيء على جهاز الطالب: قراءة الملف وقص الصور (slides.js و io.cropImage). الخادم يمرّر طلبات النماذج فقط،
// مثل أي محاضرة صوتية، فلا حمل إضافي عليه.
//
// الخطوات لكل مجموعة صفحات (بالتوازي):
//   1) ترتيب النص المستخرج بلغته كما هو (عناوين ونقاط وجداول) مع مواضع الصور: إعادة تنسيق فقط، ويُفحص أن عدد
//      كلماته لا ينقص عن نص الصفحات، وإلا يُعاد، وإذا فشل يُبنى من نص الصفحات نفسه حرفياً (لا يضيع شيء)
//   2) ترجمة كل مجموعة كتل بطلب واحد، ويُفحص أن الترجمة بنفس الكتل بالضبط (نوعها وعدد نقاطها وصفوفها) وليست أقصر
//      من الأصل، وإلا تُعاد، ثم كتلة كتلة. هكذا تتقابل كل فقرة عربية مع فقرتها الإنجليزية

import { Engine, PipelineError, detectSlideFigures, mapLimit, isFatal } from './pipeline.js';
import { parseMarkup, blocksToMarkup, blockText, countWords, uid, langOf, stripMarkup, collapseMarkup, repetitionScore, isPdfMode } from './text.js';
import { pdfStructurePrompt, translatePrompt } from './prompts.js';

export { isPdfMode };

const TEXT_TYPES = new Set(['h', 'p', 'ul', 'ol', 'table', 'note']);
const CHUNK_WORDS = 650;      // كلمات نص الصفحات لكل طلب ترتيب
const CHUNK_PAGES = 8;
const CHUNK_IMAGES = 4;       // صفحات مصوّرة (بلا نص) لكل طلب
const GROUP_WORDS = 380;      // كلمات كل طلب ترجمة
const SCANNED = 8;            // صفحة أقل من هذا العدد من الكلمات تُقرأ من صورتها
const LABEL = 'أترجم المحاضرة كاملة بدون اختصار'; // عبارة شاشة التقدم

const words = (blocks) => blocks.reduce((n, b) => n + (TEXT_TYPES.has(b.t) ? countWords(blockText(b)) : 0), 0);
const cleanModelText = (t) => String(t || '').replace(/\r/g, '').replace(/^```[a-z]*\n?|```\s*$/gim, '').replace(/^<<<\n?|\n?>>>$/g, '').trim();

// ───────────── نص الصفحات ─────────────

const PAGE_NO = /^\s*(?:page|slide|صفحة|ص)?\s*[\d٠-٩]{1,3}\s*(?:(?:\/|of|من)\s*[\d٠-٩]{1,3})?\s*$/i;
const lineKey = (s) => s.toLowerCase().replace(/[\d٠-٩]+/g, '#').replace(/\s+/g, ' ').trim();

/** نص كل صفحة بلا أرقام الصفحات والترويسات والتذييلات المكررة في أغلب الصفحات. */
export function cleanPages(pages) {
  const seen = new Map();
  for (const p of pages) {
    for (const k of new Set(String(p.text || '').split('\n').map(lineKey).filter((k) => k && k.length < 90))) seen.set(k, (seen.get(k) || 0) + 1);
  }
  const limit = Math.max(3, Math.ceil(pages.length * 0.4));
  return pages.map((p) => {
    const lines = String(p.text || '').split('\n').map((l) => l.trim()).filter((l) => l && !PAGE_NO.test(l) && !(pages.length >= 4 && (seen.get(lineKey(l)) || 0) >= limit));
    const text = lines.join('\n');
    return { page: p.page, text, words: countWords(text), big: p.big, small: p.small };
  });
}

/**
 * صفحات متتالية في مجموعات (نحو 650 كلمة). الصفحات المصوّرة (بلا نص) بمجموعات وحدها (4 لكل طلب): مجموعات النص
 * تُقارن كلماتها بنص صفحاتها بدقة، ونص الصورة لا يُعرف طوله مسبقاً فلا يغطي على نقص بمجموعة نص.
 */
export function chunkPages(pages, { images = true } = {}) {
  const out = [];
  let cur = [], n = 0, kind = null;
  for (const p of pages) {
    const image = images && p.words < SCANNED && !!p.big;
    const k = image ? 'image' : 'text';
    if (cur.length && (k !== kind || (image ? cur.length >= CHUNK_IMAGES : n + p.words > CHUNK_WORDS || cur.length >= CHUNK_PAGES))) { out.push(cur); cur = []; n = 0; }
    cur.push({ ...p, image });
    n += p.words; kind = k;
  }
  if (cur.length) out.push(cur);
  return out;
}

const BULLET = /^(?:[-–•●▪■◦○➢➤►✓✔*]|o(?=\s)|[\d٠-٩]{1,2}[.)])\s*/;
/** احتياط أخير: كتل من نص الصفحات نفسه حرفياً (عنوان الصفحة، نقاطها، فقراتها)، فلا تضيع كلمة. */
export function rawBlocks(chunk) {
  const blocks = [];
  for (const p of chunk) {
    const lines = p.text.split('\n').map((l) => l.trim()).filter(Boolean);
    let para = null, list = null;
    lines.forEach((line, i) => {
      if (i === 0 && countWords(line) <= 12 && !/[.:؟?!]$/.test(line) && lines.length > 1) { blocks.push({ t: 'h', level: 2, text: line }); return; }
      if (BULLET.test(line)) {
        para = null;
        const item = line.replace(BULLET, '').trim();
        if (!item) return;
        if (!list) { list = { t: 'ul', items: [] }; blocks.push(list); }
        list.items.push(item);
        return;
      }
      // سطر يكمل جملة السطر السابق (بلا نقطة بآخره): يلتحق به
      if (list && list.items.length && !/[.:؟?!]$/.test(list.items[list.items.length - 1]) && /^[a-z(]/.test(line)) { list.items[list.items.length - 1] += ` ${line}`; return; }
      list = null;
      if (para && !/[.:؟?!]$/.test(para.text)) para.text += ` ${line}`;
      else { para = { t: 'p', text: line }; blocks.push(para); }
    });
  }
  return blocks.map((b) => ({ id: uid(), ...b }));
}

// ───────────── 1) ترتيب الصفحات بلغتها ─────────────

async function structureChunk(engine, chunk, figures) {
  const src = chunk.reduce((n, p) => n + p.words, 0);
  const hasImages = chunk.some((p) => p.image);
  for (let attempt = 0; attempt < 2; attempt++) {
    engine.check();
    const { system, user } = pdfStructurePrompt(chunk, figures, { strict: attempt > 0 });
    let r;
    if (hasImages && engine.hasGemini) {
      const parts = [{ text: user }];
      for (const p of chunk) if (p.image) { parts.push({ text: `Page ${p.page} image:` }); parts.push({ inline_data: { mime_type: 'image/jpeg', data: p.big.slice(p.big.indexOf(',') + 1) } }); }
      r = await engine.gemini({ system, parts, maxTokens: 16000, lite: attempt === 0, thinking: 'low', patienceMs: 180_000 });
    } else {
      r = await engine.write({ system, user, maxTokens: 16000, groqTokens: 6000, thinking: 'low', lite: attempt === 0, patienceMs: 120_000 });
    }
    if (!r?.text || r.blocked || r.truncated) continue;
    const text = cleanModelText(r.text);
    if (repetitionScore(text) > 0.3) continue;
    const blocks = parseMarkup(collapseMarkup(text).text).filter((b) => TEXT_TYPES.has(b.t) || b.t === 'slidereq').map((b) => ({ id: uid(), ...b }));
    const out = words(blocks);
    if (!blocks.length) continue;
    // صفحات مصوّرة: لا نص نقارن به، يكفي أن يخرج نص
    if (hasImages) return blocks;
    if (out >= src * 0.85 && out <= src * 1.8 + 40) return blocks;
  }
  return null;
}

// ───────────── 2) الترجمة كتلة مقابل كتلة ─────────────

/** الترجمة بنفس الكتل بالضبط، ولا كتلة أقصر بكثير من أصلها. */
export function aligned(src, out, to) {
  if (src.length !== out.length) return false;
  // العربية أقل كلمات من الإنجليزية لنفس المعنى (لا أدوات تعريف منفصلة)، والعكس
  const [minBlock, minAll] = to === 'ar' ? [0.42, 0.55] : [0.6, 0.75];
  let a = 0, b = 0;
  for (let i = 0; i < src.length; i++) {
    const s = src[i], o = out[i];
    if (s.t !== o.t) return false;
    if (s.items && s.items.length !== o.items?.length) return false;
    if (s.t === 'table' && (s.rows.length !== o.rows.length || s.head.length !== o.head.length)) return false;
    const ws = countWords(blockText(s)), wo = countWords(blockText(o));
    if (ws >= 8 && wo < ws * minBlock) return false;
    a += ws; b += wo;
  }
  return b >= a * minAll && b <= a * 3 + 20;
}

async function translateOnce(engine, blocks, { to, meta, strong }) {
  const { system, user } = translatePrompt(blocksToMarkup(blocks), { to, meta });
  const r = await engine.write({ system, user, maxTokens: 12000, groqTokens: 5000, thinking: 'minimal', lite: !strong, patienceMs: 90_000 });
  if (!r?.text || r.blocked || r.truncated) return null;
  const text = cleanModelText(r.text);
  if (repetitionScore(text) > 0.3) return null;
  return parseMarkup(collapseMarkup(text).text).filter((b) => TEXT_TYPES.has(b.t));
}

/** كتلة وحدها: فقرة خرجت عدة فقرات تُجمع، والنوع يبقى نوع الأصل. */
function coerce(src, out) {
  if (!out?.length) return null;
  if (out.length === 1 && out[0].t === src.t) return out[0];
  if (src.t === 'p' || src.t === 'note' || src.t === 'h') {
    const text = out.map((b) => (b.items ? b.items.join(' ') : blockText(b))).join(' ').trim();
    return text ? { ...src, text } : null;
  }
  if (src.items) {
    const items = out.flatMap((b) => b.items || (b.text ? [b.text] : []));
    return items.length === src.items.length ? { ...src, items } : null;
  }
  return null;
}

/** يترجم مجموعة كتل ويرجع ترجمة كل كتلة بنفس ترتيبها (أو الأصل نفسه لكتلة تعذّرت، معلَّمة keep). */
async function translateGroup(engine, blocks, { to, meta }) {
  for (const strong of [false, true]) {
    engine.check();
    const out = await translateOnce(engine, blocks, { to, meta, strong });
    if (out && aligned(blocks, out, to)) return out.map((b, i) => ({ ...b, level: blocks[i].level, start: blocks[i].start }));
  }
  // كتلة كتلة: لا اختلاف بالترتيب ممكن
  return mapLimit(blocks, 2, async (b) => {
    for (const strong of [false, true]) {
      engine.check();
      const one = coerce(b, await translateOnce(engine, [b], { to, meta, strong }));
      if (one && aligned([b], [one], to)) return { ...one, level: b.level, start: b.start };
    }
    return { ...b, keep: true };
  });
}

function groupBlocks(blocks) {
  const out = [];
  let cur = [], n = 0;
  for (const b of blocks) {
    const w = countWords(blockText(b));
    if (cur.length && n + w > GROUP_WORDS) { out.push(cur); cur = []; n = 0; }
    cur.push(b); n += w;
  }
  if (cur.length) out.push(cur);
  return out;
}

// ───────────── الصور ─────────────

/** طلبات @slide ← أشكال مقصوصة من صفحاتها (كل شكل مرة واحدة). الأشكال التي لم يُحدَّد موضعها تُضاف بعد نص مجموعتها. */
async function placeFigures(blocks, chunk, figs, io) {
  const left = new Map(chunk.map((p) => [p.page, figs.filter((f) => f.page === p.page)]));
  const fig = async (f) => {
    const page = chunk.find((p) => p.page === f.page);
    if (!page?.big || !io.cropImage) return null;
    try {
      const img = await io.cropImage(page.big, f.box);
      if (!img?.dataUrl) return null;
      return { id: uid(), t: 'fig', caption: f.what || '', query: '', kind: f.kind, pick: { id: `slide:${f.page}`, source: 'slides', title: `صفحة ${f.page}`, license: 'من ملف المحاضرة', page: '' }, candidates: [], img };
    } catch { return null; }
  };
  const out = [];
  for (const b of blocks) {
    if (b.t !== 'slidereq') { out.push(b); continue; }
    const f = left.get(b.page)?.shift();
    if (!f) continue;
    const fb = await fig(f);
    if (fb) out.push(fb);
  }
  for (const list of left.values()) for (const f of list) { const fb = await fig(f); if (fb) out.push(fb); }
  return out;
}

// ───────────── المحاضرة كاملة ─────────────

/**
 * @param slides ناتج readSlides: { pages: [{ page, text, big, small }] }
 * @param meta { mode: 'pdfar'|'pdfbi', title, subject, lecturer, date }
 */
export async function runPdfLecture({ slides, meta, caps, io, emit = () => {}, signal }) {
  if (!caps.groq && !caps.gemini) throw new PipelineError('no_engine', 'link a key first');
  const engine = new Engine(io, caps, emit, signal);
  engine.budgetMs = 30 * 60_000; // الترجمة الكاملة هي المطلوب نفسه: لا يُترك شيء بسبب الوقت
  const pages = cleanPages(slides.pages);
  if (!engine.hasGemini && !pages.some((p) => p.words >= SCANNED)) throw new PipelineError('pdf_no_text', 'scanned pdf needs gemini');
  const total = pages.reduce((n, p) => n + p.words, 0);
  const from = langOf(pages.map((p) => p.text).join(' ')) === 'en' ? 'en' : 'ar';
  const bi = meta.mode === 'pdfbi';
  // الترجمة المطلوبة: عربي من محاضرة إنجليزية، أو إنجليزي لملف عربي بالنوع الثنائي فقط
  const to = from === 'en' ? 'ar' : bi ? 'en' : null;

  // صور المحاضرة: فحص واحد بالنظر لكل الصفحات (تعليقاتها بالعربي)
  emit({ type: 'notes', stage: 'slides', pages: pages.length, label: LABEL });
  let figs = [];
  if (engine.hasGemini) {
    try { figs = await detectSlideFigures(engine, pages, 'ar'); } catch (e) { if (isFatal(e)) throw e; figs = []; }
  }

  const chunks = chunkPages(pages, { images: engine.hasGemini });
  emit({ type: 'notes', stage: 'write', total: chunks.length, label: LABEL });
  const par = engine.hasGemini ? Math.min(6, 2 + 2 * engine.par) : 2;
  const stats = { raw: 0, kept: 0 };
  let done = 0;
  const parts = await mapLimit(chunks, par, async (chunk, index) => {
    emit({ type: 'section', stage: 'write', index, total: chunks.length });
    const chunkFigs = figs.filter((f) => chunk.some((p) => p.page === f.page));
    let src = null;
    try { src = await structureChunk(engine, chunk, chunkFigs); } catch (e) { if (isFatal(e)) throw e; }
    if (!src) { src = rawBlocks(chunk); stats.raw++; }
    // ترجمة الكتل النصية، وكل كتلة تعرف ترجمتها
    const textBlocks = src.filter((b) => TEXT_TYPES.has(b.t));
    const twin = new Map();
    if (to) {
      for (const g of groupBlocks(textBlocks)) {
        let tr;
        try { tr = await translateGroup(engine, g, { to, meta }); } catch (e) { if (isFatal(e)) throw e; tr = g.map((b) => ({ ...b, keep: true })); }
        g.forEach((b, i) => { const t = tr[i]; if (t.keep) { stats.kept++; return; } const { keep, ...rest } = t; twin.set(b, { ...rest, id: uid() }); });
      }
    }
    const placed = await placeFigures(src, chunk, chunkFigs, io);
    const blocks = [];
    for (const b of placed) {
      if (!TEXT_TYPES.has(b.t)) { blocks.push(b); continue; }
      const t = twin.get(b);
      // كتلة تعذّرت ترجمتها (نادر جداً): تبقى بلغتها مرة واحدة، بلا نقص ولا تكرار
      const ar = from === 'ar' ? b : t || b;
      const en = from === 'en' ? b : t;
      blocks.push(ar);
      // الثنائي: الإنجليزية تحت عربيتها (العنوان العربي فيه الإنجليزي بين قوسين، فلا يتكرر)
      if (bi && t && b.t !== 'h') blocks.push({ ...en, id: uid(), tw: 1 });
    }
    emit({ type: 'section', stage: 'done', index, total: chunks.length, done: ++done, markup: blocksToMarkup(blocks.filter((b) => !b.tw && TEXT_TYPES.has(b.t)).slice(0, 14)) });
    return blocks;
  });

  const blocks = parts.flat().map((b) => ({ ...b, id: b.id || uid() }));
  if (!blocks.some((b) => TEXT_TYPES.has(b.t))) throw new PipelineError('pdf_no_text', 'no text');
  emit({ type: 'stage', name: 'done' });
  const firstHead = blocks.find((b) => b.t === 'h' && !b.tw);
  const title = meta.title || stripMarkup(firstHead?.text || '').replace(/\[\[|\]\]/g, '').slice(0, 140);
  return {
    id: uid() + uid(),
    createdAt: Date.now(),
    meta: { ...meta, title },
    lang: 'ar',
    duration: 0,
    blocks,
    terms: [],
    stats: {
      words: words(blocks),
      pages: pages.length,
      sourceWords: total,
      from,
      figures: blocks.filter((b) => b.t === 'fig').length,
      rawChunks: stats.raw,
      untranslated: stats.kept,
      models: engine.modelStats,
    },
  };
}
