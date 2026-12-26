// Kip açıkça yazılır (26 Aralık 2026). Eskiden MOD yoksa demo açılırdı: elle kurulumda unutulan ayar uygulamayı girişsiz
// açardı (aynı sınıf: hata defteri "Nabız kurum kiti kurumu demo kipinde açıyordu", 15 Aralık 2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../server/config.js';

const kok = new URL('..', import.meta.url);
const oku = (yol) => readFileSync(new URL(yol, kok), 'utf8');
const kipHatasi = (env) => loadConfig(env).errors.filter((e) => e.startsWith('MOD yazılmamış'));

test('kip yazılmadıysa ya da tanınmıyorsa ayar hatası; demo ve kurum hatasız', () => {
  for (const env of [{}, { MOD: '' }, { MOD: 'DEMO' }, { MOD: 'true' }, { MOD: 'kurumsal' }]) assert.equal(kipHatasi(env).length, 1, JSON.stringify(env));
  assert.match(kipHatasi({})[0], /npm run demo/, 'hata ne yazılacağını söyler');
  assert.deepEqual(loadConfig({ MOD: 'demo', APP_URL: 'http://127.0.0.1/' }).errors, []);
  assert.equal(kipHatasi({ MOD: 'kurum' }).length, 0);
});

test('sunucu kipsiz başlamaz: çıkış kodu 1, iletide MOD', () => {
  const env = { PATH: process.env.PATH, DATA_DIR: mkdtempSync(join(tmpdir(), 'kip-')), PORT: '8418', APP_URL: 'http://127.0.0.1:8418/' };
  const r = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], { cwd: kok, env, encoding: 'utf8', timeout: 20000 });
  assert.equal(r.status, 1, r.stderr || 'sunucu kipsiz açıldı');
  assert.match(r.stderr, /MOD yazılmamış/);
});

test('portföy sunucusu, demo komutu ve iş akışları kipi açıkça yazar', () => {
  assert.match(oku('deploy/docker-compose.ortak.yml'), /^\s+MOD: demo$/m, 'dağıtım dosyasında kip yok: güncelleme sonrası sunucu başlamaz');
  const p = JSON.parse(oku('package.json')).scripts;
  assert.match(p.demo, /server\/index\.js --demo$/); assert.match(p['start:dev'], /--demo$/);
  assert.match(oku('.env.example'), /^MOD=demo$/m);
  // Sunucuyu başlatan her komut (devam satırları birleştirilerek) kendi kipini yazar; Arıza Defteri de aynı kuralla SENTETIK ister.
  for (const f of readdirSync(new URL('.github/workflows/', kok)).filter((x) => x.endsWith('.yml'))) {
    const komutlar = oku(`.github/workflows/${f}`).replace(/\\\n\s*/g, ' ').split('\n');
    for (const k of komutlar) {
      if (/ariza-defteri && .*npm start/.test(k)) assert.match(k, /SENTETIK=true/, `${f}: Arıza Defteri kipsiz: ${k.trim().slice(0, 90)}`);
      else if (/(^|\s)npm start\b/.test(k) && !/^\s*#/.test(k)) assert.match(k, /\bMOD=(demo|kurum)\b/, `${f}: kipsiz başlatma: ${k.trim().slice(0, 90)}`);
    }
  }
});
