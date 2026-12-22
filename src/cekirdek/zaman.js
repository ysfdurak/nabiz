// Zaman yardımcıları ortak paketten gelir (ortak-zaman.js; kaynağı ysfdurak.com/sablonlar/ortak-cati). Burada yalnız
// projenin eski adları ve buraya özgü kısaltmalar durur.
import { trAni, trGunu, trIso, gunGecerli } from './ortak-zaman.js';

export { GUN_MS, gunEkle, gunFarki, haftaGunu } from './ortak-zaman.js';
export { trGunu as istanbulGunu, trAni as anMs, trIso as isoTr, gunGecerli as gecerliGun };

/** Ay (1-12). */
export const ay = (gun) => Number(gun.slice(5, 7));
