// انطفاء الصفحة أثناء قراءة PDF (آيباد): القراءة الجاية لنفس الملف أخف، والملف السليم ما يتأثر.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readLevel, readDone } from '../public/app/slides.js';

const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; };
const f = { name: 'a.pdf', size: 10 };

test('كل انطفاء ينزل درجة، لحد أخف درجة، والنجاح يرجّع القراءة العادية', () => {
  const s = mem();
  assert.equal(readLevel(f, s, 1), 0);
  assert.equal(readLevel(f, s, 2), 1, 'العلامة باقية: انطفت');
  assert.equal(readLevel(f, s, 3), 2);
  assert.equal(readLevel(f, s, 4), 2);
  readDone(s);
  assert.equal(readLevel(f, s, 5), 0);
});

test('ملف ثاني، أو علامة قديمة، أو تخزين ممنوع: قراءة عادية', () => {
  const s = mem();
  readLevel(f, s, 1);
  assert.equal(readLevel({ name: 'b.pdf', size: 10 }, s, 2), 0);
  assert.equal(readLevel({ name: 'b.pdf', size: 10 }, s, 2 + 2 * 86_400_000), 0);
  assert.equal(readLevel(f, { getItem() { throw new Error('x'); } }), 0);
});
