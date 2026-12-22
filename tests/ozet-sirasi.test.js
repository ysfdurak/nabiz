import test from 'node:test';
import assert from 'node:assert/strict';
import { OZET_ESZAMANLI, ozetSirasi } from '../server/app.js';

// Vardiya başı girişler: aynı anda en çok OZET_ESZAMANLI özet; fazlası sırasını bekler, hiçbiri kaybolmaz, hata yayılır.
test('şifre özeti eşzamanlılığı sınırlı, sıra boşalır', async () => {
  let etkin = 0, enCok = 0;
  const is = i => ozetSirasi(async () => {
    etkin++; enCok = Math.max(enCok, etkin);
    await new Promise(r => setTimeout(r, 5));
    etkin--;
    if (i === 7) throw new Error('bozuk');
    return i;
  });
  const sonuc = await Promise.allSettled(Array.from({ length: 30 }, (_, i) => is(i)));
  assert.ok(enCok >= 1 && enCok <= OZET_ESZAMANLI, `en çok ${enCok}, sınır ${OZET_ESZAMANLI}`);
  assert.ok(OZET_ESZAMANLI >= 1 && OZET_ESZAMANLI <= 4);
  assert.equal(sonuc.filter(s => s.status === 'fulfilled').length, 29);
  assert.equal(sonuc[7].status, 'rejected');
  assert.equal(await is(100), 100, 'hata sonrası sıra çalışmaya devam eder');
});
