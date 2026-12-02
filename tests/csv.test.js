// server/csv.js şablondan kopyadır (ysfdurak.com/sablonlar/kurum-paketi/node/csv.js); kopya bozulmasın diye kısa denetim.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { csv, hucre } from '../server/csv.js';

test('csv: BOM, noktalı virgül, CRLF, formül önleme', () => {
  assert.ok(csv(['A'], [['b']]).startsWith('﻿A\r\n'));
  assert.equal(hucre('=1+1'), "'=1+1");
  assert.equal(hucre('-5'), '-5');
  assert.equal(hucre(2.5), '2,5');
  assert.equal(hucre('a;b'), '"a;b"');
});
