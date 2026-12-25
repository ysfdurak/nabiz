// Sorgu bütçesi: sık çağrılan uçların SQL sayısı veriden bağımsız kalır ve bir bütçeyi aşmaz.
// Kaynak: ysfdurak.com/sablonlar/sorgu-butcesi/sorgu-butcesi.mjs
// Kopya `esitle.sh` ile gelir, elle değişmez (tara.py → kopya-sapma). Python eşi: sorgu_butcesi.py. Ayrıntı: README.md.
//
// Neden (25 Aralık 2026): Zimmet'te belge iptali satır başına sorgu (N+1) ekledi; PR testleri geçti, gece 1000 kullanıcıda
// p95 11 → 433 ms ve bağlantı düşmeleri çıktı. Gece testi gürültülüdür ve birleştikten sonra koşar; sorgu sayısı ise
// gürültüsüzdür ve PR'da sayılabilir. Test her ucu iki veri büyüklüğünde çağırır: sayı veriyle büyürse ya da projenin
// bütçe dosyasındaki (tests/sorgu-butcesi.json) sınırı aşarsa kırmızı.
//
// Kullanım (node:test):
//   import { sorguSayaci, nodeSqliteSay, butceDenetle, butceOku } from './sorgu-butcesi.mjs';
//   const sayac = sorguSayaci(); await nodeSqliteSay(sayac);          // süreçteki her node:sqlite deyimi sayılır
//   const sonuc = await butceDenetle({ sayac, kur: (buyuk) => alan(buyuk), uclar: { 'GET /api/pano': (o) => o.get('/api/pano') },
//                                      butce: butceOku(new URL('./sorgu-butcesi.json', import.meta.url)) });
//   assert.deepEqual(sonuc.hatalar, []);

import { readFileSync } from 'node:fs';

export const SURUM = '1.0.0';

// İşlem denetimi (BEGIN/COMMIT…) veri sorgusu değildir: sürücüler bunları farklı yollardan gönderir, sayıya katılmaz.
const ISLEM = /^\s*(BEGIN|COMMIT|END|ROLLBACK|SAVEPOINT|RELEASE)\b/i;
const kisa = (sql) => String(sql ?? '?').replace(/\s+/g, ' ').trim().slice(0, 160);

/** Sorgu sayacı. Sürücü bağlayıcıları (nodeSqliteSay, betterSqlite3Say, pgSay) ya da sar() buraya yazar. */
export function sorguSayaci() {
  const geriAl = [];
  let sqller = new Map();
  const s = {
    n: 0,
    /** Bir sorgu yaz (bağlayıcılar çağırır). */
    yaz(sql) {
      if (ISLEM.test(String(sql ?? ''))) return;
      s.n++;
      const k = kisa(sql);
      sqller.set(k, (sqller.get(k) || 0) + 1);
    },
    /** fn sırasında atılan sorgu sayısı; fn söz (Promise) dönerse sayı da söz döner. */
    olc(fn) {
      const once = s.n;
      sqller = new Map();
      const bitir = () => s.n - once;
      const r = fn();
      return r && typeof r.then === 'function' ? r.then(bitir) : bitir();
    },
    /** Son olc() içinde en çok yinelenen sorgular: [[sql, adet], …]. N+1'in hangi sorgu olduğunu söyler. */
    enCok(adet = 3) {
      return [...sqller].sort((a, b) => b[1] - a[1]).slice(0, adet);
    },
    /** nesne'nin adlar'daki yöntemlerini sayan bir kopya (ör. zimmet: store.all/get/run). İlk argüman SQL sayılır. */
    sar(nesne, adlar = ['all', 'get', 'run']) {
      const kopya = Object.create(Object.getPrototypeOf(nesne));
      Object.assign(kopya, nesne);
      for (const ad of adlar) {
        const asil = nesne[ad];
        if (typeof asil !== 'function') throw new TypeError(`sar: ${ad} işlev değil`);
        kopya[ad] = function (...a) { s.yaz(a[0]); return asil.apply(nesne, a); };
      }
      return kopya;
    },
    /** proto'daki yöntemleri yerinde sarar (süreç geneli); sqlAl(this, argümanlar) SQL metnini verir. kaldir() geri alır. */
    yama(proto, adlar, sqlAl) {
      for (const ad of adlar) {
        const asil = proto[ad];
        if (typeof asil !== 'function') throw new TypeError(`yama: ${ad} işlev değil`);
        if (asil.__sorguSayaci) throw new Error(`yama: ${ad} zaten sarılı (sayaç iki kez kuruldu; önce kaldir())`);
        const sarili = function (...a) { s.yaz(sqlAl(this, a)); return asil.apply(this, a); };
        sarili.__sorguSayaci = true;
        proto[ad] = sarili;
        geriAl.push(() => { proto[ad] = asil; });
      }
      return s;
    },
    /** Bütün yamaları geri alır. */
    kaldir() {
      while (geriAl.length) geriAl.pop()();
    },
  };
  return s;
}

/** node:sqlite (DatabaseSync): her deyim çalıştırması (all/get/run/iterate) ve exec sayılır. */
export async function nodeSqliteSay(sayac) {
  const { StatementSync, DatabaseSync } = await import('node:sqlite');
  sayac.yama(StatementSync.prototype, ['all', 'get', 'run', 'iterate'], (st) => st.sourceSQL);
  sayac.yama(DatabaseSync.prototype, ['exec'], (_db, a) => a[0]);
  return sayac;
}

/** better-sqlite3: Database sınıfı verilir (projenin kendi bağımlılığı); deyim prototipi bir örnekten alınır. */
export function betterSqlite3Say(sayac, Database) {
  const db = new Database(':memory:');
  const proto = Object.getPrototypeOf(db.prepare('SELECT 1'));
  db.close();
  sayac.yama(proto, ['all', 'get', 'run', 'iterate'], (st) => st.source);
  sayac.yama(Database.prototype, ['exec'], (_db, a) => a[0]);
  return sayac;
}

/** node-postgres (pg): Client.prototype.query sayılır (Pool.query de buradan geçer). */
export function pgSay(sayac, pg) {
  sayac.yama(pg.Client.prototype, ['query'], (_c, a) => (typeof a[0] === 'string' ? a[0] : a[0]?.text));
  return sayac;
}

/** Bütçe dosyası: { "uclar": { "<uç>": <en çok sorgu> | { "en_cok": n, "pay": k, "neden": "…" } } }. */
export function butceOku(yol) {
  const d = JSON.parse(readFileSync(yol, 'utf8'));
  if (!d || typeof d.uclar !== 'object') throw new Error(`${yol}: "uclar" nesnesi yok`);
  return d.uclar;
}

const sinir = (g) => (typeof g === 'number' ? { en_cok: g, pay: 0 } : { pay: 0, ...g });

/**
 * Her ucu küçük ve büyük veride bir kez (soğuk) çağırır, sorgu sayısını bütçeyle karşılaştırır.
 *   kur(buyuk, sayac) → ortam    (iki büyüklükte veri; sayac, sar() kullanan proje için)
 *   uclar: { ad: (ortam) => … } ya da [[ad, fn], …]; fn söz dönebilir.
 *   butce: butceOku() sonucu.
 * Kurallar: büyük veride sayı küçüktekinden fazlaysa (pay dışında) satır başına sorgu var; küçük veride sayı bütçeyi
 * aşarsa bütçe aşıldı; ölçülen uç bütçede yoksa ya da bütçedeki uç ölçülmüyorsa hata (sessiz düşme yok); bütçe ölçülenin
 * çok üstündeyse (gevşek) hata: düzeltme sonrası sayı düşünce bütçe de düşer, yeni N+1 boşlukta kaybolmaz.
 * SORGU_BUTCESI_YAZ=1: ölçülen sayıları bütçe dosyası biçiminde yazdırır (ilk kurulum; bütçeyi elle gözden geçir).
 */
export async function butceDenetle({ sayac, kur, uclar, butce, gevsek = (n) => n + Math.max(3, Math.ceil(n / 2)) }) {
  const liste = Array.isArray(uclar) ? uclar : Object.entries(uclar);
  const kucuk = await kur(false, sayac), buyuk = await kur(true, sayac);
  const olcum = [], hatalar = [];
  for (const [ad, fn] of liste) {
    const a = await sayac.olc(() => fn(kucuk));
    const b = await sayac.olc(() => fn(buyuk));
    const enCok = sayac.enCok();
    const g = butce[ad] == null ? null : sinir(butce[ad]);
    olcum.push({ ad, kucuk: a, buyuk: b, butce: g?.en_cok ?? null });
    const ipucu = enCok.length ? ` En çok yinelenen: ${enCok.map(([q, n]) => `${n}× ${q}`).join(' | ')}` : '';
    if (!g) { hatalar.push(`${ad}: bütçe dosyasında yok (küçük veride ${a} sorgu)`); continue; }
    if (b > a + g.pay) hatalar.push(`${ad}: küçük veride ${a}, büyük veride ${b} sorgu: sayı veriyle büyüyor (satır başına sorgu).${ipucu}`);
    if (a > g.en_cok) hatalar.push(`${ad}: ${a} sorgu, bütçe ${g.en_cok}.${ipucu}`);
    else if (g.en_cok > gevsek(a)) hatalar.push(`${ad}: bütçe gevşek (${a} sorgu, bütçe ${g.en_cok}); bütçeyi ${a + Math.max(1, Math.ceil(a / 5))} yap`);
    if (g.pay && !g.neden) hatalar.push(`${ad}: pay ${g.pay} gerekçesiz ("neden" yaz)`);
  }
  const olculen = new Set(liste.map(([ad]) => ad));
  for (const ad of Object.keys(butce)) if (!olculen.has(ad)) hatalar.push(`${ad}: bütçe dosyasında var ama ölçülmüyor (uç silindiyse bütçeden de sil)`);
  if (process.env.SORGU_BUTCESI_YAZ) {
    console.log(JSON.stringify({ uclar: Object.fromEntries(olcum.map((o) => [o.ad, o.kucuk + Math.max(1, Math.ceil(o.kucuk / 5))])) }, null, 2));
    for (const o of olcum) console.log(`${o.ad}: küçük ${o.kucuk}, büyük ${o.buyuk}, bütçe ${o.butce}`);
  }
  return { olcum, hatalar };
}
