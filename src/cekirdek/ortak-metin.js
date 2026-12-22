// Ortak çatı paket 4: metin katlama ve arama. Kaynak: ysfdurak.com/sablonlar/ortak-cati/metin.mjs
// Kopya `esitle.sh` ile gelir, elle değişmez (tara.py → kopya-sapma). Python eşi: metin.py (aynı vakalar: vakalar.json).
//
// toLocaleLowerCase('tr') tek başına yetmez: "FORKLIFT" → "forklıft", "ID" → "ıd" olur ve ad tutmaz.
//   adAnahtari  aynı ad mı? Büyük/küçük harf, I/ı/İ/i ve boşluk farkı yok sayılır; ş ile s AYRI kalır ("Kaş" ≠ "Kas").
//   katla       arama: Türkçe harf ve aksan da katlanır ("siparis" → "Sipariş"i bulur).

export const SURUM = '1.0.0';
const kucult = s => String(s ?? '').replace(/\uFEFF/g, '').replace(/[İI]/g, 'i').toLowerCase().replace(/ı/g, 'i').replace(/i\u0307/g, 'i');
const bosluk = s => s.replace(/[\s\u00a0]+/g, ' ').trim();

export const adAnahtari = s => bosluk(kucult(String(s ?? '').normalize('NFC')).normalize('NFC'));
export const katla = s => bosluk(kucult(String(s ?? '').normalize('NFC')).normalize('NFD').replace(/[\u0300-\u036f]/g, ''));

/** Sorgunun her sözcüğü alanların birinde geçiyor mu? Boş sorgu her şeyi eşler. "tas okan" da "Okan Taş"ı bulur. */
export function ara(sorgu, ...alanlar) {
  const s = katla(sorgu); if (!s) return true;
  const m = katla(alanlar.flat().filter(x => x != null && x !== '').join(' '));
  return s.split(' ').every(k => m.includes(k));
}

function uzaklik(a, b, ust) {   // Levenshtein; ust aşılırsa erken döner
  if (Math.abs(a.length - b.length) > ust) return ust + 1;
  let onceki = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const satir = [i]; let enAz = i;
    for (let j = 1; j <= b.length; j++) { satir[j] = Math.min(onceki[j] + 1, satir[j - 1] + 1, onceki[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); if (satir[j] < enAz) enAz = satir[j]; }
    if (enAz > ust) return ust + 1;
    onceki = satir;
  }
  return onceki[b.length];
}

/**
 * Yazılan adı listede bulur. Sıra: birebir ad anahtarı; yoksa harf katlamasıyla TEK eşleşme. Birden çok aday varsa
 * seçmez, önerir. adlar: metin dizisi. → {indeks, oneriler}: bulunamazsa indeks -1, oneriler en yakın en çok 5 ad.
 */
export function adBul(yazilan, adlar) {
  const a = adAnahtari(yazilan), k = katla(yazilan);
  if (!k) return { indeks: -1, oneriler: [] };
  const birebir = adlar.findIndex(x => adAnahtari(x) === a);
  if (birebir >= 0) return { indeks: birebir, oneriler: [] };
  const kat = adlar.map(katla), ayni = kat.flatMap((x, i) => (x === k ? [i] : []));
  if (ayni.length === 1) return { indeks: ayni[0], oneriler: [] };
  if (ayni.length) return { indeks: -1, oneriler: ayni.slice(0, 5).map(i => adlar[i]) };
  const ust = Math.max(1, Math.min(3, Math.floor(k.length / 3)));
  const puanli = kat.map((x, i) => [x.includes(k) || (x.length > 2 && k.includes(x)) ? 0 : uzaklik(k, x, ust), i]).filter(([p]) => p <= ust);
  puanli.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  return { indeks: -1, oneriler: puanli.slice(0, 5).map(([, i]) => adlar[i]) };
}

/** Bulunamayan ad için ileti: öneri varsa "Bunu mu demek istediniz", yoksa seçenekler. Boş liste dönmek yerine kullanılır. */
export function bulunamadi(konu, yazilan, oneriler, secenekler = [], dil = 'tr') {
  const en = dil === 'en', cok = secenekler.length > 20;
  const liste = secenekler.slice(0, 20).join(', ') + (cok ? (en ? ` and ${secenekler.length - 20} more` : ` ve ${secenekler.length - 20} seçenek daha`) : '');
  const bas = en ? `${konu} not found: ${yazilan}` : `${konu} bulunamadı: ${yazilan}`;
  if (oneriler.length) return `${bas} · ${en ? 'Did you mean' : 'Bunu mu demek istediniz'}: ${oneriler.join(', ')}`;
  return liste ? `${bas} · ${en ? 'Options' : 'Seçenekler'}: ${liste}` : bas;
}
