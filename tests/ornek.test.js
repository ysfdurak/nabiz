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
