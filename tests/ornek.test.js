// Vitrin örneği: her gün en az bir geciken açık etiket olmalı (Geciken süzgeci ve duman testi boş kalmasın).
// 14 Aralık 2026'da rastgele kapanışlar o gün hiç geciken bırakmadı; tarayıcı duman testi main'de de düştü.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { kok } from '../server/config.js';
import { openStore } from '../server/store.js';
import { anaVeriKaynagi } from '../server/ana-veri.js';
import { arizaDefteriIstemcisi } from '../server/entegrasyon.js';
import { ornekGecmis } from '../src/cekirdek/ornek.js';
import { geciktiMi } from '../src/cekirdek/kurallar.js';
import { anMs, gunEkle, istanbulGunu } from '../src/cekirdek/zaman.js';

test('vitrin: 90 gün boyunca her gün en az bir geciken açık kırmızı etiket var; sorumlusu Murat Kaya', () => {
  const store = openStore(join(mkdtempSync(join(tmpdir(), 'nabiz-ornek-')), 'n.db'));
  const ana = anaVeriKaynagi({ store, ariza: arizaDefteriIstemcisi({}), kok }).al();
  const bos = [];
  for (let i = 0; i < 90; i++) {
    const gun = gunEkle('2026-12-01', i);
    const { etiketler } = ornekGecmis(ana, anMs(gun, 10, 30));
    const geciken = etiketler.filter((e) => geciktiMi(e, istanbulGunu(anMs(gun, 10, 30))));
    if (!geciken.length) bos.push(gun);
  }
  assert.deepEqual(bos, [], 'geciken etiketi olmayan günler');
});

test('vitrin: aynı gün iki kez üretilen örnek aynı (tohum tarihtir)', () => {
  const store = openStore(join(mkdtempSync(join(tmpdir(), 'nabiz-ornek-')), 'n.db'));
  const ana = anaVeriKaynagi({ store, ariza: arizaDefteriIstemcisi({}), kok }).al();
  const a = ornekGecmis(ana, anMs('2026-12-14', 10, 30)), b = ornekGecmis(ana, anMs('2026-12-14', 10, 30));
  assert.deepEqual(a, b);
});

// 19 Aralık 2026 (CI, 05:35 UTC = 08:35 TR): örnek veride Ali Yılmaz'ın KV-02 kontrolü 08:35–08:37 "bitmiş" yazılıydı;
// duman testinde aynı kişinin RT-03 kontrolü "aynı anda iki kontrol" diye 409 aldı. Saat dakikalarla taranır.
test('vitrin: şu an süren kontrol ve gelecekte açılan etiket örnek veride yok (her dakika, iki gün)', () => {
  const store = openStore(join(mkdtempSync(join(tmpdir(), 'nabiz-ornek-')), 'n.db'));
  const ana = anaVeriKaynagi({ store, ariza: arizaDefteriIstemcisi({}), kok }).al();
  const bozuk = [];
  for (const gun of ['2026-12-19', '2026-12-20']) {
    for (let dk = 0; dk < 24 * 60; dk += 1) {
      const an = anMs(gun, 0) + dk * 60_000;
      const { kontroller, etiketler } = ornekGecmis(ana, an, 1);
      for (const k of kontroller) if (k.bitis > an) bozuk.push(`${gun} ${dk}: kontrol ${k.ekipman} biter ${new Date(k.bitis).toISOString()}`);
      for (const e of etiketler) if (e.olusturma > an) bozuk.push(`${gun} ${dk}: etiket ${e.ekipman} ${new Date(e.olusturma).toISOString()}`);
    }
  }
  assert.deepEqual(bozuk.slice(0, 5), []);
});
