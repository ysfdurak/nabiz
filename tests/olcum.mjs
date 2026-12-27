// Süre testi, makineden ve yükten bağımsız (27 Aralık 2026). İşin duvar süresi, aynı anda koşan SABİT bir referans işin süresine
// bölünür: sonuç "bu iş kaç referans iştir" oranıdır, yavaş makinede de aynı kalır.
//   - Duvar süresinden, iş parçacığının işlemci SIRASINDA beklediği süre (Linux /proc/self/schedstat) düşülür: başka süreçlerin yükü
//     sonucu değiştirmez, ama işin kendi beklemesi (disk, ağ, zamanlayıcı, uyku) sayılır. Yalnız işlemci süresi ölçmek beklemeyi
//     hiç görmüyordu; yalnız duvar süresi yüklü makinede yanlış kırmızı veriyordu. schedstat yoksa duvar süresi kullanılır.
//   - Referans ve iş dönüşümlü koşar; ikisinin de ortancası alınır.
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const sirada = () => { try { return Number(readFileSync('/proc/self/schedstat', 'utf8').split(' ')[1]) / 1e6; } catch { return 0; } };
const sure = async (fn) => { const k = sirada(), t = performance.now(); await fn(); return performance.now() - t - (sirada() - k); };
const orta = (l) => l.sort((a, b) => a - b)[l.length >> 1];

let db = null;
/** Sabit iş, ürün kodu kullanmaz: SQLite okuma, JSON ayrıştırma, gruplama. DEĞİŞTİRME: bütün oranlar buna göredir. */
function referans() {
  if (!db) {
    db = new DatabaseSync(':memory:');
    db.exec('CREATE TABLE t (id INTEGER PRIMARY KEY, a TEXT, b INTEGER, c TEXT)');
    const y = db.prepare('INSERT INTO t (a, b, c) VALUES (?, ?, ?)');
    db.exec('BEGIN'); for (let i = 0; i < 4000; i++) y.run(`E-${i % 97}`, (i * 7919) % 10007, JSON.stringify({ x: i, y: [i % 7, i % 11], z: 'metin' })); db.exec('COMMIT');
  }
  const m = new Map();
  for (const r of db.prepare('SELECT a, b, c FROM t ORDER BY b').all()) { const o = JSON.parse(r.c); m.set(r.a, (m.get(r.a) || 0) + o.y[0] + r.b); }
  return [...m].sort((x, y) => y[1] - x[1]).map(([a, n]) => `${a};${n}`).join('\n').length;
}

/** @returns {Promise<{ oran: number, ms: number, referansMs: number }>} oran: işin süresi / referansın süresi */
export async function oranOlc(fn, { tekrar = 9, isinma = 2 } = {}) {
  for (let i = 0; i < 10; i++) referans();
  for (let i = 0; i < isinma; i++) await fn(i);
  const r = [], s = [], ref = async (n) => { for (let i = 0; i < n; i++) r.push(await sure(referans)); };
  await ref(3);
  for (let i = 0; i < tekrar; i++) { s.push(await sure(() => fn(isinma + i))); await ref(tekrar < 3 ? 6 : 2); }
  const referansMs = orta(r), ms = orta(s);
  return { oran: ms / referansMs, ms, referansMs };
}
