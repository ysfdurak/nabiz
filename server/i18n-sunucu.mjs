// Ortak anahtar tabanlı çeviri, Node sunucuları için (Aralık 2026). Kaynak: ysfdurak.com/araclar/i18n/i18n-sunucu.mjs —
// projedeki kopyayı elle değiştirme; esitle.sh ile kopyala.
//
// Tarayıcıyla aynı i18n.js ve aynı katalog (i18n-en.js) kullanılır. İstek dili AsyncLocalStorage ile isteğe bağlanır:
// eşzamanlı isteklerin dili karışmaz. Kullanım:
//   import { dilleCalistir } from './i18n-sunucu.mjs';            // __, __n, __d globalThis'e gelir
//   handle = (req, res) => dilleCalistir(req, () => asilHandle(req, res));
// Kural: yazma isteği (POST/PUT/PATCH/DELETE) Türkçe çalışır: üretilen metin kayda Türkçe girer, her dilde aynı kalır;
// tarayıcı onu __d() ile katalog deseninden çevirir. Okuma ve "salt okuma" sayılan yazma uçları istek dilinde çalışır.
import { readFileSync } from 'node:fs';
import { AsyncLocalStorage } from 'node:async_hooks';

const depo = new AsyncLocalStorage();

/** @param {URL} katalogYolu  ör. new URL('../web/i18n-en.js', import.meta.url) */
export async function i18nKur(katalogYolu, cevirmenYolu) {
  const t = readFileSync(katalogYolu, 'utf8');
  globalThis.I18N_EN = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1));
  globalThis.I18N_DIL = () => depo.getStore() || 'tr';
  await import(cevirmenYolu.href);
}

/** İsteğin dili: X-Dil başlığı ya da ?lang=; yazma isteği Türkçe (saltOkuma(yol) true dönen uçlar hariç) */
export function istekDili(req, saltOkuma = () => false) {
  const yazma = !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
  let yol = '/';
  try { yol = new URL(req.url, 'http://x').pathname; } catch { /* geçersiz adres: Türkçe */ }
  if (yazma && !saltOkuma(yol)) return 'tr';
  const h = String(req.headers['x-dil'] || '');
  const q = /[?&]lang=(en|tr)\b/.exec(req.url || '');
  return (h || (q && q[1]) || 'tr').toLowerCase().startsWith('en') ? 'en' : 'tr';
}

export function dilleCalistir(req, fn, saltOkuma) {
  return depo.run(istekDili(req, saltOkuma), fn);
}

/** Test ve betikler için: fn'i verilen dilde çalıştırır */
export function dilde(dil, fn) { return depo.run(dil, fn); }
