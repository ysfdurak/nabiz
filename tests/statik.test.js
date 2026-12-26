// EM-GZIP türdeşi (24 Aralık 2026): betik ve stil dosyaları düz gidiyordu; kurumun ters vekilinde sıkıştırma kapalıysa
// telefonda ilk açılış saniyelerce uzuyordu. fetch gövdeyi kendiliğinden açar; başlık ve boy node:http ile okunur.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { createApp } from '../server/app.js';
import { loadConfig } from '../server/config.js';
import { openStore } from '../server/store.js';

const iste = (port, path, headers = {}, method = 'GET') => new Promise((coz, hata) => {
  request({ port, host: '127.0.0.1', path, method, headers }, (r) => {
    const p = [];
    r.on('data', (d) => p.push(d)).on('end', () => coz({ durum: r.statusCode, b: r.headers, govde: Buffer.concat(p) }));
  }).on('error', hata).end();
});

test('Arayüz dosyaları sıkıştırılmış gider, değişmediyse yeniden inmez; API yanıtı sıkıştırılmaz', async (t) => {
  const config = loadConfig({ MOD: 'demo', DATA_DIR: mkdtempSync(join(tmpdir(), 'statik-')), APP_URL: 'http://127.0.0.1/' });
  assert.deepEqual(config.errors, []);
  const app = createApp({ config, store: openStore(config.dbFile) });
  const srv = createServer(app.handle);
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  t.after(() => { srv.close(); app.kapat?.(); });
  const { port } = srv.address();
  const TUM = { 'accept-encoding': 'gzip, deflate, br' };

  for (const yol of ['/', '/app.js', '/style.css']) {
    const duz = await iste(port, yol);
    assert.equal(duz.durum, 200, yol);
    assert.equal(duz.b['content-encoding'], undefined, `${yol}: istemeyene düz gider`);
    assert.equal(duz.b.vary, 'Accept-Encoding', `${yol}: ara önbellek sıkıştırılmışı istemeyene vermesin`);
    const gz = await iste(port, yol, { 'accept-encoding': 'gzip' });
    assert.equal(gz.b['content-encoding'], 'gzip', yol);
    assert.deepEqual(gunzipSync(gz.govde), duz.govde);
    const br = await iste(port, yol, TUM);
    assert.equal(br.b['content-encoding'], 'br', yol);
    assert.deepEqual(brotliDecompressSync(br.govde), duz.govde);
    assert.equal(Number(br.b['content-length']), br.govde.length);
    assert.equal(br.b['content-type'], duz.b['content-type']);
    if (yol === '/app.js') assert.ok(br.govde.length < duz.govde.length * 0.45, `${br.govde.length} / ${duz.govde.length}`);

    const ayni = await iste(port, yol, { ...TUM, 'if-none-match': br.b.etag });
    assert.deepEqual([ayni.durum, ayni.govde.length], [304, 0], `${yol}: değişmeyen dosya yeniden inmez`);
    assert.equal(ayni.b.vary, 'Accept-Encoding');
    assert.equal(ayni.b['cache-control'], br.b['cache-control']);
    assert.equal((await iste(port, yol, { ...TUM, 'if-none-match': 'W/"eski"' })).durum, 200);
    const bas = await iste(port, yol, TUM, 'HEAD');
    assert.deepEqual([bas.govde.length, bas.b['content-length'], bas.b.etag], [0, br.b['content-length'], br.b.etag]);
  }
  assert.equal((await iste(port, '/app.js', { 'accept-encoding': 'gzip;q=0, br;q=0' })).b['content-encoding'], undefined);

  const api = await iste(port, '/v1/ana-veriler', TUM);
  assert.match(String(api.b['content-type']), /json/);
  assert.equal(api.b['content-encoding'], undefined, 'API yanıtı sıkıştırılmaz (BREACH)');
  assert.equal(api.b.etag, undefined);
});
