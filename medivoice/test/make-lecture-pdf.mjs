// يصنع ملف PDF محاضرة تجريبي (سلايدات): نص، نقاط، جدول، صورتان، وصفحة مصوّرة بلا نص، وتذييل ورقم مكرر بكل صفحة.
//   node test/make-lecture-pdf.mjs out.pdf
import { chromium } from 'playwright';
import { chromePath } from './chrome.mjs';
const out = process.argv[2] || 'lecture.pdf';
const browser = await chromium.launch({ executablePath: chromePath() || undefined });
const page = await browser.newPage();

// صفحة «مصوّرة»: صورة لنص بلا طبقة نص
await page.setViewportSize({ width: 1000, height: 560 });
await page.setContent(`<body style="margin:0;background:#fff;font:28px sans-serif;padding:40px"><h1 style="font-size:40px">Lung Collapse</h1><p>Atelectasis pulls the mediastinum toward the affected side.</p><p>Look for volume loss and crowded vessels.</p></body>`);
const scan = (await page.screenshot({ type: 'png' })).toString('base64');

const fig = (label, color) => `<svg viewBox="0 0 400 260" width="420" height="270" style="display:block;margin:10px auto"><rect x="10" y="10" width="380" height="240" rx="18" fill="#111"/><ellipse cx="140" cy="130" rx="70" ry="100" fill="${color}"/><ellipse cx="260" cy="130" rx="70" ry="100" fill="${color}"/><rect x="185" y="40" width="30" height="180" fill="#ddd"/><text x="200" y="245" font-size="14" fill="#fff" text-anchor="middle">${label}</text></svg>`;
const foot = (n) => `<div class="foot">Al-Nukhba University · Radiology Department<span>${n}</span></div>`;
const slides = [
  `<h1>Chest Radiography</h1><p class="sub">Basic interpretation of the chest X-ray</p>`,
  `<h2>Projections</h2><ul><li>The PA view is the standard projection because the heart is close to the detector.</li><li>The AP view is used for patients who cannot stand and it magnifies the heart shadow.</li><li>The lateral view localizes a lesion in three dimensions.</li></ul>${fig('PA chest radiograph', '#555')}`,
  `<h2>Pleural Effusion</h2><p>The first sign of a pleural effusion on an erect film is blunting of the costophrenic angle. A meniscus sign appears when about 200 to 300 mL of fluid has collected.</p><p>A large effusion pushes the mediastinum to the opposite side, while lung collapse pulls it toward the same side. Ultrasound can detect as little as 5 mL of fluid and guides drainage safely.</p>`,
  `<h2>Key Signs</h2><table><tr><th>Sign</th><th>Finding</th></tr><tr><td>Silhouette sign</td><td>Loss of a normal border next to a lesion</td></tr><tr><td>Air bronchogram</td><td>Air-filled bronchi inside consolidated lung</td></tr><tr><td>Deep sulcus sign</td><td>Pneumothorax on a supine film</td></tr></table>`,
  `<img src="data:image/png;base64,${scan}" style="width:100%;display:block">`,
  `<h2>Pneumothorax</h2><ul><li>A thin visceral pleural line is seen with no lung markings beyond it.</li><li>Tension pneumothorax is an emergency treated before imaging.</li></ul>${fig('Right pneumothorax', '#333')}`,
];
await page.setContent(`<!doctype html><html><head><style>
@page { size: 254mm 142.9mm; margin: 0; }
body { margin: 0; font-family: Arial, sans-serif; }
.s { width: 254mm; height: 142.9mm; box-sizing: border-box; padding: 12mm 16mm; position: relative; page-break-after: always; overflow: hidden; }
h1 { font-size: 34pt; margin-top: 30mm; } h2 { font-size: 24pt; margin: 0 0 4mm; color: #1d3a8a; }
p, li { font-size: 15pt; line-height: 1.35; } .sub { font-size: 18pt; color: #555; }
table { border-collapse: collapse; font-size: 14pt; } td, th { border: 1px solid #999; padding: 6px 10px; }
.foot { position: absolute; bottom: 5mm; left: 16mm; right: 16mm; font-size: 10pt; color: #777; display: flex; justify-content: space-between; }
</style></head><body>${slides.map((s, i) => `<div class="s">${s}${i === 4 ? '' : foot(i + 1)}</div>`).join('')}</body></html>`);
await page.pdf({ path: out, width: '254mm', height: '142.9mm', printBackground: true });
await browser.close();
console.log('ok', out);
