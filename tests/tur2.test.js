// Tur 2 (19 Aralık 2026): her ekran, her göz. Telefonda (390 px) tablo sayfayı yana kaydırmasın.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('her tablo kaydırılan kabın (tablo-kap) içinde: PIN ve işlem izi ekranı telefonda 449 px\'e taşıyordu', () => {
  const js = readFileSync(new URL('../web/app.js', import.meta.url), 'utf8');
  const tablolar = [...js.matchAll(/el\('table'/g)];
  assert.ok(tablolar.length >= 2);
  for (const m of tablolar) assert.match(js.slice(Math.max(0, m.index - 40), m.index), /el\('div', \{ class: 'tablo-kap' \}, $/, js.slice(m.index - 40, m.index + 60));
});
