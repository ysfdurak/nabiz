// Zaman yardımcıları ortak paketten gelir (ortak-zaman.js; kaynağı ysfdurak.com/sablonlar/ortak-cati). Burada yalnız
// projenin eski adları ve buraya özgü kısaltmalar durur.
import { trAni, trIso, gunEkle, gunGecerli } from './ortak-zaman.js';
import { VARSAYILAN, kurulumAni, kurulumGunu, saatDilimi, saatFarki } from './saat-dilimi.js';

export { GUN_MS, gunEkle, gunFarki, haftaGunu } from './ortak-zaman.js';
// "istanbul/tr" adları eskiden kaldı; hepsi kurulumun saat dilimine göredir (saat-dilimi.js; ayar boşsa Türkiye).
export { kurulumGunu as istanbulGunu, gunGecerli as gecerliGun };
const iki = (n) => String(n).padStart(2, '0');
/** Gün + saat + dakika (kurulum saatiyle) → an. Saat 24 ertesi gündür, eksi saat önceki gün (vardiya 23:00'te başlar). */
export function anMs(gun, saat = 0, dakika = 0) {
  if (saatDilimi() === VARSAYILAN) return trAni(gun, saat, dakika);
  if (!gunGecerli(gun)) return NaN;
  const dk = Math.round(saat * 60 + dakika), k = ((dk % 1440) + 1440) % 1440;
  return kurulumAni(`${gunEkle(gun, Math.floor(dk / 1440))}T${iki(Math.floor(k / 60))}:${iki(k % 60)}`);
}
/** An → "2026-11-24T14:05:00+03:00" (kurulum saati ve o andaki farkı). */
export function isoTr(ms) {
  if (ms == null || saatDilimi() === VARSAYILAN) return trIso(ms);
  const f = saatFarki(ms), dk = Math.abs(f) / 60_000;
  return `${new Date(ms + f).toISOString().slice(0, 19)}${f < 0 ? '-' : '+'}${iki(Math.floor(dk / 60))}:${iki(dk % 60)}`;
}

/** Ay (1-12). */
export const ay = (gun) => Number(gun.slice(5, 7));
