// Sürüm geçişi ve yedek: canlıdaki sürümün (origin/main, 0.2.0) kendi koduyla ürettiği veritabanını (tests/veri/surum-0.2.0.db)
// bu sürüm açar; göçler uygulanır, hiçbir tablodan satır kaybolmaz. Aynı dosyayla yedek al → geri yükle de denenir.
// Yeni sürüm yayınlarken: önceki sürümün fikstürünü ekleyin (üretim adımı docs/KURULUM.md → "Sürüm yükseltme").
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { openStore } from '../server/store.js';
import { al, dogrula, geriYukle } from '../tools/yedek.mjs';

const FIKSTUR = new URL('./veri/surum-0.2.0.db', import.meta.url).pathname;

test('0.2.0 veritabanı bu sürümde açılır; veri kaybolmaz; yedek geri yüklenir', () => {
  const kok = mkdtempSync(join(tmpdir(), 'nabiz-gecis-'));
  const db = join(kok, 'nabiz.db');
  copyFileSync(FIKSTUR, db);
  const once = dogrula(db).tablolar;
  assert.ok(Object.values(once).reduce((a, b) => a + b, 0) > 100, 'fikstür dolu');
  openStore(db).close(); // yeni kod: şema ve göçler
  const sonra = dogrula(db);
  assert.equal(sonra.butunluk, 'ok');
  for (const [tablo, n] of Object.entries(once)) assert.equal(sonra.tablolar[tablo], n, `${tablo}: satır sayısı korunmalı`);
  const vt = new DatabaseSync(db, { readOnly: true });
  const sutunlar = (t) => vt.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);
  
  vt.close();

  const yedek = al(db, join(kok, 'yedek'));
  const yeni = new DatabaseSync(db);
  const ilk = Object.keys(sonra.tablolar).find((t) => sonra.tablolar[t] > 0);
  yeni.exec(`DELETE FROM "${ilk}"`); // yanlışlıkla silinen veri
  yeni.close();
  geriYukle(yedek, db);
  assert.deepEqual(dogrula(db).tablolar, sonra.tablolar, 'geri yükleme yedek anındaki veriyi getirir');
  openStore(db).close();
});
