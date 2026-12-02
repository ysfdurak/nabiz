// SQLite yedeği: al, doğrula, geri yükle. Kaynak: ysfdurak.com/sablonlar/kurum-paketi/node/yedek.mjs (sürüm 1).
// Bağımlılık yok (node:sqlite). Konteynerde: docker compose exec <servis> node tools/yedek.mjs al /data/yedek
//
//   node tools/yedek.mjs al [hedef-klasör]       → <ad>-yedek-YYYYMMDD-HHMM.db; uygulama ÇALIŞIRKEN alınabilir
//   node tools/yedek.mjs dogrula <dosya>          → bütünlük denetimi ve tablo başına satır sayısı
//   node tools/yedek.mjs geri-yukle <dosya>       → UYGULAMA DURMUŞKEN; mevcut veri önce <db>.eski-<zaman> olarak saklanır
// Veritabanı yolu: YEDEK_DB ortam değişkeni, yoksa VARSAYILAN_DB. Saklama: YEDEK_SAKLA (varsayılan 14) en yeni yedek kalır.
//
// Neden VACUUM INTO? WAL kipindeki çalışan bir veritabanının dosyasını kopyalamak yarım işlem yakalayabilir; VACUUM INTO
// tek bir okuma işlemi içinde tutarlı, sıkıştırılmış bir kopya yazar. Geri yüklemede -wal ve -shm dosyaları da kaldırılır,
// yoksa SQLite eski günlüğü yeni dosyaya uygulamaya kalkar.
import { DatabaseSync } from 'node:sqlite';
import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const VARSAYILAN_DB = join(process.env.DATA_DIR || '/data', 'nabiz.db');

const damga = (an = new Date()) => an.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 13);

/** Yedek alır; yolunu döner. */
export function al(db, hedefKlasor, { sakla = 14 } = {}) {
  if (!existsSync(db)) throw new Error(`Veritabanı bulunamadı: ${db}`);
  mkdirSync(hedefKlasor, { recursive: true });
  const ad = basename(db).replace(/\.db$/, '');
  const hedef = resolve(hedefKlasor, `${ad}-yedek-${damga()}.db`);
  if (existsSync(hedef)) rmSync(hedef);
  const kaynak = new DatabaseSync(db, { readOnly: true });
  try { kaynak.exec(`VACUUM INTO '${hedef.replaceAll("'", "''")}'`); } finally { kaynak.close(); }
  const d = dogrula(hedef);
  if (d.butunluk !== 'ok') throw new Error(`Yedek bozuk çıktı (${d.butunluk}); silinmedi: ${hedef}`);
  // Eski yedekleri temizle (yalnız bu adla başlayanlar)
  const eskiler = readdirSync(hedefKlasor).filter((f) => f.startsWith(`${ad}-yedek-`) && f.endsWith('.db')).sort().reverse().slice(sakla);
  for (const f of eskiler) rmSync(join(hedefKlasor, f));
  return hedef;
}

/** Bütünlük ve tablo başına satır sayısı. */
export function dogrula(dosya) {
  const db = new DatabaseSync(dosya, { readOnly: true });
  try {
    const butunluk = db.prepare('PRAGMA integrity_check').get().integrity_check;
    const tablolar = Object.fromEntries(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all()
      .map(({ name }) => [name, db.prepare(`SELECT count(*) n FROM "${name.replaceAll('"', '""')}"`).get().n]));
    return { dosya, bayt: statSync(dosya).size, butunluk, tablolar };
  } finally { db.close(); }
}

/** Yedeği geri yükler. Uygulama durmuş olmalı. Önceki veritabanı yolunu (ya da null) döner. */
export function geriYukle(yedek, db) {
  const d = dogrula(yedek);
  if (d.butunluk !== 'ok') throw new Error(`Yedek bozuk (${d.butunluk}); geri yüklenmedi.`);
  let onceki = null;
  if (existsSync(db)) {
    onceki = `${db}.eski-${damga()}`;
    renameSync(db, onceki);
  }
  for (const ek of ['-wal', '-shm']) rmSync(db + ek, { force: true });
  copyFileSync(yedek, db);
  return onceki;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [komut, arg] = process.argv.slice(2);
  const db = process.env.YEDEK_DB || VARSAYILAN_DB;
  try {
    if (komut === 'al') console.log(`Yedek alındı: ${al(db, arg || join(resolve(db, '..'), 'yedek'), { sakla: Number(process.env.YEDEK_SAKLA) || 14 })}`);
    else if (komut === 'dogrula' && arg) console.log(JSON.stringify(dogrula(arg), null, 2));
    else if (komut === 'geri-yukle' && arg) {
      const onceki = geriYukle(arg, db);
      console.log(`Geri yüklendi: ${db}${onceki ? ` (önceki veri: ${onceki})` : ''}. Uygulamayı başlatın.`);
    } else {
      console.error('Kullanım: node tools/yedek.mjs al [klasör] | dogrula <dosya> | geri-yukle <dosya>   (YEDEK_DB=<veritabanı yolu>)');
      process.exitCode = 2;
    }
  } catch (e) { console.error(`Hata: ${e.message}`); process.exitCode = 1; }
}
