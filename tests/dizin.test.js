// Kurum alanı aylar boyunca büyür: tarih aralıklı sorgular tabloyu baştan sona taramasın (yük testi, Aralık 2026).
// 1 yıllık veriyle (44 bin kontrol) ekipman listesi sorgusu dizinsiz 10 ms ve büyüyerek, dizinle 0,7 ms.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore } from '../server/store.js';

const dosya = join(mkdtempSync(join(tmpdir(), 'nabiz-dizin-')), 'n.db');
openStore(dosya);
const db = new DatabaseSync(dosya);
const plan = (sql) => db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all('ana', 0).map((r) => r.detail).join(' | ');

for (const [ad, sql, dizin] of [
  ['vardiya kontrolleri (ekipman listesi)', 'SELECT id FROM kontrol WHERE kum = ? AND baslangic >= ? ORDER BY baslangic DESC', 'kontrol_zaman'],
  ['ekipman kartı kontrolleri', "SELECT id FROM kontrol WHERE kum = ? AND baslangic >= ? AND ekipman = 'FL-01' ORDER BY baslangic DESC", 'kontrol_ekipman_zaman'],
  ['dönem etiketleri (özet)', 'SELECT id FROM etiket WHERE kum = ? AND olusturma >= ? ORDER BY olusturma DESC', 'etiket_zaman'],
]) {
  test(`${ad} dizin kullanır`, () => {
    const p = plan(sql);
    assert.match(p, new RegExp(dizin), p);
    assert.doesNotMatch(p, /SCAN (kontrol|etiket)\b(?! USING)/, `tablo taranmamalı: ${p}`);
  });
}
