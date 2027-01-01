// Açılış zinciri (1 Ocak 2027): sayfadaki <meta http-equiv="Content-Security-Policy"> Chrome'un önden tarayıcısını kapattığı için
// <head>'deki engelleyen betikler sırayla iniyordu (her biri bir gidiş-dönüş, yavaş 4G'de ~580 ms). Yerel Lighthouse (gerçek
// kısıtlama): TR LCP ~3,7 → ~2,3 sn, EN ~4,8 → ~2,6 sn. Ayrıntı: web/i18n-yukle.js başı ve docs/PROJE.md "Telefonda açılış".
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const kok = new URL('../web/', import.meta.url);
const oku = (ad) => readFileSync(new URL(ad, kok), 'utf8');
const html = oku('index.html');
const bas = html.slice(0, html.indexOf('</head>'));
const betikler = [...bas.matchAll(/<script\b([^>]*)>/g)].map((m) => m[1]);
const kaynak = (a) => /src="([^"]+)"/.exec(a)?.[1];

test('<head>de engelleyen tek betik i18n-yukle.js; ötekiler defer ve sırası korunur', () => {
  const engelleyen = betikler.filter((a) => !/\b(defer|async)\b/.test(a) && !/type="module"/.test(a));
  assert.deepEqual(engelleyen.map(kaynak), ['i18n-yukle.js'],
    'ilk boyamayı bekleten yeni betik eklenmiş: defer yap ya da i18n-yukle.js başındaki nedeni oku');
  const sira = betikler.map(kaynak);
  assert.equal(sira[0], 'i18n-yukle.js', 'katalog etiketi i18n.js ve app.js\'ten önce yazılmalı');
  assert.ok(sira.indexOf('i18n.js') < sira.indexOf('app.js'));
  for (const ad of ['ortak-arayuz.js', 'ortak-zaman.js', 'saat-dilimi.js']) assert.ok(sira.indexOf(ad) < sira.indexOf('app.js'), ad);
});

test('İngilizce katalog sayfada doğrudan istenmez; yükleyici onu defer ile yazar', () => {
  assert.doesNotMatch(html, /i18n-en\.js/);
  assert.match(oku('i18n-yukle.js'), /document\.write\('<script src="i18n-en\.js" defer>/);
});

test('Yükleyici sözlüğü index.html\'deki her hazır metni kapsar ve katalogla aynıdır', () => {
  const kat = {};
  vm.runInNewContext(oku('i18n-en.js'), { window: kat });
  const yukle = oku('i18n-yukle.js');
  const bas = yukle.indexOf('ACILIS_EN = ');
  assert.ok(bas > 0, 'i18n-yukle.js\'te ACILIS_EN sözlüğü yok');
  const sozluk = JSON.parse(yukle.slice(yukle.indexOf('{', bas), yukle.indexOf('};', bas) + 1));
  const coz = (s) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').trim();
  const metinler = new Set();
  for (const m of html.matchAll(/<(\w+)\b[^>]*\bdata-i18n\b(?!-)[^>]*>([^<]*)</g)) if (coz(m[2])) metinler.add(coz(m[2]));
  for (const m of html.matchAll(/<\w+\b([^>]*)\bdata-i18n-attr="([^"]+)"([^>]*)>/g)) {
    for (const ad of m[2].split(/\s+/)) {
      const v = new RegExp(`\\b${ad}="([^"]*)"`).exec(m[1] + m[3])?.[1];
      if (v) metinler.add(coz(v));
    }
  }
  assert.ok(metinler.size >= 8, `hazır metinler okunamadı (${metinler.size})`);
  for (const t of metinler) {
    assert.ok(Object.hasOwn(sozluk, t), `ACILIS_EN'de yok: ${t}`);
    assert.equal(sozluk[t], kat.I18N_EN[t], `ACILIS_EN katalogdan farklı: ${t}`);
  }
});
