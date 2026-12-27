// SQLite deposu (node:sqlite, ek paket yok). SQL'lerin hepsi parametrelidir.
// Her satır bir "kum" (alan) içindedir:
//   'ana'        : kurumun gerçek verisi. Demo kurulumunda vitrin verisi; MCP ve entegrasyonlar yalnız bunu kullanır.
//   rastgele kod : ziyaretçinin kendi deneme alanı (çerezle bağlanır, 72 saat sonra silinir). Gönderimler benzetimdir.
//
//   kum     : ziyaretçi alanları (IP'nin kendisi değil, tuzlu özeti)
//   kontrol : vardiya başı otonom bakım kontrolleri (madde sonuçları JSON)
//   etiket  : kırmızı/beyaz etiketler
//   foto    : etiket fotoğrafı (JPEG, en çok 1,5 MB)
//   durus   : elle kaydedilen duruşlar (V2: 6 büyük kayıp; Arıza Defteri'ne de gider)
//   giden   : Arıza Defteri'ne gidecek istekler (kuyruk; hata olursa yeniden denenir). Bir etikete ya da duruşa bağlıdır.
//   sayac   : günlük kullanım sınırları
//   hedef_iz: etiketin hedef tarihi her değiştiğinde eski ve yeni hedef, değiştiren kişi (erteleme görünür kalsın)
//   sorumlu_iz: etiketin sorumlusu her değiştiğinde eski ve yeni sorumlu, değiştiren kişi (devralma görünür kalsın)
//   oturum  : kurum modunda giriş oturumları (anahtarın kendisi değil, özeti)
import { DatabaseSync } from 'node:sqlite';
import { randomBytes } from 'node:crypto';

const kimlik = (onek) => `${onek}-${randomBytes(6).toString('hex')}`;
const ETIKET_SUTUNLARI = 'id, kum, ekipman, renk, madde, tur, aciklama, kisi, olusturma, durus, durum, kapatan, kapanis, kapatma_notu, foto, sorumlu, hedef, ariza_id, kontrol, cagrilan, asama, ret, '
  + '(SELECT COUNT(*) FROM hedef_iz h WHERE h.etiket = etiket.id AND h.yeni > h.eski) AS erteleme, (SELECT h.eski FROM hedef_iz h WHERE h.etiket = etiket.id ORDER BY h.id LIMIT 1) AS ilk_hedef';

const etiketNesnesi = (s) => s && ({
  id: s.id, ekipman: s.ekipman, renk: s.renk, madde: s.madde, tur: s.tur, aciklama: s.aciklama, kisi: s.kisi,
  olusturma: s.olusturma, durus: !!s.durus, durum: s.durum, kapatan: s.kapatan, kapanis: s.kapanis, kapatmaNotu: s.kapatma_notu,
  kum: s.kum, foto: !!s.foto, sorumlu: s.sorumlu, hedef: s.hedef, arizaId: s.ariza_id, kontrol: s.kontrol, cagrilan: s.cagrilan ?? null,
  erteleme: s.erteleme, ilkHedef: s.ilk_hedef ?? null,
  // Aşama (17 Aralık 2026 kör testi): açık/kapalı yetmiyordu; ne kadar beklendiği ve işin ne kadar sürdüğü görünmüyordu.
  // Eski kayıtta boştur: kapalıysa "kapali", sorumlusu varsa "atandi", yoksa "acik" sayılır.
  asama: s.asama ?? (s.durum === 'kapali' ? 'kapali' : s.sorumlu ? 'atandi' : 'acik'), ret: s.ret ?? 0,
});
const kontrolNesnesi = (s) => s && ({
  id: s.id, ekipman: s.ekipman, kisi: s.kisi, gun: s.gun, vardiya: s.vardiya, baslangic: s.baslangic, bitis: s.bitis,
  sonuc: JSON.parse(s.sonuc), nokSayisi: s.nok_sayisi,
});

/**
 * SAYFALI bir etiket sorgusunun (ekran listesi, MCP) üst sınırı. Özet ve dışa aktarma bu sınırla okumaz: sayı ve ortalama
 * veritabanında hesaplanır (etiketDonemOzeti), bütün satır gerekiyorsa limit: null verilir (sınırsız). NB-09'da (24 Aralık 2026)
 * sınır kaldırılmayıp 2.000'den 20.000'e çekilmişti; özet ve Excel çıktısı 20.001. etikette yine sessizce eksik kaldı (27 Aralık 2026).
 */
export const ETIKET_AZAMI = 20_000;
/** limit → SQL: null sınırsız (özet, dışa aktarma); sayı verilirse 1 ile üst arasında. */
const sinirSql = (limit, ust) => (limit == null ? -1 : Math.min(ust, Math.max(1, Math.trunc(limit) || 1)));
/** "Bu kontrol, ekipmanının en az süresinden kısa mı" koşulu: aynı süreyi isteyen ekipmanlar tek kolda. */
function hizliSql(enAzMs, varsayilanMs) {
  const kollar = [...Map.groupBy(Object.entries(enAzMs), ([, ms]) => ms)];
  return { sql: `bitis - baslangic < CASE ${kollar.map(() => 'WHEN ekipman IN (SELECT value FROM json_each(?)) THEN ?').join(' ')} ELSE ? END`.replace('CASE  ELSE ? END', '?'),
    d: [...kollar.flatMap(([ms, l]) => [JSON.stringify(l.map(([kod]) => kod)), ms]), varsayilanMs] };
}
/** Etiket süzgeci → SQL koşulu; liste ve sayım aynı koşulu kullanır ki "200 / 432" tutsun. */
function etiketKosulu(kum, { durum, renk, ekipman, bas, sorumlu, gecikenBugun } = {}) {
  const k = ['kum = ?'], d = [kum];
  if (durum) { k.push('durum = ?'); d.push(durum); }
  if (renk) { k.push('renk = ?'); d.push(renk); }
  if (ekipman) { k.push('ekipman = ?'); d.push(ekipman); }
  if (bas != null) { k.push('olusturma >= ?'); d.push(bas); }
  if (sorumlu) { k.push('sorumlu = ?'); d.push(sorumlu); }
  if (gecikenBugun) { k.push("durum = 'acik' AND hedef < ?"); d.push(gecikenBugun); }
  return { k, d };
}

/** Etiket listesinin koşulu ve sırası. Ekran listesi ile dışa aktarma aynı sırayı verir. */
function etiketSorgusu(kum, { oncelikBugun, ...suzgec } = {}) {
  const { k, d } = etiketKosulu(kum, suzgec);
  const { durum } = suzgec;
  let sira = durum === 'kapali' ? 'kapanis DESC, ' : '';
  if (durum === 'acik' && oncelikBugun) { sira = 'CASE WHEN hedef < ? THEN hedef ELSE \'9999\' END, '; d.push(oncelikBugun); }
  return { sql: `FROM etiket WHERE ${k.join(' AND ')} ORDER BY ${sira}olusturma DESC, id`, d };
}

export function openStore(dosya) {
  const db = new DatabaseSync(dosya);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS meta (anahtar TEXT PRIMARY KEY, deger TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS kum (id TEXT PRIMARY KEY, olusturma INTEGER NOT NULL, son INTEGER NOT NULL, ip TEXT);
    CREATE TABLE IF NOT EXISTS kontrol (
      id TEXT PRIMARY KEY, kum TEXT NOT NULL REFERENCES kum(id) ON DELETE CASCADE, ekipman TEXT NOT NULL, kisi TEXT NOT NULL,
      gun TEXT NOT NULL, vardiya INTEGER NOT NULL, baslangic INTEGER NOT NULL, bitis INTEGER NOT NULL, sonuc TEXT NOT NULL, nok_sayisi INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS kontrol_kum ON kontrol (kum, gun, ekipman);
    -- Kurum alanı ('ana') aylar boyunca büyür: tarih aralıklı sorgular (ekipman listesi, özet, kart) dizinsiz bütün
    -- tabloyu tarıyordu (1 yılda 44 bin kontrol: ekipman listesi 10 ms ve büyüyerek; yük testi, Aralık 2026).
    CREATE INDEX IF NOT EXISTS kontrol_zaman ON kontrol (kum, baslangic);
    CREATE INDEX IF NOT EXISTS kontrol_ekipman_zaman ON kontrol (kum, ekipman, baslangic);
    CREATE TABLE IF NOT EXISTS etiket (
      id TEXT PRIMARY KEY, kum TEXT NOT NULL REFERENCES kum(id) ON DELETE CASCADE, ekipman TEXT NOT NULL,
      renk TEXT NOT NULL CHECK (renk IN ('kirmizi', 'beyaz')), madde TEXT, tur TEXT, aciklama TEXT NOT NULL, kisi TEXT NOT NULL,
      olusturma INTEGER NOT NULL, durus INTEGER NOT NULL DEFAULT 0, durum TEXT NOT NULL CHECK (durum IN ('acik', 'kapali')),
      kapatan TEXT, kapanis INTEGER, kapatma_notu TEXT, foto INTEGER NOT NULL DEFAULT 0,
      sorumlu TEXT, hedef TEXT, ariza_id TEXT, kontrol TEXT);
    CREATE INDEX IF NOT EXISTS etiket_kum ON etiket (kum, durum, olusturma);
    CREATE INDEX IF NOT EXISTS etiket_zaman ON etiket (kum, olusturma);
    CREATE INDEX IF NOT EXISTS etiket_ekipman ON etiket (kum, ekipman, durum, olusturma);
    CREATE TABLE IF NOT EXISTS foto (etiket TEXT PRIMARY KEY REFERENCES etiket(id) ON DELETE CASCADE, kum TEXT NOT NULL, veri BLOB NOT NULL, boyut INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS durus (
      id TEXT PRIMARY KEY, kum TEXT NOT NULL REFERENCES kum(id) ON DELETE CASCADE, ekipman TEXT NOT NULL, tur TEXT NOT NULL, kayip TEXT NOT NULL,
      kisi TEXT NOT NULL, baslangic INTEGER NOT NULL, bitis INTEGER, aciklama TEXT, ariza_id TEXT, olusturma INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS durus_kum ON durus (kum, baslangic);
    CREATE TABLE IF NOT EXISTS giden (
      id INTEGER PRIMARY KEY AUTOINCREMENT, kum TEXT NOT NULL REFERENCES kum(id) ON DELETE CASCADE,
      etiket TEXT REFERENCES etiket(id) ON DELETE CASCADE, durus TEXT REFERENCES durus(id) ON DELETE CASCADE,
      hedef TEXT NOT NULL, govde TEXT NOT NULL, durum TEXT NOT NULL CHECK (durum IN ('bekliyor', 'gonderildi', 'hata', 'benzetim')),
      deneme INTEGER NOT NULL DEFAULT 0, sonraki INTEGER NOT NULL, son_hata TEXT, sonuc TEXT, olusturma INTEGER NOT NULL, guncelleme INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS giden_bekleyen ON giden (durum, sonraki);
    CREATE TABLE IF NOT EXISTS sayac (gun TEXT NOT NULL, anahtar TEXT NOT NULL, sayi INTEGER NOT NULL, PRIMARY KEY (gun, anahtar));
    CREATE TABLE IF NOT EXISTS oturum (ozet TEXT PRIMARY KEY, bitis INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS kisi_pin (kisi TEXT PRIMARY KEY, tuz TEXT NOT NULL, ozet TEXT NOT NULL, guncelleme INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS iz (id INTEGER PRIMARY KEY AUTOINCREMENT, zaman INTEGER NOT NULL, kaydeden TEXT NOT NULL, adina TEXT, islem TEXT NOT NULL, hedef TEXT);
    CREATE INDEX IF NOT EXISTS iz_zaman ON iz (zaman);
    CREATE TABLE IF NOT EXISTS hedef_iz (
      id INTEGER PRIMARY KEY AUTOINCREMENT, etiket TEXT NOT NULL REFERENCES etiket(id) ON DELETE CASCADE,
      zaman INTEGER NOT NULL, kisi TEXT NOT NULL, eski TEXT, yeni TEXT);
    CREATE INDEX IF NOT EXISTS hedef_iz_etiket ON hedef_iz (etiket);
  `);
  // Eski kurulumlar: oturuma kişi sütunu (kişiye özel giriş, GH-011).
  if (!db.prepare('PRAGMA table_info(oturum)').all().some((c) => c.name === 'kisi')) db.exec('ALTER TABLE oturum ADD COLUMN kisi TEXT');
  // Bağlantısız kontrol (kıyas, Aralık 2026): telefonda bekleyen kontrol tekrar gönderilirse iki kez yazılmasın.
  if (!db.prepare('PRAGMA table_info(kontrol)').all().some((c) => c.name === 'istemci_id')) db.exec('ALTER TABLE kontrol ADD COLUMN istemci_id TEXT');
  // Operatörün "kimi çağırdım" notu (Aralık 2026): sorumlu ve hedef bakımda kalır, çağrılan kişi kayda geçer.
  if (!db.prepare('PRAGMA table_info(etiket)').all().some((c) => c.name === 'cagrilan')) db.exec('ALTER TABLE etiket ADD COLUMN cagrilan TEXT');
  // Bağlantısız etiket (Aralık 2026): kontrol kuyruğuyla aynı düzen, tekrar gönderilen etiket iki kez açılmasın.
  if (!db.prepare('PRAGMA table_info(etiket)').all().some((c) => c.name === 'istemci_id')) db.exec('ALTER TABLE etiket ADD COLUMN istemci_id TEXT');
  // Duruşu kimin bitirdiği (17 Aralık 2026 kör testi: teknisyenin açtığı duruşu operatör bitirebiliyordu, iz yoktu).
  if (!db.prepare('PRAGMA table_info(durus)').all().some((c) => c.name === 'bitiren')) db.exec('ALTER TABLE durus ADD COLUMN bitiren TEXT');
  // Aşama ve iz (17 Aralık 2026): acik → atandi → mudahale ⇄ beklemede → (kapanınca) onay → kapali; ret: çözüm kaç kez reddedildi.
  if (!db.prepare('PRAGMA table_info(etiket)').all().some((c) => c.name === 'asama')) db.exec('ALTER TABLE etiket ADD COLUMN asama TEXT');
  if (!db.prepare('PRAGMA table_info(etiket)').all().some((c) => c.name === 'ret')) db.exec('ALTER TABLE etiket ADD COLUMN ret INTEGER NOT NULL DEFAULT 0');
  db.exec(`CREATE TABLE IF NOT EXISTS asama_iz (
    id INTEGER PRIMARY KEY AUTOINCREMENT, etiket TEXT NOT NULL REFERENCES etiket(id) ON DELETE CASCADE,
    zaman INTEGER NOT NULL, kisi TEXT NOT NULL, eski TEXT, yeni TEXT NOT NULL, neden TEXT, notu TEXT);
    CREATE INDEX IF NOT EXISTS asama_iz_etiket ON asama_iz (etiket);`);
  // Sorumlu değişikliği izi (ön test kararı, 18 Aralık 2026): "işi kim kimden aldı" sorusu cevapsızdı (Serkan → Murat görünmüyordu).
  db.exec(`CREATE TABLE IF NOT EXISTS sorumlu_iz (
    id INTEGER PRIMARY KEY AUTOINCREMENT, etiket TEXT NOT NULL REFERENCES etiket(id) ON DELETE CASCADE,
    zaman INTEGER NOT NULL, kisi TEXT NOT NULL, eski TEXT, yeni TEXT);
    CREATE INDEX IF NOT EXISTS sorumlu_iz_etiket ON sorumlu_iz (etiket);`);
  // Kontrol listesi tanımları (17 Aralık 2026 kör testi: maddeler kodda sabitti, kurum kendi listesini giremiyordu).
  // Alan (kum) başına: ziyaretçinin denemesi kurumun listesini değiştirmez. Satır yoksa koddaki varsayılan liste geçerli.
  db.exec(`CREATE TABLE IF NOT EXISTS kontrol_tanim (
    kum TEXT NOT NULL REFERENCES kum(id) ON DELETE CASCADE, tip TEXT NOT NULL, liste TEXT NOT NULL,
    kisi TEXT NOT NULL, guncelleme INTEGER NOT NULL, PRIMARY KEY (kum, tip));`);
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS etiket_istemci ON etiket (kum, istemci_id) WHERE istemci_id IS NOT NULL');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS kontrol_istemci ON kontrol (kum, istemci_id) WHERE istemci_id IS NOT NULL');
  // Ekipman kartının "duruyor mu, etiketsiz sorun var mı" soruları (gece yük testi, 17 Aralık 2026): küçük kısmi dizinler
  db.exec(`CREATE INDEX IF NOT EXISTS kontrol_sorunlu ON kontrol (kum, ekipman, baslangic) WHERE nok_sayisi > 0;
    CREATE INDEX IF NOT EXISTS etiket_madde ON etiket (kum, ekipman, olusturma) WHERE madde IS NOT NULL;
    CREATE INDEX IF NOT EXISTS etiket_duran ON etiket (kum, ekipman) WHERE durum = 'acik' AND durus = 1;
    CREATE INDEX IF NOT EXISTS durus_suren ON durus (kum, ekipman) WHERE bitis IS NULL;
    CREATE INDEX IF NOT EXISTS durus_ekipman ON durus (kum, ekipman, baslangic);`);
  db.prepare("INSERT OR IGNORE INTO kum (id, olusturma, son) VALUES ('ana', 0, 0)").run();

  function islem(fn) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const s = fn();
      db.exec('COMMIT');
      return s;
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  const kontrolYaz = db.prepare('INSERT INTO kontrol (id, kum, ekipman, kisi, gun, vardiya, baslangic, bitis, sonuc, nok_sayisi, istemci_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  const etiketYaz = db.prepare(`INSERT INTO etiket (id, kum, ekipman, renk, madde, tur, aciklama, kisi, olusturma, durus, durum, kapatan, kapanis, kapatma_notu, kontrol, sorumlu, hedef, cagrilan, istemci_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const kontrolEkle = (kum, k) => {
    const id = kimlik('K');
    kontrolYaz.run(id, kum, k.ekipman, k.kisi, k.gun, k.vardiya, k.baslangic, k.bitis, JSON.stringify(k.sonuc), k.sonuc.filter((s) => s.durum === 'nok').length, k.istemciId ?? null);
    return id;
  };
  const etiketEkle = (kum, e) => {
    const id = kimlik('E');
    etiketYaz.run(id, kum, e.ekipman, e.renk, e.madde ?? null, e.tur ?? null, e.aciklama, e.kisi, e.olusturma, e.durus ? 1 : 0, e.durum ?? 'acik',
      e.kapatan ?? null, e.kapanis ?? null, e.kapatmaNotu ?? null, e.kontrol ?? null, e.sorumlu ?? null, e.hedef ?? null, e.cagrilan ?? null, e.istemciId ?? null);
    return id;
  };

  return {
    // --- alanlar -----------------------------------------------------------------------------
    kumOlustur(ip, zaman) {
      const id = randomBytes(18).toString('base64url');
      db.prepare('INSERT INTO kum (id, olusturma, son, ip) VALUES (?, ?, ?, ?)').run(id, zaman, zaman, ip);
      return id;
    },
    kumVar: (id) => !!db.prepare('SELECT 1 FROM kum WHERE id = ?').get(id),
    /** Son kullanım dakikada bir yazılır: her istekte diske yazmak yük altında işlemcinin %12-33'üydü (alan 72 saat yaşar). */
    kumDokun: (id, zaman) => db.prepare('UPDATE kum SET son = ? WHERE id = ? AND son < ?').run(zaman, id, zaman - 60_000),
    kumSayisi: () => db.prepare("SELECT COUNT(*) AS n FROM kum WHERE id != 'ana'").get().n,
    /** Son kullanımı sınırdan eski ziyaretçi alanlarını, içindeki her şeyle siler. */
    kumTemizle: (sinir) => Number(db.prepare("DELETE FROM kum WHERE id != 'ana' AND son < ?").run(sinir).changes),

    /** Bir alanın içeriğini örnek geçmişle değiştirir (vitrin her gün tazelenir; ziyaretçi alanı açılırken dolar). */
    ornekYukle(kum, { kontroller, etiketler }) {
      return islem(() => {
        db.prepare('DELETE FROM kontrol WHERE kum = ?').run(kum);
        db.prepare('DELETE FROM etiket WHERE kum = ?').run(kum);
        db.prepare('DELETE FROM durus WHERE kum = ?').run(kum);
        db.prepare('DELETE FROM kontrol_tanim WHERE kum = ?').run(kum);
        const kimlikler = kontroller.map((k) => kontrolEkle(kum, k));
        // Örnek etiket, kontrolün dizideki sırasını taşır (kontrolSira); kimlik ancak eklenince belli olur
        for (const { kontrolSira, ...e } of etiketler) etiketEkle(kum, { ...e, kontrol: kontrolSira != null ? kimlikler[kontrolSira] : e.kontrol ?? null });
        return { kontrol: kontroller.length, etiket: etiketler.length };
      });
    },

    // --- kontroller ----------------------------------------------------------------------------
    kontrolEkle,
    /** Dönem hesapları (uyum, olgunluk, OEE) bütün kontrolü okur: varsayılan sınırsızdır; limit yalnız ekran listesi içindir. */
    kontroller(kum, { bas = 0, ekipman, limit = null } = {}) {
      const k = ['kum = ?', 'baslangic >= ?'];
      const d = [kum, bas];
      if (ekipman) { k.push('ekipman = ?'); d.push(ekipman); }
      return db.prepare(`SELECT * FROM kontrol WHERE ${k.join(' AND ')} ORDER BY baslangic DESC LIMIT ${sinirSql(limit, 100_000)}`).all(...d).map(kontrolNesnesi);
    },
    /**
     * Dönem kontrolleri veritabanında gruplanır: ekipman × gün × vardiya başına adet ve hızlı yapılan (hizli). Özet ve olgunluk
     * bütün kontrolü maddeleriyle belleğe alıyordu; 28 günde 100.000 kontrolde 320 MB'lık kap sınırına dayanıyordu (27 Aralık 2026).
     * enAzMs: {ekipman kodu: ms}, bundan kısa süren kontrol hızlıdır; listede olmayan ekipman için varsayilanMs.
     */
    kontrolDonemOzeti(kum, bas, enAzMs = {}, varsayilanMs = 0) {
      const { sql, d } = hizliSql(enAzMs, varsayilanMs);
      return db.prepare(`SELECT ekipman, gun, vardiya, COUNT(*) AS adet, SUM(${sql}) AS hizli FROM kontrol WHERE kum = ? AND baslangic >= ? GROUP BY ekipman, gun, vardiya`).all(...d, kum, bas);
    },
    /** Hızlı kontrol yapan kişiler, çoktan aza; eşitlikte son hızlı kontrolü yeni olan önce. */
    hizliKontrolKisileri(kum, bas, enAzMs = {}, varsayilanMs = 0, limit = 3) {
      const { sql, d } = hizliSql(enAzMs, varsayilanMs);
      return db.prepare(`SELECT kisi, COUNT(*) AS adet FROM kontrol WHERE kum = ? AND baslangic >= ? AND ${sql} GROUP BY kisi ORDER BY adet DESC, MAX(baslangic) DESC LIMIT ?`).all(kum, bas, ...d, limit);
    },
    /** Dönemde "Sorun var" denen maddeler: Map("ekipman|madde" → adet), en yeni kontrolden eskiye. Satırlar tek tek okunur, biriktirilmez. */
    sorunluMaddeler(kum, bas) {
      const m = new Map();
      for (const k of db.prepare('SELECT ekipman, sonuc FROM kontrol WHERE kum = ? AND baslangic >= ? AND nok_sayisi > 0 ORDER BY baslangic DESC, rowid DESC').iterate(kum, bas)) {
        for (const s of JSON.parse(k.sonuc)) if (s.durum === 'nok') { const a = `${k.ekipman}|${s.madde}`; m.set(a, (m.get(a) || 0) + 1); }
      }
      return m;
    },
    /** Ekipman listesi için hafif sürüm: sonuç maddeleri (JSON) okunmaz, ayrıştırılmaz. */
    kontrolOzetleri: (kum, bas) => db.prepare('SELECT id, ekipman, kisi, gun, vardiya, baslangic, bitis, nok_sayisi FROM kontrol WHERE kum = ? AND baslangic >= ? ORDER BY baslangic DESC')
      .all(kum, bas).map((s) => ({ id: s.id, ekipman: s.ekipman, kisi: s.kisi, gun: s.gun, vardiya: s.vardiya, baslangic: s.baslangic, bitis: s.bitis, nokSayisi: s.nok_sayisi })),
    /** Sorunlu (nok'lu) kontrolü olan ekipmanlar; ilk: o ekipmandaki ilk sorunlu kontrolün başlangıcı (öncesi sonucu değiştirmez). */
    sorunluEkipmanlar: (kum, bas, ekipman = null) => db.prepare(`SELECT ekipman, MIN(baslangic) AS ilk FROM kontrol WHERE kum = ? AND baslangic >= ? AND nok_sayisi > 0${ekipman ? ' AND ekipman = ?' : ''} GROUP BY ekipman`)
      .all(...[kum, bas, ekipman].filter((x) => x != null)),
    /** Bir ekipmanın kontrolleri, sonuç maddeleri ayrıştırılmadan (sonucMetni: JSON metni). */
    kontrollerHam: (kum, ekipman, bas) => db.prepare('SELECT id, kisi, gun, vardiya, bitis, nok_sayisi AS nokSayisi, sonuc AS sonucMetni FROM kontrol WHERE kum = ? AND ekipman = ? AND baslangic >= ? ORDER BY baslangic DESC').all(kum, ekipman, bas),
    /**
     * Sorunlu her ekipmanın kontrolleri ve maddeye bağlı etiketleri tek seferde: Map(ekipman → liste). Etiketsiz sorun hesabı
     * (ekipman listesi, özet, kart) sorunlu ekipman başına iki sorgu atıyordu (sorgu bütçesi, 25 Aralık 2026). Her grup ekipman
     * başına sorgunun dizini ve sırasıyla gelir: kontroller kontrol_ekipman_zaman'dan başlangıcı yeniden eskiye, etiketler etiket_madde'den.
     */
    sorunluToplu(kum, bas, ekipman = null) {
      const grupla = (satirlar) => {
        const m = new Map();
        for (const { _k, ...x } of satirlar) { const l = m.get(_k); if (l) l.push(x); else m.set(_k, [x]); }
        return m;
      };
      const sorunlu = this.sorunluEkipmanlar(kum, bas, ekipman);
      const kontrol = grupla(db.prepare(`SELECT k.id, k.kisi, k.gun, k.vardiya, k.bitis, k.nok_sayisi AS nokSayisi, k.sonuc AS sonucMetni, k.ekipman AS _k
        FROM json_each(?) s CROSS JOIN kontrol k INDEXED BY kontrol_ekipman_zaman
        ON k.kum = ? AND k.ekipman = s.value ->> '$.ekipman' AND k.baslangic >= s.value ->> '$.ilk'`).all(JSON.stringify(sorunlu), kum));
      for (const [k, l] of kontrol) kontrol.set(k, l.reverse());
      const madde = grupla(db.prepare(`SELECT e.madde, e.kontrol, e.durum, e.olusturma, e.kapanis, e.ekipman AS _k
        FROM json_each(?) s CROSS JOIN etiket e INDEXED BY etiket_madde ON e.kum = ? AND e.ekipman = s.value
        WHERE e.madde IS NOT NULL AND (e.durum = 'acik' OR e.olusturma >= ?)`).all(JSON.stringify(sorunlu.map((x) => x.ekipman)), kum, bas));
      return sorunlu.map(({ ekipman: kod, ilk }) => ({ ekipman: kod, ilk, kontroller: kontrol.get(kod) ?? [], etiketler: madde.get(kod) ?? [] }));
    },
    /** Alandaki ilk kontrolün günü: uyumun paydası bundan önceki günleri saymaz. */
    ilkKontrolGunu: (kum) => db.prepare('SELECT MIN(gun) AS gun FROM kontrol WHERE kum = ?').get(kum)?.gun ?? null,
    /** Kişinin [bas, bit) aralığında başlamış kontrolleri, bitişe göre sıralı (aynı anda iki kontrol denetimi). */
    kisiKontrolleri: (kum, kisi, bas, bit) => db.prepare('SELECT id, ekipman, baslangic, bitis FROM kontrol WHERE kum = ? AND baslangic >= ? AND baslangic < ? AND kisi = ? ORDER BY bitis')
      .all(kum, bas, bit, kisi),
    kontrolBul: (kum, id) => kontrolNesnesi(db.prepare('SELECT * FROM kontrol WHERE kum = ? AND id = ?').get(kum, id)),
    kontrolIstemcidenBul: (kum, istemciId) => kontrolNesnesi(db.prepare('SELECT * FROM kontrol WHERE kum = ? AND istemci_id = ?').get(kum, istemciId)),

    // --- etiketler -----------------------------------------------------------------------------
    etiketEkle,
    etiketBul: (kum, id) => etiketNesnesi(db.prepare(`SELECT ${ETIKET_SUTUNLARI} FROM etiket WHERE kum = ? AND id = ?`).get(kum, id)),
    etiketIstemcidenBul: (kum, istemciId) => etiketNesnesi(db.prepare(`SELECT ${ETIKET_SUTUNLARI} FROM etiket WHERE kum = ? AND istemci_id = ?`).get(kum, istemciId)),
    /** oncelikBugun: açıklar için geciken (en eski hedef) üstte; kapalılarda sıra son kapanana göredir. */
    etiketler(kum, { limit = 500, atla = 0, ...suzgec } = {}) {
      const { sql, d } = etiketSorgusu(kum, suzgec);
      return db.prepare(`SELECT ${ETIKET_SUTUNLARI} ${sql} LIMIT ${sinirSql(limit, ETIKET_AZAMI)} OFFSET ${Math.max(0, Math.trunc(atla) || 0)}`).all(...d).map(etiketNesnesi);
    },
    /**
     * Dışa aktarma için: süzgece uyan bütün etiketlerin yalnız kimliği, listedeki sırayla. Satırlar etiketSayfasi ile parça
     * parça okunur: bellek etiket sayısıyla büyümez, aktarma sürerken açılan ya da kapanan etiket sırayı kaydırmaz.
     */
    etiketKimlikleri(kum, suzgec = {}) {
      const { sql, d } = etiketSorgusu(kum, suzgec);
      const l = [];
      for (const { id } of db.prepare(`SELECT id ${sql}`).iterate(...d)) l.push(id);
      return l;
    },
    /** Açık etiketlerin yönetici özetinde sayılan alanları, listedeki sırayla (açıklama ve öteki metinler okunmaz). */
    acikEtiketAlanlari(kum) {
      const { sql, d } = etiketSorgusu(kum, { durum: 'acik' });
      return db.prepare(`SELECT id, renk, durum, hedef, sorumlu, olusturma, (SELECT COUNT(*) FROM hedef_iz h WHERE h.etiket = etiket.id AND h.yeni > h.eski) AS erteleme,
        (SELECT h.eski FROM hedef_iz h WHERE h.etiket = etiket.id ORDER BY h.id LIMIT 1) AS ilkHedef ${sql}`).all(...d);
    },
    /**
     * Dönemde açılan etiketler, olgunluk ölçütlerinin baktığı alanlara göre gruplanmış (adet). Tarihler gruba girmez, yalnız ölçütün
     * sorduğu cevap girer (zamaninda: hedef gününde kapandı; gecikti: açık ve hedefi geçti): gün gün gruplanınca 28 güne yayılmış
     * 100.000 etiket yine on binlerce satır oluyordu (27 Aralık 2026). Kapanış günü Türkiye günüdür (UTC+3).
     */
    etiketOlgunlukSayimi: (kum, bas, bugun) => db.prepare(`SELECT ekipman, renk, madde, durum, (kontrol IS NOT NULL AND kontrol <> '') AS kontrol,
      (hedef IS NULL OR hedef = '' OR date(kapanis / 1000, 'unixepoch', '+3 hours') <= hedef) AS zamaninda, (durum = 'acik' AND hedef <> '' AND hedef < ?) AS gecikti, COUNT(*) AS adet
      FROM etiket WHERE kum = ? AND olusturma >= ? GROUP BY 1, 2, 3, 4, 5, 6, 7`).all(bugun, kum, bas),
    /** Verilen kimliklerin etiketleri, verilen sırayla (arada silinen atlanır). +kum: sayfa kimlik diziniyle okunur, alanın bütün etiketleri taranmaz. */
    etiketSayfasi(kum, idler) {
      const m = new Map(db.prepare(`SELECT ${ETIKET_SUTUNLARI} FROM etiket WHERE id IN (SELECT value FROM json_each(?)) AND +kum = ?`).all(JSON.stringify(idler), kum).map((s) => [s.id, etiketNesnesi(s)]));
      return idler.map((id) => m.get(id)).filter(Boolean);
    },
    /** Aynı süzgece uyan bütün etiketlerin sayısı: liste kesildiyse ekran "200 / 432" der. */
    etiketSayisi(kum, suzgec = {}) {
      const { k, d } = etiketKosulu(kum, suzgec);
      return db.prepare(`SELECT COUNT(*) AS n FROM etiket WHERE ${k.join(' AND ')}`).get(...d).n;
    },
    /**
     * Dönemde (olusturma >= bas) açılan etiketler, renk başına: adet, kapanan adet ve ortalama kapanma süresi (ms). Veritabanında
     * hesaplanır; satır listesi okunmaz, sınır yoktur (ortak kural K2).
     */
    etiketDonemOzeti(kum, bas) {
      const { k, d } = etiketKosulu(kum, { bas });
      return db.prepare(`SELECT renk, COUNT(*) AS adet, SUM(durum = 'kapali') AS kapali, AVG(CASE WHEN durum = 'kapali' THEN kapanis - olusturma END) AS ortKapanmaMs
        FROM etiket WHERE ${k.join(' AND ')} GROUP BY renk`).all(...d);
    },
    /** Açık etiketlerin sayım için gereken alanları (erteleme alt sorguları ve nesne kurma yok). */
    acikOzet: (kum) => db.prepare("SELECT ekipman, renk, durus, hedef FROM etiket WHERE kum = ? AND durum = 'acik'").all(kum),
    /** Bir ekipmanın açık etiketlerinde aynı sorunu aramak için. */
    acikAciklamalar: (kum, ekipman) => db.prepare("SELECT id, madde, aciklama, olusturma FROM etiket WHERE kum = ? AND ekipman = ? AND durum = 'acik' ORDER BY olusturma DESC").all(kum, ekipman),
    /** Bir ekipmanın kontrol maddesine bağlı etiketleri: açıklar ve bas'tan beri açılanlar. */
    maddeEtiketleri: (kum, ekipman, bas) => db.prepare("SELECT madde, kontrol, durum, olusturma, kapanis FROM etiket WHERE kum = ? AND ekipman = ? AND madde IS NOT NULL AND (durum = 'acik' OR olusturma >= ?)").all(kum, ekipman, bas),
    /** "Çalışamıyor" işaretli açık etiketi olan ekipman kodları. */
    etiketleDuranlar: (kum) => db.prepare("SELECT DISTINCT ekipman FROM etiket WHERE kum = ? AND durum = 'acik' AND durus = 1").all(kum).map((x) => x.ekipman),
    /** Yalnız açık etiket kapanır; döner: değişen satır sayısı (0 = zaten kapalı ya da yok). */
    /** Kapatır. asama: 'onay' (açan onaylayacak) ya da 'kapali'. */
    etiketKapat: (kum, id, { kapatan, kapanis, not, asama = 'kapali' }) => islem(() => {
      const e = db.prepare("SELECT asama, durum, sorumlu FROM etiket WHERE kum = ? AND id = ? AND durum = 'acik'").get(kum, id);
      if (!e) return 0;
      db.prepare("UPDATE etiket SET durum = 'kapali', kapatan = ?, kapanis = ?, kapatma_notu = ?, asama = ? WHERE kum = ? AND id = ?").run(kapatan, kapanis, not, asama, kum, id);
      db.prepare('INSERT INTO asama_iz (etiket, zaman, kisi, eski, yeni, notu) VALUES (?, ?, ?, ?, ?, ?)').run(id, kapanis, kapatan, e.asama ?? (e.sorumlu ? 'atandi' : 'acik'), asama, not);
      return 1;
    }),
    /** Açık etiketin aşamasını değiştirir (kapatma ve yeniden açma hariç). eski verilirse yalnız o aşamadaysa değişir. */
    etiketAsama: (kum, id, { yeni, kisi, zaman, neden = null, not = null, eskiler, sorumlu }) => islem(() => {
      const e = db.prepare('SELECT asama, durum, sorumlu FROM etiket WHERE kum = ? AND id = ?').get(kum, id);
      if (!e) return 0;
      const eski = e.asama ?? (e.durum === 'kapali' ? 'kapali' : e.sorumlu ? 'atandi' : 'acik');
      if (eskiler && !eskiler.includes(eski)) return 0;
      if (sorumlu !== undefined && sorumlu !== e.sorumlu) {
        db.prepare('UPDATE etiket SET sorumlu = ? WHERE kum = ? AND id = ?').run(sorumlu, kum, id);
        db.prepare('INSERT INTO sorumlu_iz (etiket, zaman, kisi, eski, yeni) VALUES (?, ?, ?, ?, ?)').run(id, zaman, kisi, e.sorumlu, sorumlu);
      }
      db.prepare('UPDATE etiket SET asama = ? WHERE kum = ? AND id = ?').run(yeni, kum, id);
      db.prepare('INSERT INTO asama_iz (etiket, zaman, kisi, eski, yeni, neden, notu) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, zaman, kisi, eski, yeni, neden, not);
      return 1;
    }),
    /** Onay bekleyen çözüm reddedildi: etiket yeniden açılır, müdahaleye döner. */
    etiketReddet: (kum, id, { kisi, zaman, neden }) => islem(() => {
      const n = db.prepare("UPDATE etiket SET durum = 'acik', asama = 'mudahale', kapatan = NULL, kapanis = NULL, kapatma_notu = NULL, ret = ret + 1 WHERE kum = ? AND id = ? AND durum = 'kapali' AND asama = 'onay'").run(kum, id).changes;
      if (n) db.prepare("INSERT INTO asama_iz (etiket, zaman, kisi, eski, yeni, neden) VALUES (?, ?, ?, 'onay', 'mudahale', ?)").run(id, zaman, kisi, neden);
      return Number(n);
    }),
    kontrolTanimlari: (kum) => Object.fromEntries(db.prepare('SELECT tip, liste FROM kontrol_tanim WHERE kum = ?').all(kum).map((r) => [r.tip, JSON.parse(r.liste)])),
    kontrolTanimYaz: (kum, tip, liste, kisi, zaman) => db.prepare('INSERT INTO kontrol_tanim (kum, tip, liste, kisi, guncelleme) VALUES (?, ?, ?, ?, ?) ON CONFLICT(kum, tip) DO UPDATE SET liste = excluded.liste, kisi = excluded.kisi, guncelleme = excluded.guncelleme').run(kum, tip, JSON.stringify(liste), kisi, zaman),
    kontrolTanimSil: (kum, tip) => db.prepare('DELETE FROM kontrol_tanim WHERE kum = ? AND tip = ?').run(kum, tip),
    asamaIzi: (kum, id) => db.prepare('SELECT a.zaman, a.kisi, a.eski, a.yeni, a.neden, a.notu FROM asama_iz a JOIN etiket e ON e.id = a.etiket WHERE e.kum = ? AND a.etiket = ? ORDER BY a.id').all(kum, id),
    /** Çok etiketin aşama izi tek sorguda (liste ve CSV süreleri için). */
    asamaIzleri: (kum, idler) => {
      if (!idler.length) return [];
      // Kimlikler tek JSON değişkeniyle gider: her kimliğe bir "?" 32.766 değişken sınırına takılırdı (sınırsız dışa aktarma)
      // CROSS JOIN: önce kimlikler, sonra dizin; planlayıcı sıra için bütün iz tablosunu tarıyordu (1.000'lik sayfada 240.000 satır)
      return db.prepare('SELECT a.etiket, a.zaman, a.eski, a.yeni, a.neden FROM json_each(?) j CROSS JOIN asama_iz a INDEXED BY asama_iz_etiket ON a.etiket = j.value ORDER BY +a.id').all(JSON.stringify(idler));
    },
    etiketBaglanti(kum, id, { arizaId }) {
      db.prepare('UPDATE etiket SET ariza_id = ? WHERE kum = ? AND id = ?').run(arizaId, kum, id);
    },
    /** Yalnız açık etiketin sorumlusu ve hedefi değişir; döner: değişen satır sayısı. */
    etiketAta: (kum, id, { sorumlu, hedef, kisi, zaman }) => islem(() => {
      const onceki = db.prepare("SELECT hedef, sorumlu FROM etiket WHERE kum = ? AND id = ? AND durum = 'acik'").get(kum, id);
      if (!onceki) return 0;
      db.prepare('UPDATE etiket SET sorumlu = ?, hedef = ? WHERE kum = ? AND id = ?').run(sorumlu, hedef, kum, id);
      // Sorumlu atanınca "Açık" → "Atandı"; sorumlu kaldırılınca geri (müdahaledeki iş aşamasını korur)
      const a = db.prepare('SELECT asama, sorumlu FROM etiket WHERE kum = ? AND id = ?').get(kum, id);
      const simdiki = a.asama ?? (a.sorumlu ? 'atandi' : 'acik');
      const yeni = sorumlu && simdiki === 'acik' ? 'atandi' : !sorumlu && simdiki === 'atandi' ? 'acik' : simdiki;
      if (yeni !== (a.asama ?? null)) db.prepare('UPDATE etiket SET asama = ? WHERE kum = ? AND id = ?').run(yeni, kum, id);
      if (yeni !== simdiki) db.prepare('INSERT INTO asama_iz (etiket, zaman, kisi, eski, yeni) VALUES (?, ?, ?, ?, ?)').run(id, zaman, kisi, simdiki, yeni);
      if (onceki.hedef !== hedef) db.prepare('INSERT INTO hedef_iz (etiket, zaman, kisi, eski, yeni) VALUES (?, ?, ?, ?, ?)').run(id, zaman, kisi, onceki.hedef, hedef);
      if ((onceki.sorumlu ?? null) !== (sorumlu ?? null)) db.prepare('INSERT INTO sorumlu_iz (etiket, zaman, kisi, eski, yeni) VALUES (?, ?, ?, ?, ?)').run(id, zaman, kisi, onceki.sorumlu, sorumlu);
      return 1;
    }),
    /** Etiketin sorumlu değişiklikleri (eski → yeni, değiştiren), eskiden yeniye. */
    sorumluIzi: (kum, id) => db.prepare('SELECT s.zaman, s.kisi, s.eski, s.yeni FROM sorumlu_iz s JOIN etiket e ON e.id = s.etiket WHERE e.kum = ? AND s.etiket = ? ORDER BY s.id').all(kum, id),
    /** Etiketin hedef tarihi değişiklikleri, eskiden yeniye. */
    hedefIzi: (kum, id) => db.prepare('SELECT h.zaman, h.kisi, h.eski, h.yeni FROM hedef_iz h JOIN etiket e ON e.id = h.etiket WHERE e.kum = ? AND h.etiket = ? ORDER BY h.id').all(kum, id),

    // --- fotoğraf ------------------------------------------------------------------------------
    fotoYaz(kum, etiket, veri) {
      return islem(() => {
        db.prepare('INSERT INTO foto (etiket, kum, veri, boyut) VALUES (?, ?, ?, ?) ON CONFLICT(etiket) DO UPDATE SET veri = excluded.veri, boyut = excluded.boyut').run(etiket, kum, veri, veri.length);
        db.prepare('UPDATE etiket SET foto = 1 WHERE kum = ? AND id = ?').run(kum, etiket);
      });
    },
    fotoOku: (kum, etiket) => db.prepare('SELECT veri FROM foto WHERE kum = ? AND etiket = ?').get(kum, etiket)?.veri ?? null,

    // --- duruşlar -------------------------------------------------------------------------------
    durusEkle(kum, d) {
      const id = kimlik('D');
      db.prepare('INSERT INTO durus (id, kum, ekipman, tur, kayip, kisi, baslangic, bitis, aciklama, olusturma) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(id, kum, d.ekipman, d.tur, d.kayip, d.kisi, d.baslangic, d.bitis ?? null, d.aciklama ?? null, d.olusturma);
      return id;
    },
    durusBul: (kum, id) => db.prepare('SELECT * FROM durus WHERE kum = ? AND id = ?').get(kum, id) ?? null,
    duruslar(kum, { ekipman, acik, bas, limit = 200 } = {}) {
      const k = ['kum = ?'];
      const d = [kum];
      if (ekipman) { k.push('ekipman = ?'); d.push(ekipman); }
      if (acik) k.push('bitis IS NULL');
      if (bas != null) { k.push('baslangic >= ?'); d.push(bas); }
      return db.prepare(`SELECT * FROM durus WHERE ${k.join(' AND ')} ORDER BY baslangic DESC LIMIT ${sinirSql(limit, 1000)}`).all(...d);
    },
    /** Süren duruş kaydı olan ekipman kodları. */
    kayitlaDuranlar: (kum) => db.prepare('SELECT DISTINCT ekipman FROM durus WHERE kum = ? AND bitis IS NULL').all(kum).map((x) => x.ekipman),
    /** Verilen aralıkla çakışan en yeni duruş (bitis null: hâlâ sürüyor). */
    // Planlı bakım duruşla çakışabilir (arıza onarılırken bakımı da yapılır); yalnız başka bir planlı bakımla çakışmaz
    cakisanDurus: (kum, ekipman, baslangic, bitis, planli = false) => db.prepare('SELECT * FROM durus WHERE kum = ? AND ekipman = ? AND (kayip = \'planli\') = ? AND baslangic < ? AND (bitis IS NULL OR bitis > ?) ORDER BY baslangic DESC LIMIT 1')
      .get(kum, ekipman, planli ? 1 : 0, bitis ?? Number.MAX_SAFE_INTEGER, baslangic) ?? null,
    /** Yalnız devam eden duruş bitirilir; döner: değişen satır sayısı. */
    durusBitir: (kum, id, bitis, bitiren = null) => Number(db.prepare('UPDATE durus SET bitis = ?, bitiren = ? WHERE kum = ? AND id = ? AND bitis IS NULL').run(bitis, bitiren, kum, id).changes),
    durusBaglanti: (kum, id, arizaId) => db.prepare('UPDATE durus SET ariza_id = ? WHERE kum = ? AND id = ?').run(arizaId, kum, id),

    // --- giden kutusu --------------------------------------------------------------------------
    gidenEkle(kum, { etiket = null, durus = null, hedef, govde, durum = 'bekliyor', sonuc = null }, zaman) {
      return Number(db.prepare('INSERT INTO giden (kum, etiket, durus, hedef, govde, durum, sonraki, sonuc, olusturma, guncelleme) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(kum, etiket, durus, hedef, JSON.stringify(govde), durum, zaman, sonuc && JSON.stringify(sonuc), zaman, zaman).lastInsertRowid);
    },
    /** Zamanı gelmiş bekleyen gönderimler (yalnız 'ana' alanı; ziyaretçi gönderimleri benzetimdir). */
    /** Kuyruk izleme: bekleyen, kalıcı hatada kalan (ölü mektup) ve en eski bekleyenin yaşı. */
    gidenDurumu: (kum) => db.prepare("SELECT SUM(durum = 'bekliyor') AS bekliyor, SUM(durum = 'hata') AS hata, MIN(CASE WHEN durum = 'bekliyor' THEN olusturma END) AS enEski FROM giden WHERE kum = ?").get(kum),
    gidenBekleyen: (zaman, limit = 20) => db.prepare("SELECT * FROM giden WHERE kum = 'ana' AND durum = 'bekliyor' AND sonraki <= ? ORDER BY id LIMIT ?")
      .all(zaman, limit).map((s) => ({ ...s, govde: JSON.parse(s.govde) })),
    gidenSonuc(id, { durum, sonuc, hata, sonraki }, zaman) {
      db.prepare('UPDATE giden SET durum = ?, sonuc = COALESCE(?, sonuc), son_hata = ?, sonraki = COALESCE(?, sonraki), deneme = deneme + 1, guncelleme = ? WHERE id = ?')
        .run(durum, sonuc ? JSON.stringify(sonuc) : null, hata ?? null, sonraki ?? null, zaman, id);
    },
    gidenBul: (kum, id) => { const s = db.prepare('SELECT * FROM giden WHERE kum = ? AND id = ?').get(kum, id); return s && { ...s, govde: JSON.parse(s.govde), sonuc: s.sonuc ? JSON.parse(s.sonuc) : null }; },
    /** Kişisi ayrıldığı için duran gönderimi yeni kişiyle yeniden kuyruğa koyar (yalnız 'hata' durumundaysa). */
    gidenKisiYenile: (id, govde, zaman) => Number(db.prepare("UPDATE giden SET govde = ?, durum = 'bekliyor', deneme = 0, sonraki = ?, son_hata = NULL, sonuc = NULL, guncelleme = ? WHERE id = ? AND durum = 'hata'")
      .run(JSON.stringify(govde), zaman, zaman, id).changes),
    /** Reddedilen gönderimi yeni gövdeyle (ör. doğru arıza türü) yeniden kuyruğa koyar. */
    gidenGovdeYenile(id, govde, zaman) { return this.gidenKisiYenile(id, govde, zaman); },
    /** Yönetici "hepsini yeniden gönder": hatada kalanlar (kişi bekleyenler hariç) sıfırdan, bekleyenler hemen denenir. */
    gidenTopluYenile(kum, zaman) {
      return islem(() => {
        const hata = Number(db.prepare(`UPDATE giden SET durum = 'bekliyor', deneme = 0, sonraki = ?, son_hata = NULL, guncelleme = ? WHERE kum = ? AND durum = 'hata'
          AND (sonuc IS NULL OR sonuc NOT LIKE '%kisiGerekli%')`).run(zaman, zaman, kum).changes);
        const bekleyen = Number(db.prepare("UPDATE giden SET sonraki = ? WHERE kum = ? AND durum = 'bekliyor' AND sonraki > ?").run(zaman, kum, zaman).changes);
        return { hata, bekleyen };
      });
    },
    etiketTurYaz: (kum, id, tur) => Number(db.prepare('UPDATE etiket SET tur = ? WHERE kum = ? AND id = ?').run(tur, kum, id).changes),
    /** Bir etiketin (E-…) ya da duruşun (D-…) gönderimleri. */
    gidenler: (kum, kaynak) => db.prepare(`SELECT id, hedef, govde, durum, deneme, son_hata, sonuc, olusturma, guncelleme FROM giden WHERE kum = ? AND ${String(kaynak).startsWith('D-') ? 'durus' : 'etiket'} = ? ORDER BY id`)
      .all(kum, kaynak).map((s) => ({ ...s, govde: JSON.parse(s.govde), sonuc: s.sonuc ? JSON.parse(s.sonuc) : null })),
    gidenOzet: () => db.prepare("SELECT durum, COUNT(*) AS n FROM giden WHERE kum = 'ana' GROUP BY durum").all(),

    // --- sınırlar ------------------------------------------------------------------------------
    /** Sayaç sınırın altındaysa artırır ve true döner; doluysa false (atomik). */
    hakDus(gun, anahtar, sinir) {
      return islem(() => {
        const n = db.prepare('SELECT sayi FROM sayac WHERE gun = ? AND anahtar = ?').get(gun, anahtar)?.sayi ?? 0;
        if (n >= sinir) return false;
        db.prepare('INSERT INTO sayac (gun, anahtar, sayi) VALUES (?, ?, 1) ON CONFLICT(gun, anahtar) DO UPDATE SET sayi = sayi + 1').run(gun, anahtar);
        return true;
      });
    },
    sayacTemizle: (sinirGun) => db.prepare('DELETE FROM sayac WHERE gun < ?').run(sinirGun),

    // --- kurum modu oturumları -----------------------------------------------------------------
    oturumEkle: (ozet, bitis, kisi = null) => db.prepare('INSERT INTO oturum (ozet, bitis, kisi) VALUES (?, ?, ?)').run(ozet, bitis, kisi),
    oturumGecerli: (ozet, zaman) => !!db.prepare('SELECT 1 FROM oturum WHERE ozet = ? AND bitis > ?').get(ozet, zaman),
    /** Geçerli oturum satırı ({ kisi }) ya da null. */
    oturumOku: (ozet, zaman) => db.prepare('SELECT kisi FROM oturum WHERE ozet = ? AND bitis > ?').get(ozet, zaman) ?? null,
    oturumlariKapat: (kisi) => db.prepare('DELETE FROM oturum WHERE kisi = ?').run(kisi),
    // --- kişiye özel PIN (özet: scrypt) ----------------------------------------------------------
    pinYaz: (kisi, tuz, ozet, zaman) => db.prepare('INSERT INTO kisi_pin (kisi, tuz, ozet, guncelleme) VALUES (?, ?, ?, ?) ON CONFLICT(kisi) DO UPDATE SET tuz = excluded.tuz, ozet = excluded.ozet, guncelleme = excluded.guncelleme').run(kisi, tuz, ozet, zaman),
    pinOku: (kisi) => db.prepare('SELECT tuz, ozet FROM kisi_pin WHERE kisi = ?').get(kisi) ?? null,
    pinliKisiler: () => db.prepare('SELECT kisi, guncelleme FROM kisi_pin ORDER BY kisi').all(),
    // --- işlem izi: kim kaydetti, kimin adına --------------------------------------------------
    izEkle: (zaman, kaydeden, adina, islem, hedef) => db.prepare('INSERT INTO iz (zaman, kaydeden, adina, islem, hedef) VALUES (?, ?, ?, ?, ?)').run(zaman, kaydeden, adina, islem, hedef),
    izListe: (sinir = 100) => db.prepare('SELECT zaman, kaydeden, adina, islem, hedef FROM iz ORDER BY id DESC LIMIT ?').all(sinir),
    oturumSil: (ozet) => db.prepare('DELETE FROM oturum WHERE ozet = ?').run(ozet),
    oturumTemizle: (zaman) => db.prepare('DELETE FROM oturum WHERE bitis <= ?').run(zaman),

    // --- meta ----------------------------------------------------------------------------------
    metaOku: (a) => db.prepare('SELECT deger FROM meta WHERE anahtar = ?').get(a)?.deger ?? null,
    metaYaz: (a, d) => db.prepare('INSERT INTO meta (anahtar, deger) VALUES (?, ?) ON CONFLICT(anahtar) DO UPDATE SET deger = excluded.deger').run(a, d),
    tuz() {
      const v = db.prepare("SELECT deger FROM meta WHERE anahtar = 'tuz'").get()?.deger;
      if (v) return v;
      const d = randomBytes(24).toString('base64url');
      db.prepare("INSERT INTO meta (anahtar, deger) VALUES ('tuz', ?)").run(d);
      return d;
    },
    close: () => db.close(),
  };
}
