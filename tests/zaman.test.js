// Saat dilimi yardımcıları. Yük testi (Aralık 2026): her çağrıda yeni Intl.DateTimeFormat açılması yerel (ICU) bellek
// biriktiriyordu; sabit UTC+3 hesabına geçildi. Bu test hem sonucun Intl ile aynı olduğunu hem de sunucu ve çekirdek
// kodunda çağrı başına Intl nesnesi kurulmadığını denetler (modül düzeyinde bir kez kurmak serbest).
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import * as zaman from '../src/cekirdek/zaman.js';

const intlGun = (z) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(new Date(z));
const intlSaat = (z) => Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Istanbul', hour: '2-digit', hourCycle: 'h23' }).format(new Date(z)));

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
        else if (g.name.endsWith('.js')) {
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
