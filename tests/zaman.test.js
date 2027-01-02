// Saat dilimi yardımcıları. Yük testi (Aralık 2026): her çağrıda yeni Intl.DateTimeFormat açılması yerel (ICU) bellek
// biriktiriyordu; sabit UTC+3 hesabına geçildi. Bu test hem sonucun Intl ile aynı olduğunu hem de sunucu ve çekirdek
// kodunda çağrı başına Intl nesnesi kurulmadığını denetler (modül düzeyinde bir kez kurmak serbest).
import { saatDilimiKur } from '../src/cekirdek/saat-dilimi.js';
import { araliktakiVardiyalar, vardiyaBasi, vardiyaBul, vardiyaSonu } from '../src/cekirdek/vardiya.js';
import { loadConfig } from '../server/config.js';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import * as zaman from '../src/cekirdek/zaman.js';

// Biçimleyiciler bir kez kurulur: döngüde her adımda kurulunca test ICU belleğinde 1-2 GB biriktiriyor, CI ve dar makinede öldürülüyordu (2 Ocak 2027)
const GUN = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' });
const SAAT = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Istanbul', hour: '2-digit', hourCycle: 'h23' });
const intlGun = (z) => GUN.format(new Date(z));
const intlSaat = (z) => Number(SAAT.format(new Date(z)));

test('istanbulGunu: Intl ile aynı (gün dönümü 20:59/21:00 UTC dahil)', () => {
  for (let t = Date.UTC(2020, 0, 1); t < Date.UTC(2031, 0, 1); t += 97 * 60e3 + 17e3) {
    assert.equal(zaman.istanbulGunu(t), intlGun(t), new Date(t).toISOString());
    if (zaman.istanbulSaati) assert.equal(zaman.istanbulSaati(t), intlSaat(t), new Date(t).toISOString());
  }
  assert.equal(zaman.istanbulGunu(Date.UTC(2026, 11, 2, 20, 59, 59)), '2026-12-02');
  assert.equal(zaman.istanbulGunu(Date.UTC(2026, 11, 2, 21, 0, 0)), '2026-12-03');
});

test('sunucu ve çekirdek kodunda çağrı başına Intl nesnesi kurulmaz', () => {
  const kok = new URL('..', import.meta.url).pathname;
  const bulunan = [];
  for (const dizin of ['server', 'src']) {
    const gez = (d) => {
      for (const g of readdirSync(d, { withFileTypes: true })) {
        const yol = join(d, g.name);
        if (g.isDirectory()) gez(yol);
        else if (g.name.endsWith('.js') && g.name !== 'saat-dilimi.js') { // o dosya biçimleyiciyi yalnız açılışta kurar (aşağıdaki dilim testi)
          readFileSync(yol, 'utf8').split('\n').forEach((satir, i) => {
            const girintili = /^\s+\S/.test(satir); // modül düzeyi (girintisiz) sabit serbest
            if (girintili && !/BICIM\.set/.test(satir) && /new Intl\.|\.toLocale(Date|Time)?String\(/.test(satir)) bulunan.push(`${yol.slice(kok.length)}:${i + 1}`);
            if (!girintili && /=>.*(new Intl\.|\.toLocale(Date|Time)?String\()/.test(satir)) bulunan.push(`${yol.slice(kok.length)}:${i + 1}`);
          });
        }
      }
    };
    gez(join(kok, dizin));
  }
  assert.deepEqual(bulunan, [], 'Intl biçimleyiciyi modül düzeyinde bir kez kurun');
});

test('kurumun saat dilimi: gün, vardiya ve yazılan saat o dilimdedir; yaz saatinde vardiya kaymaz (NABIZ_SAAT_DILIMI)', () => {
  assert.match(loadConfig({ NABIZ_SAAT_DILIMI: 'Londra' }).errors.join(), /NABIZ_SAAT_DILIMI tanınmadı: Londra/);
  try {
    assert.ok(saatDilimiKur('America/New_York'));
    const t = Date.parse('2027-01-01T04:30:00Z'); // New York 31 Aralık 23:30
    assert.equal(zaman.istanbulGunu(t), '2026-12-31');
    assert.equal(zaman.isoTr(t), '2026-12-31T23:30:00-05:00');
    assert.equal(zaman.isoTr(Date.parse('2027-07-01T12:00:00Z')), '2027-07-01T08:00:00-04:00');
    assert.equal(Date.parse(zaman.isoTr(t)), t);
    assert.deepEqual(vardiyaBul(t), { gun: '2026-12-31', no: 2 });
    assert.equal(zaman.anMs('2026-12-31', 24), zaman.anMs('2027-01-01'));
    assert.equal(zaman.anMs('2027-01-01', -1), Date.parse('2027-01-01T04:00:00Z'), '23:00 önceki günden');
    assert.ok(Number.isNaN(zaman.anMs('bozuk')));
    // 14 Mart 2027: saat 02:00'de ileri alınır, gece vardiyası (00-08) 7 saattir; 7 Kasım'da 9 saat
    const saat = (g, no) => (vardiyaSonu(g, no) - vardiyaBasi(g, no)) / 3600e3;
    assert.deepEqual([saat('2027-03-14', 3), saat('2027-03-14', 1), saat('2027-11-07', 3)], [7, 8, 9]);
    const l = araliktakiVardiyalar(zaman.anMs('2027-11-06'), zaman.anMs('2027-11-09'));
    assert.equal(l.length, 9);
    for (let i = 1; i < l.length; i++) assert.equal(l[i].bas, l[i - 1].bit, 'vardiyalar arasında boşluk ya da çakışma yok');
  } finally {
    saatDilimiKur('');
  }
  assert.equal(zaman.isoTr(Date.parse('2026-12-31T21:30:00Z')), '2027-01-01T00:30:00+03:00');
});
