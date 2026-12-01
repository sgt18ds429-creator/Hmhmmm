// pdfdoc.js — ملف PDF المحاضرة ← شرح تفصيلي مرتب بالعربي، والمصطلحات الطبية بالإنجليزية، وصور المحاضرة كلها
// جنب فقراتها. نفس فكرة ميدي فويز مع التسجيل: هناك يُشرح كلام المحاضر، وهنا يُشرح نص ملف المحاضرة.
//
// المحرك نفسه (writeNotes ثم complete): تقسيم المحاضرة لمواضيع، كتابة كل قسم شرحاً مفصلاً بلا إسقاط نقطة (يُعاد إذا خرج
// أقصر من نص صفحاته)، مراجعة الشرح كاملاً مقابل نص الملف (تصحيح وإضافة ما سقط)، أهم النقاط، القاموس، الخريطة الذهنية.
// الفرق: المصدر نص الصفحات بعلامات [صN]، والشرح بالعربية دائماً، والصور من الملف نفسه فقط (لا صور من الإنترنت).
//
// قراءة الملف وقص الصور على جهاز الطالب (slides.js و io.cropImage)؛ الخادم يمرّر طلبات النماذج فقط.

import { Engine, PipelineError, detectSlideFigures, writeNotes, complete, mapLimit, isFatal } from './pipeline.js';
import { countWords, uid, stripMarkup } from './text.js';

const SCANNED = 8; // صفحة أقل من هذا العدد من الكلمات تُقرأ من صورتها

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

/** الصفحات بلا نص (مصوّرة): يُقرأ نصها من صورتها، 4 صفحات بكل طلب. */
async function readScanned(engine, pages) {
  const scanned = pages.filter((p) => p.words < SCANNED && p.big);
  if (!scanned.length || !engine.hasGemini) return;
  const groups = [];
  for (let i = 0; i < scanned.length; i += 4) groups.push(scanned.slice(i, i + 4));
  await mapLimit(groups, 3, async (group) => {
    const parts = [{ text: `Transcribe all readable text on each of these ${group.length} lecture pages exactly as written (any language), keeping line breaks. Skip page numbers and university logos. If a page has no text, write nothing for it.\nOutput for each page: a line "=== Page N ===" then its text.` }];
    for (const p of group) { parts.push({ text: `Page ${p.page}:` }); parts.push({ inline_data: { mime_type: 'image/jpeg', data: p.big.slice(p.big.indexOf(',') + 1) } }); }
    try {
      const r = await engine.gemini({ system: 'You read text from images of medical lecture slides. Output only the transcribed text.', parts, maxTokens: 8000, lite: true, patienceMs: 120_000 });
      const text = String(r?.text || '');
      for (const sec of text.split(/^=+\s*Page\s+/im).slice(1)) {
        const n = parseInt(sec, 10);
        const p = group.find((x) => x.page === n);
        const body = sec.replace(/^\d+\s*=*\s*/, '').trim();
        if (p && body) { p.text = body; p.words = countWords(body); }
      }
    } catch (e) { if (isFatal(e)) throw e; }
  });
}

/** نص الملف بصيغة «تفريغ»: فقرة لكل صفحة تبدأ برقمها [صN]، أسطرها كما هي (عناوين السلايد ونقاطه). */
export function pagesToSource(pages) {
  return pages.filter((p) => p.words > 0).map((p) => ({ id: uid(), t: 'p', text: `[ص${p.page}] ${p.text.split('\n').join(' ⁄ ')}` }));
}

// ───────────── صور المحاضرة ─────────────

/**
 * طلبات @slide ← صور مقصوصة من صفحاتها: كل طلب يأخذ الصورة التالية غير المستعملة من صفحته، وكل صورة مرة واحدة.
 * صورة لم يطلبها الكاتب لا تضيع: توضع بعد آخر صورة من صفحة قبلها، وإلا بعد أول فقرة تذكر موضوعها، وإلا بعد
 * عنوان القسم الأول.
 */
export async function placePdfFigures(blocks, figs, pages, io) {
  const left = new Map();
  for (const f of figs) { if (!left.has(f.page)) left.set(f.page, []); left.get(f.page).push(f); }
  const crop = async (f, caption) => {
    const page = pages.find((p) => p.page === f.page);
    if (!page?.big || !io.cropImage) return null;
    try {
      const img = await io.cropImage(page.big, f.box);
      if (!img?.dataUrl) return null;
      return { id: uid(), t: 'fig', caption: caption || f.what || '', query: '', kind: f.kind, page: f.page, pick: { id: `slide:${f.page}`, source: 'slides', title: `صفحة ${f.page}`, license: 'من ملف المحاضرة', page: '' }, candidates: [], img };
    } catch { return null; }
  };
  const out = [];
  for (const b of blocks) {
    if (b.t !== 'slidereq') { out.push(b); continue; }
    const f = left.get(b.page)?.shift();
    if (!f) continue;
    const fb = await crop(f, b.caption);
    if (fb) out.push(fb);
  }
  const rest = [...left.values()].flat().sort((a, b) => a.page - b.page);
  const plain = (b) => stripMarkup(b.text || (b.items || []).join(' ') || (b.rows ? [...b.head, ...b.rows.flat()].join(' ') : '')).toLowerCase();
  for (const f of rest) {
    const fb = await crop(f, f.what);
    if (!fb) continue;
    // بعد صورة من صفحة قبلها (ترتيب الملف)، ثم بعد أول فقرة بعدها تذكر مصطلح الصورة؛ وإلا بعد تلك الصورة نفسها
    let after = -1;
    out.forEach((b, i) => { if (b.t === 'fig' && b.page < f.page) after = i; });
    const terms = (String(f.what || '').match(/\[\[([^\]]+)\]\]/g) || []).map((t) => t.slice(2, -2).toLowerCase());
    const words = terms.length ? terms : stripMarkup(f.what || '').toLowerCase().match(/[a-z][a-z-]{3,}/g) || [];
    const mentions = (b) => b.t !== 'fig' && b.t !== 'h' && words.some((w) => plain(b).includes(w));
    let at = words.length ? out.findIndex((b, i) => i > after && mentions(b)) : -1;
    if (at < 0 && words.length) at = out.findIndex(mentions);
    if (at < 0) at = after >= 0 ? after : Math.max(0, out.findIndex((b) => b.t === 'h'));
    // بعد الفقرة نفسها وما يكمّلها مباشرة من نقاط (لا تقطع قائمة)
    while (out[at + 1] && (out[at + 1].t === 'ul' || out[at + 1].t === 'ol') && out[at].t !== 'ul' && out[at].t !== 'ol') at++;
    out.splice(at + 1, 0, fb);
  }
  return out.map((b) => { if (b.t !== 'fig') return b; const { page, ...fig } = b; return fig; });
}

// ───────────── المحاضرة كاملة ─────────────

/**
 * @param slides ناتج readSlides: { pages: [{ page, text, big, small }] }
 * @param meta { title, subject, lecturer, date }
 */
export async function runPdfNotes({ slides, meta, caps, io, emit = () => {}, signal, checkpoint = null }) {
  if (!caps.groq && !caps.gemini) throw new PipelineError('no_engine', 'link a key first');
  const engine = new Engine(io, caps, emit, signal);
  engine.budgetMs = 12 * 60_000;
  const pages = cleanPages(slides.pages);
  emit({ type: 'stage', name: 'write' });
  // صور المحاضرة (فحص واحد بالنظر لكل الصفحات، تعليقاتها بالعربي) وقراءة الصفحات المصوّرة، معاً
  emit({ type: 'notes', stage: 'slides', pages: pages.length });
  // فحص الصور يبدأ هسه ويكمل بالتوازي مع قراءة الصفحات المصوّرة وتخطيط الأقسام؛ الكتابة تنتظره فقط قبل أول قسم
  const figsJob = engine.hasGemini ? detectSlideFigures(engine, pages, 'ar').catch((e) => { if (isFatal(e)) throw e; return []; }) : Promise.resolve([]);
  figsJob.catch(() => {}); // خطأ قاطع يُرمى عند انتظاره، لا كرفض بلا معالجة
  await readScanned(engine, pages);
  const source = pagesToSource(pages);
  if (!source.length) throw new PipelineError('pdf_no_text', 'no text');
  const doc = {
    id: uid() + uid(),
    createdAt: Date.now(),
    meta: { ...meta, mode: 'notes', source: 'pdf', images: false, bilingual: false, style: 'verbatim' },
    lang: 'ar',
    duration: 0,
    blocks: source,
    pdfFigs: figsJob,
    terms: [],
    stats: { pages: pages.length },
  };
  if (!(await writeNotes(doc, engine, { emit, checkpoint }))) throw new PipelineError('pdf_not_lecture', 'not a lecture');
  const figs = await figsJob;
  doc.blocks = await placePdfFigures(doc.blocks, figs, pages, io);
  delete doc.pdfFigs;
  await complete(doc, engine, { io, emit, review: true });
  doc.lang = 'ar';
  doc.stats.pages = pages.length;
  doc.stats.figures = doc.blocks.filter((b) => b.t === 'fig').length;
  doc.stats.pdfFigs = figs.length;
  emit({ type: 'stage', name: 'done' });
  return doc;
}
