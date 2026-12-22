// Excel'de doğrudan açılan CSV. Kaynak: ysfdurak.com/sablonlar/kurum-paketi/node/csv.js (sürüm 2).
// Projelere kopyalanır; değiştirirsen önce şablonu değiştir, sonra kopyaları.
//
//   - UTF-8 BOM: Excel Türkçe harfleri doğru okur.
//   - Ayraç noktalı virgül, ondalık virgül: Türkçe bölge ayarlı Excel'in beklediği. İstek dili İngilizceyse (I18N_DIL)
//     virgül ve ondalık nokta: ABD/İngiltere Excel'i noktalı virgüllü dosyayı tek sütunda açar (sürüm 2, 22 Aralık 2026).
//   - Formül enjeksiyonu: = + - @ sekme ya da satır başıyla başlayan METİN hücresinin önüne ' konur (OWASP "CSV
//     injection"). Sayı ve yalnız sayı olan metin olduğu gibi kalır (-5, "1.250,75": formül değil; Emanet ile aynı kural).

const TEHLIKELI = /^[=+\-@\t\r]/;
const SAYI_METNI = /^[-+]?\d[\d.,]*$/;
const ingilizce = () => globalThis.I18N_DIL?.() === 'en';

export function hucre(v, en = ingilizce()) {
  if (v == null) return '';
  let s;
  if (typeof v === 'number') s = Number.isFinite(v) ? (en ? String(v) : String(v).replace('.', ',')) : '';
  else if (typeof v === 'boolean') s = v ? (en ? 'yes' : 'evet') : en ? 'no' : 'hayır';
  else {
    s = String(v);
    if (TEHLIKELI.test(s) && !SAYI_METNI.test(s)) s = `'${s}`;
  }
  return /["\r\n]/.test(s) || s.includes(en ? ',' : ';') ? `"${s.replaceAll('"', '""')}"` : s;
}

/** basliklar: string[], satirlar: any[][] → BOM'lu, CRLF'li CSV metni */
export function csv(basliklar, satirlar) {
  const en = ingilizce();
  return '﻿' + [basliklar, ...satirlar].map((r) => r.map((v) => hucre(v, en)).join(en ? ',' : ';')).join('\r\n') + '\r\n';
}

/** Node http yanıtı: dosya adı yalnız harf, rakam, tire ve nokta. */
export function csvGonder(res, dosyaAdi, metin) {
  const ad = String(dosyaAdi).replace(/[^A-Za-z0-9._-]/g, '-');
  res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${ad}"`, 'cache-control': 'no-store' });
  res.end(metin);
}
