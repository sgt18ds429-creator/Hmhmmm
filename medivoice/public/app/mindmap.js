// mindmap.js
// الخريطة الذهنية بآخر الملزمة: نفس الرسم بالموقع وبالـ PDF.
//
// شكلها: العنوان الرئيسي فوق، ومنه خط ينزل وتتفرع منه الأفكار الكبيرة (كل فرع بلون)، وجنب كل فرع نقاطه المهمة.
// الخريطة محفوظة بالملزمة بلغتين (doc.mindmap): كل عقدة { en, ar }، فملف العربية خريطته بالعربي (والمصطلحات
// بالإنجليزية) وملف الإنجليزية بالإنجليزي، ونفس الفروع بالترتيب.
//
// بالـ PDF كل فرع عنصر مستقل (pdf.js يرصّها بالصفحات واحداً واحداً)، فالخريطة الطويلة تكمل بالصفحة التالية بلا قص.

/** حدود الخريطة: أكثر من هذا تصير زحمة وما تنقرا */
export const MM_LIMITS = { minBranches: 3, maxBranches: 7, maxItems: 5, rootLen: 90, branchLen: 70, itemLen: 150 };

export const MM_HEAD = { ar: 'خريطة ذهنية للمحاضرة', en: 'Lecture mind map' };

// لون كل فرع: [الخط والعنوان، خلفية النقاط]
const PALETTE = [
  ['#6d28d9', '#f4effe'], ['#0369a1', '#e8f3fb'], ['#0f766e', '#e5f5f2'], ['#c2410c', '#fdf0e6'],
  ['#be123c', '#fdecf0'], ['#4338ca', '#edecfd'], ['#15803d', '#e8f6ec'],
];

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const AR = /[؀-ۿ]/;
const LATIN = /[A-Za-z]/;

/** نص نظيف: بلا ترميز Markdown ولا أسطر، وبطول محدود */
function clean(s, max) {
  let t = String(s ?? '').replace(/\s+/g, ' ').replace(/\*\*|__|`|#+\s/g, '').replace(/^[-•*\d.)\s]+/, '').trim();
  // [[ ]] غير مكتملة تنشال حتى ما تطلع أقواس بالرسم
  if ((t.match(/\[\[/g) || []).length !== (t.match(/\]\]/g) || []).length) t = t.replace(/\[\[|\]\]/g, '');
  if (t.length > max) {
    const cut = t.slice(0, max);
    t = (cut.lastIndexOf(' ') > max * 0.6 ? cut.slice(0, cut.lastIndexOf(' ')) : cut).replace(/\[\[[^\]]*$/, '').trim() + '…';
  }
  return t;
}

/** النص بدون المصطلحات (لمعرفة لغة الجملة نفسها) */
const bare = (s) => String(s || '').replace(/\[\[[^\]]*\]\]/g, '');

/** نسخة عربية مقبولة: فيها حرف عربي، أو هي مصطلح إنجليزي فقط بين [[ ]] */
const okAr = (s) => !!s && (AR.test(s) || !bare(s).replace(/[\s\d.,:;()\-–/%+]/g, ''));
/** نسخة إنجليزية مقبولة: بلا حروف عربية وفيها حرف لاتيني */
const okEn = (s) => !!s && !AR.test(s) && LATIN.test(s);

function node(raw, max) {
  if (typeof raw === 'string') raw = { en: raw };
  const en = clean(raw?.en, max);
  const ar = clean(raw?.ar, max);
  return { en: okEn(en) ? en : '', ar: okAr(ar) ? ar : '' };
}

/**
 * يقرأ رد النموذج ويرجع خريطة صالحة أو null.
 * @returns {{ root: {en,ar}, branches: { en, ar, items: {en,ar}[] }[] } | null}
 */
export function normalizeMindMap(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const L = MM_LIMITS;
  const root = node(raw.root ?? raw.title, L.rootLen);
  if (!root.en && !root.ar) return null;
  const seen = new Set();
  const branches = [];
  for (const b of Array.isArray(raw.branches) ? raw.branches : []) {
    const t = node(b, L.branchLen);
    const key = (t.en || t.ar).toLowerCase();
    if (!key || seen.has(key)) continue;
    const items = [];
    const inner = new Set();
    for (const it of Array.isArray(b?.items) ? b.items : []) {
      const v = node(it, L.itemLen);
      const k = (v.en || v.ar).toLowerCase();
      if (!k || inner.has(k)) continue;
      inner.add(k);
      items.push(v);
      if (items.length >= L.maxItems) break;
    }
    if (!items.length) continue;
    seen.add(key);
    branches.push({ ...t, items });
    if (branches.length >= L.maxBranches) break;
  }
  if (branches.length < L.minBranches) return null;
  return { root, branches };
}

/** كل عقد الخريطة (للفحص) */
const nodesOf = (m) => [m.root, ...m.branches.flatMap((b) => [b, ...b.items])];

/** هل الخريطة كاملة بهذه اللغة (كل عقدة لها نص بها)؟ */
export function mindMapComplete(m, lang) {
  return !!m && nodesOf(m).every((n) => !!n[lang === 'en' ? 'en' : 'ar']);
}

/** يدمج نسختين: ما ينقص الأولى يُكمَّل من الثانية إذا كانت بنفس الشكل (نفس الفروع والنقاط) */
export function mergeMindMaps(a, b) {
  if (!a) return b || null;
  if (!b || a.branches.length !== b.branches.length || a.branches.some((x, i) => x.items.length !== b.branches[i].items.length)) return a;
  const fill = (x, y) => ({ en: x.en || y.en, ar: x.ar || y.ar });
  return {
    root: fill(a.root, b.root),
    branches: a.branches.map((x, i) => ({ ...fill(x, b.branches[i]), items: x.items.map((it, k) => fill(it, b.branches[i].items[k])) })),
  };
}

/** نص العقدة بلغة الملف (وإذا ما موجود: باللغة الثانية بدل ما تضيع العقدة) */
const pick = (n, lang) => String((lang === 'en' ? (n.en || n.ar) : (n.ar || n.en)) || '');

/** اتجاه النص: أي حرف عربي خارج المصطلحات = من اليمين */
const dirText = (s) => (AR.test(bare(s)) ? 'rtl' : 'ltr');

/** [[مصطلح]] → مصطلح ملوّن بلون الفرع */
function inline(s) {
  return String(s).split(/(\[\[[^\]]+\]\])/).map((p) => (/^\[\[[^\]]+\]\]$/.test(p)
    ? `<b class="mm-t" dir="ltr">${esc(p.slice(2, -2))}</b>`
    : esc(p))).join('');
}

// الكتلة تبقى باتجاه الخريطة (الحافة الملونة والمحاذاة ثابتة)، والنص نفسه باتجاهه داخلها
const txt = (n, lang) => { const s = pick(n, lang); return `<span><bdi dir="${dirText(s)}">${inline(s)}</bdi></span>`; };

/**
 * قطع HTML للخريطة بلغة الملف، كل قطعة عنصر مستقل: العنوان الرئيسي، ثم فرع فرع.
 * @param {'ar'|'en'} lang
 */
export function mindMapParts(map, lang) {
  if (!map?.branches?.length) return [];
  const dir = lang === 'en' ? 'ltr' : 'rtl';
  const last = map.branches.length - 1;
  return [
    `<div class="mm mm-root" dir="${dir}">${txt(map.root, lang)}</div>`,
    ...map.branches.map((b, i) => {
      const [c, s] = PALETTE[i % PALETTE.length];
      return `<div class="mm mm-br${i === last ? ' mm-last' : ''}" dir="${dir}" style="--c:${c};--s:${s}">`
        + `<div class="mm-bt">${txt(b, lang)}</div>`
        + `<ul class="mm-items">${b.items.map((it) => `<li data-fz="1">${txt(it, lang)}</li>`).join('')}</ul></div>`;
    }),
  ];
}

/** الرسم نفسه (الموقع والـ PDF). الأحجام بـ em: تتبع حجم خط المكان */
export const MINDMAP_CSS = `
.mm { -webkit-print-color-adjust: exact; print-color-adjust: exact; position: relative; }
.mm-root { display: flex; padding-bottom: 1em; margin-top: .4em; }
.mm-root > span { display: inline-block; max-width: 86%; padding: .6em 1.15em; border-radius: .8em; font-weight: 700; font-size: 1.22em; line-height: 1.45;
  color: #fff; background: linear-gradient(135deg, #2e1065, #6d28d9 70%, #8b5cf6); }
.mm-root::after { content: ''; position: absolute; inset-inline-start: 1.25em; bottom: 0; height: 1em; border-inline-start: .17em solid #c4b5fd; }
.mm-br { display: grid; grid-template-columns: minmax(0, 32%) minmax(0, 1fr); align-items: center; column-gap: 1.7em;
  padding-block: .45em; padding-inline-start: 2.75em; break-inside: avoid; page-break-inside: avoid; }
.mm-br::before { content: ''; position: absolute; inset-inline-start: 1.25em; top: 0; bottom: 0; border-inline-start: .17em solid #c4b5fd; }
.mm-br.mm-last::before { bottom: 50%; }
.mm-bt { position: relative; }
.mm-bt::before { content: ''; position: absolute; inset-inline-start: -1.5em; top: 50%; width: 1.5em; border-top: .17em solid var(--c); }
.mm-bt > span { display: block; padding: .6em .75em; border-radius: .65em; background: var(--c); color: #fff; font-weight: 700; line-height: 1.4; text-align: center; }
.mm-bt .mm-t, .mm-root .mm-t { color: #fff; text-decoration: underline; text-decoration-thickness: .06em; text-underline-offset: .22em; }
.mm-items { list-style: none; margin: 0; padding: 0; position: relative; display: flex; flex-direction: column; gap: .38em; }
.mm-items::before { content: ''; position: absolute; inset-inline-start: -1.7em; top: 50%; width: 1.7em; border-top: .17em solid var(--c); }
/* خطوط النقاط: تصفير كامل لعلامات القوائم بالملزمة (السهم البنفسجي والأرقام) حتى ما تتسرب للخريطة */
.mm .mm-items > li { position: relative; margin: 0; padding: 0; padding-inline-start: 1.1em; break-inside: avoid; counter-increment: none; }
.mm .mm-items > li::before, .mm .mm-items > li::after { content: ''; position: absolute; inset-inline-start: 0; width: auto; height: auto;
  background: none; clip-path: none; border: 0; border-radius: 0; transform: none; }
.mm .mm-items > li::before { top: 50%; width: 1.1em; height: 0; border-top: .14em solid var(--c); }
.mm .mm-items > li::after { top: -.2em; bottom: -.2em; border-inline-start: .14em solid var(--c); }
.mm .mm-items > li:first-child::after { top: 50%; }
.mm .mm-items > li:last-child::after { bottom: 50%; }
.mm .mm-items > li:only-child::after { display: none; }
.mm-items > li > span { display: block; padding: .42em .75em; border-radius: .5em; background: var(--s); border-inline-start: .26em solid var(--c);
  color: #1e1631; font-size: .94em; line-height: 1.5; }
.mm-t { color: var(--c, #6d28d9); font-weight: 700; unicode-bidi: isolate; }
`;
