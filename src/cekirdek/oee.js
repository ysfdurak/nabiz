// OEE (Toplam Ekipman Etkinliği) = Kullanılabilirlik × Performans × Kalite. Saf fonksiyonlar.
//
//   Planlı süre (P)      : vardiya süresi − planlı bakım
//   Çalışma süresi       : P − duruş (6 büyük kaybın duruş olanları: arıza, ayar, küçük duruş, başlangıç)
//   Kullanılabilirlik (A): çalışma / P
//   Performans (Pf)      : (iş adedi × ideal çevrim süresi) / çalışma          ← hız kaybı ve kayıt dışı küçük duruşlar
//   Kalite (K)           : (iş adedi − hatalı) / iş adedi                       ← hata ve hasar
//                          tipler toplanırken adet değil ideal süre ağırlığıyla: koli ile palet hareketi toplanamaz, ayrıca
//                          A × Pf × K ancak böyle OEE'ye eşit çıkar (tek tipte iki yol aynı sonucu verir)
//   OEE                  : A × Pf × K = iyi iş adedi × ideal çevrim süresi / P
// Birden çok vardiya ya da ekipman toplanırken oranların ortalaması alınmaz: süreler ve adetler toplanır, oran sonra
// hesaplanır (uzun vardiya kısa vardiyadan ağır basar). Ekipman tipleri arası toplam ise planlı süreyle ağırlıklıdır.
import { araliktakiVardiyalar } from './vardiya.js';

const oran = (pay, payda) => (payda > 0 ? Math.round((pay / payda) * 1000) / 1000 : null);

/** Satırları toplayıp OEE bileşenlerini verir. satir: { planli_dk, durus_dk, uretilen, hatali, tip }, tipler[tip].idealHiz (adet/saat). */
export function oeeTopla(satirlar, tipler) {
  let P = 0, D = 0, idealDk = 0, iyiIdealDk = 0, uretilen = 0, hatali = 0;
  for (const s of satirlar) {
    const cevrimDk = 60 / tipler[s.tip].idealHiz;
    P += s.planli_dk;
    D += s.durus_dk;
    idealDk += s.uretilen * cevrimDk;
    iyiIdealDk += (s.uretilen - s.hatali) * cevrimDk;
    uretilen += s.uretilen;
    hatali += s.hatali;
  }
  const calisma = P - D;
  // Performans %100'ü geçemez: geçiyorsa ideal hız düşük tanımlanmıştır ya da adet yanlış sayılmıştır (Vorne/oee.com:
  // "ideal cycle time is set incorrectly"). Sayı kırpılmaz, gizlenirse hata da gizlenir; uyarı döner.
  const perf = calisma > 0 ? idealDk / calisma : null;
  return {
    uyari: perf != null && perf > 1.001 ? 'performans_100_ustu' : null,
    planliDk: Math.round(P), durusDk: Math.round(D), uretilen: Math.round(uretilen), hatali: Math.round(hatali),
    kullanilabilirlik: oran(calisma, P),
    performans: oran(idealDk, calisma),
    kalite: oran(iyiIdealDk, idealDk),
    oee: oran(iyiIdealDk, P),
    // Kayıpların dakika karşılığı (şelale): planlı süre → duruş → hız → kalite → değerli süre
    kayipDk: { durus: Math.round(D), hiz: Math.round(calisma - idealDk), kalite: Math.round(idealDk - iyiIdealDk), deger: Math.round(iyiIdealDk) },
  };
}

/** Duruş süresine giren kayıplar; hız ve kalite süreye değil performans ve kalite oranına yansır (Arıza Defteri ile aynı kural). */
export const DURUS_KAYIPLARI = new Set(['ariza', 'ayar', 'kucuk_durus', 'baslangic']);

/**
 * Nabız'da girilip Arıza Defteri'ne gitmeyen (deneme alanı) bitmiş duruşları vardiya satırlarına ekler; girdi değişmez.
 * Duruş, sürdüğü vardiyalara bölünür ve her vardiyada planlı süreyle sınırlanır. Süren vardiyanın üretim satırı henüz yoktur:
 * o dilim için yalnız duruş kadar planlı süre eklenir. İş adedi çalışılan süreyle birlikte azalır: örnek verinin
 * adedi bu duruşu bilmez, olduğu gibi kalırsa duran makine daha hızlı görünür (performans %100'ü geçiyordu).
 */
export function durusEkle(satirlar, duruslar, { ekipmanlar, tipler, simdi }) {
  const anahtar = (gun, v, e) => `${gun}|${v}|${e}`;
  const yeni = satirlar.map((s) => ({ ...s }));
  const dizin = new Map(yeni.map((s) => [anahtar(s.gun, s.vardiya, s.ekipman), s]));
  for (const d of duruslar) {
    if (!d.bitis || !DURUS_KAYIPLARI.has(d.kayip)) continue;
    const tip = ekipmanlar.find((e) => e.kod === d.ekipman)?.tip;
    if (!tip) continue;
    for (const v of araliktakiVardiyalar(d.baslangic, d.bitis)) {
      const son = v.bit;
      const dk = v.ortakMs / 60_000;
      const k = anahtar(v.gun, v.no, d.ekipman);
      const s = dizin.get(k);
      if (s && !s.suren) {
        const once = s.planli_dk - s.durus_dk;
        s.durus_dk += Math.min(dk, Math.max(0, once));
        const pay = once > 0 ? (s.planli_dk - s.durus_dk) / once : 1;
        s.uretilen *= pay;
        s.hatali *= pay;
      }
      else if (s) { s.planli_dk += dk; s.durus_dk += dk; } else if (son > simdi && tipler[tip]?.vardiyalar.includes(v.no)) {
        const satir = { gun: v.gun, vardiya: v.no, ekipman: d.ekipman, tip, planli_dk: dk, durus_dk: dk, uretilen: 0, hatali: 0, suren: true };
        yeni.push(satir);
        dizin.set(k, satir);
      }
    }
  }
  return yeni;
}

/** Ekipman başına, tip başına, gün başına ve depo toplamı. */
export function oeeRaporu(satirlar, tipler, ekipmanlar) {
  const grupla = (anahtar) => {
    const m = new Map();
    for (const s of satirlar) {
      const k = anahtar(s);
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(s);
    }
    return m;
  };
  const ekipman = [...grupla((s) => s.ekipman)].map(([kod, l]) => {
    const e = ekipmanlar.find((x) => x.kod === kod);
    return { kod, ad: e?.ad ?? kod, tip: e?.tip, ...oeeTopla(l, tipler) };
  }).sort((a, b) => (a.oee ?? 1) - (b.oee ?? 1));
  const tip = [...grupla((s) => s.tip)].map(([t, l]) => ({ tip: t, ...oeeTopla(l, tipler) }));
  const gun = [...grupla((s) => s.gun)].sort(([a], [b]) => a.localeCompare(b)).map(([g, l]) => ({ gun: g, ...oeeTopla(l, tipler) }));
  return { depo: oeeTopla(satirlar, tipler), tip, ekipman, gun };
}

/** Dünya sınıfı OEE kıyası (Nakajima, Introduction to TPM, 1988): A %90, Pf %95 ve K %99'un üstü, birlikte yaklaşık %85.
 * Depo ekipmanı için yol gösterici, hedef değil. Kalite burada %99,9 yazıyordu; o sayı ikincil kaynaklardan geliyordu. */
export const DUNYA_SINIFI = { oee: 0.85, kullanilabilirlik: 0.9, performans: 0.95, kalite: 0.99 };
