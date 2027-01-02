// Ortak çeviricinin süresi, bu projenin kataloğuyla: her kalıbın sabit sözünü yineleyen 2.000 harflik metin de beklemez.
import test from 'node:test';
import assert from 'node:assert/strict';
import { dilde } from '../server/i18n.js';

test('katalogdaki her kalıpta uzun metnin çevirisi kısa sürer', () => dilde('en', () => {
  const sure = (m) => { const t = performance.now(); globalThis.__d(m); return performance.now() - t; };
  assert.equal(globalThis.I18N_DIL(), 'en');
  sure('ısınma metni');
  let denenen = 0;
  for (const k of Object.keys(globalThis.I18N_EN)) {
    if (!/\{\d+\}/.test(k) || /\{\d+,/.test(k) || k.includes('|')) continue;
    const p = k.split(/\{\d+\}/), metinler = [];
    for (const soz of new Set(p.filter((x) => x.trim()))) {
      const r = soz.repeat(Math.floor(1900 / soz.length) || 1);
      metinler.push(r + '7', p[0] + '7' + r + p.at(-1), r.slice(0, 950) + '7' + r.slice(0, 950), '7' + r);
    }
    let ic = '7';
    while (ic.length < 1800) ic = p[0] + ic + p.slice(1).join('7');
    for (const m of [...metinler, ic].map((x) => x.slice(0, 1990))) {
      denenen++;
      // Makine yükü tek ölçümü uzatabilir: yavaş çıkan, önbellekte olmayan eşiyle iki kez daha ölçülür
      const en = sure(m) < 100 ? 0 : Math.min(sure(m + '8'), sure(m + '9'));
      assert.ok(en < 100, `${en.toFixed()} ms: ${k.slice(0, 80)}`);
    }
  }
  assert.ok(denenen > 500, `${denenen} metin`);
}));

test('20 ve 50 satırlık hata iletisinin her satırı çevrilir', () => dilde('en', () => {
  const EN = globalThis.I18N_EN, deger = ['55', 'Ali Yılmaz', '2026-11-02', '7', '12', '3', '4', '5'], doldur = (k) => k.replace(/\{(\d+)\}/g, (_, n) => deger[n]);
  const iletiler = Object.keys(EN).filter((k) => /\{\d+\}/.test(k) && !/\{\d+,|[|\n]/.test(k) && globalThis.__d(doldur(k)) !== doldur(k));
  assert.ok(iletiler.length > 30);
  for (const n of [20, 50]) for (let bas = 0; bas < iletiler.length; bas += n) {
    const satirlar = Array.from({ length: n }, (_, i) => doldur(iletiler[(bas + i) % iletiler.length])), c = globalThis.__d(satirlar.join('\n')).split('\n');
    satirlar.forEach((x, i) => assert.equal(c[i], globalThis.__d(x), x));
    assert.ok(c.every((x, i) => x !== satirlar[i]), 'çevrilmeden kalan satır yok');
  }
}));
