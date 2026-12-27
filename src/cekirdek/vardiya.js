// Vardiya takvimi: vardiya saatleri, çalışılan günler ve tatiller. Arıza Defteri ile Nabız aynı dosyayı kullanır
// (src/cekirdek/vardiya.js; biri değişirse öteki de değişir). Kaynak veri Arıza Defteri › Tanımlar › Vardiya'dır; Nabız
// onu ana verilerle birlikte alır.
//
// Saatler günün başına göre dakika değil saattir (7,5 = 07:30). Gece yarısını aşan vardiya, saatlerinin çoğunun düştüğü
// güne yazılır: 23:00–07:00 bittiği güne (basSaat -1), 16:00–02:00 başladığı güne (bitSaat 26). Varsayılan üç vardiyada
// (08-16, 16-24, 00-08) sonuç eskisiyle aynıdır.
import { saatDilimi } from './saat-dilimi.js';
import { GUN_MS, anMs, gunEkle, haftaGunu, istanbulGunu } from './zaman.js';

const VARSAYILAN = [
  { no: 1, ad: '1. vardiya', basSaat: 8, bitSaat: 16 },
  { no: 2, ad: '2. vardiya', basSaat: 16, bitSaat: 24 },
  { no: 3, ad: '3. vardiya', basSaat: 0, bitSaat: 8 },
];
const HER_GUN = [1, 2, 3, 4, 5, 6, 0]; // pazartesi … pazar (0 pazar)

/** Geçerli vardiyalar. Dizi yerinde değişir: bütün modüller aynı nesneyi okur. */
export const VARDIYALAR = VARSAYILAN.map((v) => ({ ...v }));
/** Çalışılan hafta günleri (0 pazar … 6 cumartesi) ve kapalı günler (YYYY-AA-GG). */
export const TAKVIM = { calismaGunleri: [...HER_GUN], tatiller: [] };

const sayiMi = (x) => typeof x === 'number' && Number.isFinite(x);
/** Takvimi kurar; verilmeyen ya da bozuk alan varsayılana döner (eski sürüm Arıza Defteri takvim göndermez). */
export function takvimKur({ vardiyalar, calismaGunleri, tatiller } = {}) {
  const v = Array.isArray(vardiyalar) ? vardiyalar.filter((x) => [1, 2, 3].includes(x?.no) && sayiMi(x.basSaat) && sayiMi(x.bitSaat) && x.bitSaat > x.basSaat) : [];
  VARDIYALAR.splice(0, VARDIYALAR.length, ...(v.length ? v : VARSAYILAN).map((x) => ({ no: x.no, ad: `${x.no}. vardiya`, basSaat: x.basSaat, bitSaat: x.bitSaat })));
  const g = Array.isArray(calismaGunleri) ? HER_GUN.filter((x) => calismaGunleri.includes(x)) : [];
  TAKVIM.calismaGunleri = g.length ? g : [...HER_GUN];
  TAKVIM.tatiller = Array.isArray(tatiller) ? [...tatiller] : [];
}

const bul = (no) => VARDIYALAR.find((v) => v.no === no);
// Vardiya saati duvar saatidir: yaz saatinin değiştiği gün gece vardiyası 7 ya da 9 saat sürer. Sınırlar rapor döngüsünde
// binlerce kez sorulduğu için saklanır; dilim yalnız açılışta kurulur, anahtarda yine de durur.
const SINIR = new Map();
const an = (gun, saat) => {
  const k = `${gun}|${saat}|${saatDilimi()}`;
  let t = SINIR.get(k);
  if (t === undefined) {
    t = Math.round(anMs(gun, saat));
    if (SINIR.size >= 20_000) SINIR.clear();
    SINIR.set(k, t);
  }
  return t;
};
/** Vardiyanın başlangıcı ve bitişi (ms). Tanımlı olmayan vardiyada NaN: hiçbir karşılaştırmaya girmez. */
export const vardiyaBasi = (gun, no) => (bul(no) ? an(gun, bul(no).basSaat) : NaN);
export const vardiyaSonu = (gun, no) => (bul(no) ? an(gun, bul(no).bitSaat) : NaN);
export const vardiyaDk = (no) => (bul(no) ? Math.round((bul(no).bitSaat - bul(no).basSaat) * 60) : 0);

/** Bir an hangi vardiyaya düşer? Vardiya dışındaysa no null, gün takvim günüdür. */
export function vardiyaBul(ms) {
  const bugun = istanbulGunu(ms);
  for (const gun of [bugun, gunEkle(bugun, 1), gunEkle(bugun, -1)]) {
    for (const v of VARDIYALAR) if (an(gun, v.basSaat) <= ms && ms < an(gun, v.bitSaat)) return { gun, no: v.no };
  }
  return { gun: bugun, no: null };
}

/** ms'den sonra başlayan ilk vardiya: { gun, no, bas }. */
export function sonrakiVardiya(ms) {
  const bugun = istanbulGunu(ms);
  let en = null;
  for (let i = -1; i <= 2; i++) {
    const gun = gunEkle(bugun, i);
    for (const v of VARDIYALAR) { const bas = an(gun, v.basSaat); if (bas > ms && (!en || bas < en.bas)) en = { gun, no: v.no, bas }; }
  }
  return en;
}

/** O gün çalışılıyor mu (hafta günü ve tatil)? */
export const calismaGunu = (gun) => TAKVIM.calismaGunleri.includes(haftaGunu(gun)) && !TAKVIM.tatiller.includes(gun);

/** Gece yarısından önce başlayan (bittiği güne yazılan) vardiya var mı: gün döngüleri bir gün ileri bakmalı. */
export const oncekiGundenBaslar = () => VARDIYALAR.some((v) => v.basSaat < 0);

/** [bas, bit) aralığına değen vardiyalar: { gun, no, bas, bit, ortakMs }. */
export function araliktakiVardiyalar(bas, bit) {
  const l = [];
  for (let gun = gunEkle(istanbulGunu(bas), -1); anMs(gun) - GUN_MS < bit; gun = gunEkle(gun, 1)) {
    for (const v of VARDIYALAR) {
      const b = an(gun, v.basSaat), s = an(gun, v.bitSaat), ortakMs = Math.min(bit, s) - Math.max(bas, b);
      if (ortakMs > 0) l.push({ gun, no: v.no, bas: b, bit: s, ortakMs });
    }
  }
  return l.sort((x, y) => x.bas - y.bas);
}

/** Saat metni ("07:30") → saat; "24:00" gün sonu. Geçersizse null. */
export function saatOku(m) {
  const p = /^(\d{1,2})[:.](\d{2})$/.exec(String(m ?? '').trim());
  if (!p || +p[2] > 59 || +p[1] > 24 || (+p[1] === 24 && +p[2])) return null;
  return +p[1] + +p[2] / 60;
}
export const saatYaz = (s) => { const dk = ((Math.round(s * 60) % 1440) + 1440) % 1440; return `${String(Math.floor(dk / 60)).padStart(2, '0')}:${String(dk % 60).padStart(2, '0')}`; };
/** Başlangıç ve bitiş saati → { basSaat, bitSaat }: gece yarısını aşan vardiya saatlerinin çoğunun düştüğü güne yazılır. */
export function aralikKur(bas, bit) {
  const b = bas === 24 ? 0 : bas, s = bit === 0 ? 24 : bit;
  if (s > b) return { basSaat: b, bitSaat: s };
  return 24 - b >= s ? { basSaat: b, bitSaat: s + 24 } : { basSaat: b - 24, bitSaat: s };
}
