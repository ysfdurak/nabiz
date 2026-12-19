// İngilizce katalog Türkçedeki sayıları korur (19 Aralık 2026): demo etiketi "Açılış testi 1 kez hata verdi" İngilizcede
// "failed once" olunca ekran testinin dil denetimi (aynı ekranın TR ve EN sayıları eşit mi) o etiketin rastgele listede
// çıktığı günlerde kırmızı veriyordu. Sayının sözcüğe dönmesi kullanıcıya da farklı bilgi verir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('İngilizce katalogda Türkçe metindeki her sayı aynen geçer', () => {
  const metin = readFileSync(new URL('../web/i18n-en.js', import.meta.url), 'utf8');
  const katalog = JSON.parse(metin.slice(metin.indexOf('{'), metin.lastIndexOf('}') + 1));
  // "6 büyük kayıp" yerleşik terimdir (Six Big Losses); ekran testinde de yoksayılır (dil_yoksay).
  const sayilar = (s) => (s.replace(/6 büyük kayıp/gi, ' ').replace(/\{\d+[^}]*\}/g, ' ').match(/\d+/g) || []).sort();
  const eksik = Object.entries(katalog).filter(([tr, en]) => typeof en === 'string' && sayilar(tr).join() !== sayilar(en).join()).map(([tr, en]) => `${tr} → ${en}`);
  assert.deepEqual(eksik, []);
});
