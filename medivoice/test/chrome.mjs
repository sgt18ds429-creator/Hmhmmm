// مسار Chromium للاختبارات: الذي تريده نسخة Playwright المثبتة، وإلا أي Chromium مثبت مسبقاً بـ /opt/pw-browsers
// (رقم النسخة يتغير بين الأجهزة، فلا يُكتب ثابتاً).
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';

export function chromePath() {
  try { const p = chromium.executablePath(); if (existsSync(p)) return p; } catch { /* غير مثبت */ }
  const root = process.env.PLAYWRIGHT_BROWSERS_PATH || '/opt/pw-browsers';
  let dirs = [];
  try { dirs = readdirSync(root).filter((d) => /^chromium(-\d+)?$/.test(d)).sort().reverse(); } catch { return ''; }
  for (const d of dirs) for (const sub of ['chrome-linux64/chrome', 'chrome-linux/chrome']) if (existsSync(join(root, d, sub))) return join(root, d, sub);
  return '';
}
