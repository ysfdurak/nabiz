// Yazılan adı listedeki kayda bağlar (ortak kural K3, 27 Aralık 2026). "Ali SIK" ile "Ali SİK" iki ayrı kişidir: I/İ farkını yok
// sayan eşleştirme birinin kaydını ötekine sessizce yazıyordu.
//   1. Birebir aynı ad (boşluk farkı dışında) kazanır.
//   2. Yalnız büyük küçük harf farkı: Türkçe küçültmeyle (I → ı) ya da düz küçültmeyle (I → i) eşitse aynı addır. İkisi ayrı
//      kayıtlara uyuyorsa Türkçesi kazanır ("ali sik" → "Ali SİK").
//   3. I/İ, Türkçe harf ya da noktalama farkı: tek aday varsa eşleşir ama yakin: true döner, çağıran bunu önizlemede söyler.
// Bir basamakta birden çok kayıt uyarsa seçilmez: belirsiz: true, uyanlar adaylar'da (çağıran başka bilgiyle ayırabilir).
import { baslikAnahtari } from '../../web/ice-aktarma.js';

const duz = (s) => String(s ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();
const tr = (s) => duz(s).toLocaleLowerCase('tr-TR'), ing = (s) => duz(s).toLowerCase();

/**
 * @template T
 * @param {T[]} liste
 * @param {string} yazilan
 * @param {(x: T) => string[]} adlar bir kaydın adları (ör. Türkçesi ve İngilizcesi)
 * @returns {{ kayit: T | null, yakin: boolean, belirsiz: boolean, adaylar: T[] }}
 */
export function adEsle(liste, yazilan, adlar) {
  const y = duz(yazilan), k = baslikAnahtari(y);
  if (y) {
    for (const [esit, yakin] of [[(a) => duz(a) === y, false], [(a) => tr(a) === tr(y), false], [(a) => ing(a) === ing(y), false], [(a) => k !== '' && baslikAnahtari(a) === k, true]]) {
      const l = liste.filter((x) => adlar(x).some(esit));
      if (l.length) return { kayit: l.length === 1 ? l[0] : null, yakin, belirsiz: l.length > 1, adaylar: l };
    }
  }
  return { kayit: null, yakin: false, belirsiz: false, adaylar: [] };
}
