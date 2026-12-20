// Gece yük testinin kurum tohumu ve senaryosu bu deponun verisine bağlı (20 Aralık 2026).
// Olay: #65 şef rolünü teknik bakıma taşıdı; ysfdurak.com'daki tohum komutu hâlâ eski vardiya amiri K-AKOC'u
// istiyordu, nabiz-kurum gece testi iki kipte de "Kişi tanınmıyor" diye düştü. Nabız'ın testleri bunu göremiyordu.
// Bu test tohumu ve senaryonun seçtiği kişileri her PR'da gerçek veriye karşı dener.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { openStore } from '../server/store.js';
import { tohumla, TOHUM_ROLU } from '../tools/yuk-kurum-tohum.mjs';
import ana from '../veri/ana-veriler.json' with { type: 'json' };

const KOK = fileURLToPath(new URL('..', import.meta.url));

test('yük testi tohumu şef rolündeki her kişiye PIN tanımlar', () => {
  const store = openStore(join(mkdtempSync(join(tmpdir(), 'nabiz-tohum-')), 'n.db'));
  const kodlar = tohumla(store, ana.kisiler, '482913', Date.parse('2026-12-20T06:00:00Z'));
  assert.ok(kodlar.length >= 1, `"${TOHUM_ROLU}" rolünde kişi olmalı`);
  const pinli = store.pinliKisiler().map((k) => k.kisi ?? k.kod ?? k);
  for (const kod of kodlar) assert.ok(JSON.stringify(pinli).includes(kod), `${kod} için PIN yazılmadı`);
  store.close();
});

test('şef yoksa tohum açık hatayla durur (sessizce geçmez)', () => {
  const store = openStore(join(mkdtempSync(join(tmpdir(), 'nabiz-tohum-')), 'n.db'));
  assert.throws(() => tohumla(store, ana.kisiler.filter((k) => k.rol !== TOHUM_ROLU), '482913'), /rolünde kişi yok/);
  store.close();
});

test('tohum betiği kap içindeki gibi komut satırından çalışır', () => {
  const cikti = execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', 'tools/yuk-kurum-tohum.mjs'], {
    cwd: KOK, encoding: 'utf8',
    env: { ...process.env, DATA_DIR: mkdtempSync(join(tmpdir(), 'nabiz-tohum-')), YUK_SEF_PIN: '482913', MOD: 'kurum', GIRIS: 'site', SITE_SIFRESI: 'yuk-testi-sifresi-12' },
  });
  assert.match(cikti, /PIN tanımlandı/);
});

test('yük senaryosunun seçtiği kişiler veride o rolde var', () => {
  const senaryo = readFileSync(join(KOK, 'tests/yuk/senaryo.py'), 'utf8');
  const kisi = senaryo.match(/^KISI = (\{.*\})$/m);
  assert.ok(kisi, 'senaryo.py içinde KISI sözlüğü bulunamadı');
  const secim = JSON.parse(kisi[1]);
  for (const [rol, adlar] of Object.entries(secim)) {
    for (const ad of adlar) {
      const k = ana.kisiler.find((x) => x.ad === ad);
      assert.ok(k, `senaryo "${ad}" kişisini seçiyor ama veride yok`);
      assert.equal(k.rol, rol, `senaryo "${ad}" kişisini ${rol} sanıyor, veride ${k.rol}`);
    }
  }
});

test('tohum betiği kabın imajına giriyor (Dockerfile)', () => {
  const dockerfile = readFileSync(join(KOK, 'Dockerfile'), 'utf8');
  assert.match(dockerfile, /^COPY tools\/yuk-kurum-tohum\.mjs /m, 'Dockerfile tools/yuk-kurum-tohum.mjs dosyasını kopyalamıyor; gece testi kabın içinde bulamaz');
});
