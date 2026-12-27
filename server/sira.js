// Uzun hesap parça parça çalışır ve sırayı öteki isteklere verir (27 Aralık 2026): hesap tek seferde koşunca beş eşzamanlı pano
// isteğinde /healthz bir dakika bekliyordu. Hesaplar üreteç (function*) olarak yazılır ve kayıt okurken arada `yield` der.
//   bitir(üreteç)  : beklemeden sonuna kadar koşar (eşzamanlı çağıranlar ve testler)
//   sirali(üreteç) : her PARCA_MS'de bir sırayı verir; sonuç aynıdır. Süren hesaplar sırayla birer parça koşar ve her parçadan
//                    sonra olay döngüsü döner: kısa istek, kaç hesap sürerse sürsün en çok bir parça bekler.
// Arada başka istek yazabilir: önbelleğe alan çağıran, hesap sürerken veri değişmişse sonucu saklamaz.
import { setImmediate as siraVer } from 'node:timers/promises';

export const PARCA_MS = 15;
/** Kayıt döngülerinde kaç kayıtta bir yield denir (süreye bakmak her kayıtta pahalı olurdu). */
export const ADIM = 64;

export function bitir(uretec) {
  for (;;) { const a = uretec.next(); if (a.done) return a.value; }
}

let sonuncu = Promise.resolve(); // sıradaki son parçanın bitişi
export async function sirali(uretec, parcaMs = PARCA_MS) {
  try {
    for (;;) {
      const onceki = sonuncu;
      let birak;
      sonuncu = new Promise((r) => { birak = r; });
      await onceki;
      try {
        const bas = performance.now();
        do { const a = uretec.next(); if (a.done) return a.value; } while (performance.now() - bas < parcaMs);
      } finally { siraVer().then(birak); }
    }
  } finally { uretec.return?.(); }
}
