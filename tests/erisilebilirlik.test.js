// Denetim 2026-12-02: rozet ve vurgu renklerinin kontrastı (WCAG AA, küçük yazı ≥ 4.5) doğrudan style.css'ten hesaplanır.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../web/style.css', import.meta.url), 'utf8');
const acik = css.slice(css.indexOf(':root'), css.indexOf('}', css.indexOf(':root')));
const koyuBas = css.indexOf('prefers-color-scheme: dark'); const koyu = koyuBas < 0 ? '' : css.slice(koyuBas, css.indexOf('}', css.indexOf(':root', koyuBas)));
const renk = (blok, ad) => { const m = new RegExp(`--${ad}:\\s*(#[0-9a-fA-F]{6})`).exec(blok); return m ? m[1] : null; };
const L = (h) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const oran = (a, b) => { const [x, y] = [L(a), L(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

for (const [ad, blok] of [['açık', acik], ['koyu', koyu]]) {
  if (!blok) continue;
  test(`Rozet renkleri kontrastı ≥ 4.5 (${ad} tema)`, () => {
    let sayi = 0;
    for (const m of blok.matchAll(/--([a-z-]+)-acik:\s*(#[0-9a-fA-F]{6})/g)) {
      const yazi = renk(blok, m[1]); if (!yazi) continue; sayi++;
      assert.ok(oran(yazi, m[2]) >= 4.5, `${ad}: --${m[1]} / --${m[1]}-acik = ${oran(yazi, m[2]).toFixed(2)}`);
    }
    assert.ok(sayi > 0, 'renk çifti bulunamadı');
  });
}
