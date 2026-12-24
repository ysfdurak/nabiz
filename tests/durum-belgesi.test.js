// DURUM.md eskimesin (Kalkan KAL-08, 24 Aralık 2026): sürüm 0.6.7 iken "sonraki adım: 0.3.0'ı yayına al" yazıyordu ve
// yayın "elle" görünüyordu; oysa birleşen değişikliği 21 Aralık 2026'dan beri sunucudaki güncelleyici kuruyor.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const oku = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const alan = (ad) => new RegExp(`^\\|\\s*\\*\\*${ad}\\*\\*\\s*\\|\\s*(.*?)\\s*\\|\\s*$`, 'm').exec(oku('DURUM.md'))?.[1] ?? '';
const sayi = (s) => s.split('.').reduce((t, x) => t * 1000 + Number(x), 0);

test('"Sonraki adım" geride kalmış bir sürümü göstermez', () => {
  const surum = JSON.parse(oku('package.json')).version;
  assert.ok(alan('Sonraki adım'), 'alan okunuyor');
  for (const [v] of alan('Sonraki adım').matchAll(/\b\d+\.\d+\.\d+\b/g)) assert.ok(sayi(v) > sayi(surum), `sonraki adımda ${v} yazıyor, depodaki sürüm ${surum}`);
});

test('"Yayın" kendiliğinden kurulumu anlatır, "elle docker compose" demez', () => {
  assert.match(alan('Yayın'), /ysf-guncelle/);
  assert.doesNotMatch(alan('Yayın'), /elle `docker compose/);
});
