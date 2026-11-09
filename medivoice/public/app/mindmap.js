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

// أماكن الأفكار حول العنوان (شبكة 3×3، العنوان بالوسط e)، حسب عددها. الترتيب بنفس ترتيب القراءة: الصف الأول من
// البداية للنهاية (بالعربي من اليمين)، ثم الوسط، ثم الأسفل، فالأفكار تنقرا بتسلسل شرح المحاضرة.
//   a b c
//   d e f
//   g h i
const SLOTS = { 3: 'bgi', 4: 'acgi', 5: 'bdfgi', 6: 'acdfgi', 7: 'abcdfgi' };
const ROW = { a: 'up', b: 'up', c: 'up', d: 'mid', f: 'mid', g: 'down', h: 'down', i: 'down' };

/**
 * قطع HTML للخريطة بلغة الملف، كل قطعة عنصر مستقل:
 *  1) الخريطة الدائرية (العنوان بالوسط والأفكار حواليه): الشكل الأساسي.
 *  2) نفس الخريطة كشجرة (العنوان ثم فرع فرع)، مخفية (mm-alt): تُستعمل إذا الدائرية ما تتسع بصفحة وحدة بالـ PDF،
 *     أو الشاشة ضيقة بالموقع (الموبايل). layoutMindMaps يختار ويرسم الخطوط.
 * @param {'ar'|'en'} lang
 */
export function mindMapParts(map, lang) {
  if (!map?.branches?.length) return [];
  const dir = lang === 'en' ? 'ltr' : 'rtl';
  const last = map.branches.length - 1;
  const n = Math.min(Math.max(map.branches.length, 3), 7);
  const slots = SLOTS[n];
  const cards = map.branches.slice(0, 7).map((b, i) => {
    const [c, s] = PALETTE[i % PALETTE.length];
    const at = slots[i];
    return `<div class="mmr-card mmr-${ROW[at]}" style="--c:${c};--s:${s};grid-area:${at}">`
      + `<div class="mmr-bt">${txt(b, lang)}</div>`
      + `<ul class="mmr-items">${b.items.map((it) => `<li data-fz="1">${txt(it, lang)}</li>`).join('')}</ul></div>`;
  }).join('');
  const radial = `<div class="mm mmr" dir="${dir}"><div class="mmr-grid"><div class="mmr-root">${txt(map.root, lang)}</div>${cards}</div></div>`;
  return [
    radial,
    `<div class="mm mm-root mm-alt" dir="${dir}">${txt(map.root, lang)}</div>`,
    ...map.branches.map((b, i) => {
      const [c, s] = PALETTE[i % PALETTE.length];
      return `<div class="mm mm-br mm-alt${i === last ? ' mm-last' : ''}" dir="${dir}" style="--c:${c};--s:${s}">`
        + `<div class="mm-bt">${txt(b, lang)}</div>`
        + `<ul class="mm-items">${b.items.map((it) => `<li data-fz="1">${txt(it, lang)}</li>`).join('')}</ul></div>`;
    }),
  ];
}

/**
 * يرسم خطوط الخرائط الدائرية بالصفحة (SVG فوق الشبكة، من العنوان لكل فكرة بلونها)، بعد ما يتخطط كل شي.
 *
 * الخطوط تمشي بالفراغات بين الصفوف والأعمدة فقط، فما تعبر فوق أي بطاقة:
 *  - فكرة فوق/تحت العنوان بنفس العمود: خط مستقيم.
 *  - فكرة بالزاوية: من حافة العنوان العليا/السفلى عمودياً لنص الفراغ بين الصفين، ثم أفقياً لعمودها، ثم لها (زوايا مدورة).
 *  - فكرة بجانب العنوان: أفقياً من جانبه لها.
 *
 * opt.pageHtml (الـ PDF، قبل تقسيم الصفحات): قياس فقط: الخريطة لازم تكون بصفحة وحدة. تكبر لحد 115% إذا فيه مكان، وما تتسع؟ تصغر لحد 90%،
 * وإذا بعد ما تتسع تتبدل بالشجرة (تكمل بالصفحات بلا قص). بدونه (بعد التقسيم، وبالموقع): رسم الخطوط.
 *
 * مكتفية بذاتها (تنحقن نصاً داخل مستند الـ PDF مع pagedRuntime): لا تستعمل شي من خارجها.
 */
export function layoutMindMaps(W, opt = {}) {
  const d = W.document;
  const NS = 'http://www.w3.org/2000/svg';
  const boxes = [...d.querySelectorAll('.mmr')];
  if (!boxes.length) return;
  if (opt.pageHtml) { fitAll(); return; }
  for (const box of boxes) draw(box);

  // قبل تقسيم الصفحات: كل خريطة تتقاس داخل صفحة تجريبية بنفس عرض صفحة الـ PDF (المتن الأصلي أعرض منها)
  function fitAll() {
    const probe = d.createElement('section');
    probe.className = 'pg';
    probe.style.cssText = 'position:absolute;visibility:hidden;left:-99999px;top:0';
    probe.innerHTML = opt.pageHtml;
    d.body.append(probe);
    const body = probe.querySelector('.pg-body');
    if (!body) { probe.remove(); return; }
    const bodyH = body.getBoundingClientRect().height;
    for (const box of boxes) {
      const alts = [];
      for (let n = box.nextElementSibling; n && n.classList.contains('mm-alt'); n = n.nextElementSibling) alts.push(n);
      const mark = d.createComment('mm');
      box.before(mark);
      // عنوان «خريطة ذهنية» اللي قبلها ينتقل وياها لنفس الصفحة: يتقاس وياها
      const head = mark.previousElementSibling && /^H[23]$/.test(mark.previousElementSibling.nodeName) ? mark.previousElementSibling.cloneNode(true) : null;
      body.replaceChildren(...(head ? [head] : []), box);
      // أكبر حجم يتسع: الخريطة الصغيرة تكبر شوية حتى تنقرا أريح، والكبيرة تصغر لحد 90% بس (أصغر من هيج ما ينقرا)
      let fits = false;
      for (const k of [1.15, 1.07, 1, 0.95, 0.9]) {
        box.style.setProperty('--k', String(k));
        if (box.getBoundingClientRect().bottom <= body.getBoundingClientRect().top + bodyH - 6) { fits = true; break; }
      }
      mark.replaceWith(box);
      if (fits) for (const a of alts) a.remove();
      else {
        // كبيرة على صفحة: نفس الخريطة كشجرة (تكمل بالصفحات بلا قص)
        for (const a of alts) a.classList.remove('mm-alt');
        box.remove();
      }
    }
    probe.remove();
  }

  function draw(box) {
    const grid = box.querySelector('.mmr-grid');
    if (!grid) return;
    for (const old of grid.querySelectorAll(':scope > .mmr-lines')) old.remove();
    const g = grid.getBoundingClientRect();
    const rootEl = grid.querySelector('.mmr-root');
    if (!rootEl || !(g.width > 0) || !(g.height > 0)) return; // مخفية (شاشة ضيقة)
    const rel = (el) => { const b = el.getBoundingClientRect(); return { x: b.left - g.left, y: b.top - g.top, w: b.width, h: b.height }; };
    const r = rel(rootEl);
    const rcx = r.x + r.w / 2;
    const gap = parseFloat(W.getComputedStyle(grid).rowGap) || 24;
    const fs = parseFloat(W.getComputedStyle(grid).fontSize) || 12;
    const R = Math.max(4, fs * 0.7); // تدوير الزوايا
    const svg = d.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'mmr-lines');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('width', String(g.width));
    svg.setAttribute('height', String(g.height));
    svg.setAttribute('viewBox', `0 0 ${g.width} ${g.height}`);
    const f = (v) => Math.round(v * 10) / 10;
    // خط بزوايا مدورة يمر بنقاط (عمودي/أفقي بالتناوب)
    const elbow = (pts) => {
      let dd = `M${f(pts[0][0])} ${f(pts[0][1])}`;
      for (let i = 1; i < pts.length - 1; i++) {
        const [px, py] = pts[i - 1], [cx, cy] = pts[i], [nx, ny] = pts[i + 1];
        const r1 = Math.min(R, Math.hypot(cx - px, cy - py) / 2, Math.hypot(nx - cx, ny - cy) / 2);
        const ax = cx - Math.sign(cx - px) * r1, ay = cy - Math.sign(cy - py) * r1;
        const bx = cx + Math.sign(nx - cx) * r1, by = cy + Math.sign(ny - cy) * r1;
        dd += ` L${f(ax)} ${f(ay)} Q${f(cx)} ${f(cy)} ${f(bx)} ${f(by)}`;
      }
      const e = pts[pts.length - 1];
      return `${dd} L${f(e[0])} ${f(e[1])}`;
    };
    const cards = [...grid.querySelectorAll('.mmr-card')];
    // أكثر من فكرة تطلع من نفس حافة العنوان: كل وحدة من نقطة مختلفة
    const side = (c) => {
      const p = rel(c.querySelector('.mmr-bt'));
      const pcx = p.x + p.w / 2;
      return Math.abs(pcx - rcx) < r.w / 2 ? 0 : (pcx > rcx ? 1 : -1);
    };
    for (const card of cards) {
      const bt = card.querySelector('.mmr-bt');
      const p = rel(bt);
      const pcx = p.x + p.w / 2;
      const color = W.getComputedStyle(card).getPropertyValue('--c').trim() || '#6d28d9';
      const up = card.classList.contains('mmr-up');
      const down = card.classList.contains('mmr-down');
      const sd = side(card);
      let pts;
      let start;
      if (up || down) {
        const sy = up ? r.y : r.y + r.h;
        const ey = up ? p.y + p.h : p.y;
        if (sd === 0) {
          start = [rcx, sy];
          pts = [start, [rcx, ey]];
        } else {
          const sx = rcx + sd * r.w * 0.3;
          const gy = up ? ey + gap / 2 : ey - gap / 2; // نص الفراغ بين الصفين
          start = [sx, sy];
          pts = [start, [sx, gy], [pcx, gy], [pcx, ey]];
        }
      } else {
        const sx = sd > 0 ? r.x + r.w : r.x;
        const ex = sd > 0 ? p.x : p.x + p.w;
        const sy = r.y + r.h / 2;
        const ey = p.y + p.h / 2;
        start = [sx, sy];
        const mx = (sx + ex) / 2;
        pts = Math.abs(ey - sy) < 1 ? [start, [ex, ey]] : [start, [mx, sy], [mx, ey], [ex, ey]];
      }
      const path = d.createElementNS(NS, 'path');
      path.setAttribute('d', elbow(pts));
      path.setAttribute('fill', 'none');
      path.setAttribute('stroke', color);
      path.setAttribute('stroke-width', String(f(Math.max(2, fs * 0.2))));
      path.setAttribute('stroke-linecap', 'round');
      path.setAttribute('stroke-linejoin', 'round');
      svg.append(path);
      const dot = d.createElementNS(NS, 'circle');
      dot.setAttribute('cx', String(f(start[0])));
      dot.setAttribute('cy', String(f(start[1])));
      dot.setAttribute('r', String(f(Math.max(2.5, fs * 0.28))));
      dot.setAttribute('fill', color);
      svg.append(dot);
    }
    grid.prepend(svg);
  }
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

/* الخريطة الدائرية: العنوان بالوسط والأفكار حواليه بشبكة 3×3 (الخطوط يرسمها layoutMindMaps) */
.mmr { margin-top: .5em; break-inside: avoid; page-break-inside: avoid; }
.mmr-grid { position: relative; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, .92fr) minmax(0, 1fr);
  grid-template-areas: "a b c" "d e f" "g h i"; column-gap: 1.7em; row-gap: 2.7em; align-items: center; }
.mmr-lines { position: absolute; left: 0; top: 0; overflow: visible; pointer-events: none; z-index: 0; }
.mmr-root { grid-area: e; position: relative; z-index: 1; justify-self: stretch; align-self: center; box-sizing: border-box;
  padding: .85em 1em; border-radius: 1.2em; text-align: center; color: #fff; font-weight: 700; font-size: 1.14em; line-height: 1.45;
  background: linear-gradient(135deg, #2e1065, #6d28d9 68%, #8b5cf6); }
.mmr-root > span { display: block; }
.mmr-card { position: relative; z-index: 1; display: flex; flex-direction: column; gap: .36em; min-width: 0; }
.mmr-up { flex-direction: column-reverse; align-self: end; }
.mmr-down { align-self: start; }
.mmr-mid { align-self: center; }
.mmr-bt { padding: .58em .8em; border-radius: .8em; background: var(--c); color: #fff; font-weight: 700; text-align: center; line-height: 1.38; }
.mmr-bt > span { display: block; }
.mmr-items { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: .32em; }
.mm .mmr-items > li { margin: 0; padding: .4em .7em; border-radius: .55em; background: var(--s); color: #1e1631; font-size: .9em; line-height: 1.45;
  break-inside: avoid; counter-increment: none; }
.mm .mmr-items > li::before, .mm .mmr-items > li::after { content: none; display: none; }
.mmr-items > li > span { display: block; }
.mmr-bt .mm-t, .mmr-root .mm-t { color: #fff; text-decoration: underline; text-decoration-thickness: .06em; text-underline-offset: .22em; }
`;
