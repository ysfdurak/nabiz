// Mühendislik yöneticisinin sabah özeti: geciken etiketler, sorumlusu olmayan kırmızılar, işin kimde biriktiği. Saf fonksiyon:
// sunucu her sabah bunu bildirim olarak gönderir, Özet ekranı aynı metni önizleme olarak gösterir.
//
// Neden yalnız bunlar? Mühendislik yöneticisinin sabah ilk sorusu "bugün kimi aramam gerek?". Açık etiketlerin hepsi değil,
// yalnız müdahale isteyenler: hedefi geçmiş olanlar ve sahibi olmayan kırmızılar. Telefonda bir bakışta okunsun diye
// en çok 5 satır etiket, 3 satır kişi.

import '../../server/i18n.js';
const GUN_EN = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const gunAy = (g) => (globalThis.I18N_DIL?.() === 'en' ? GUN_EN.format(new Date(`${g.slice(0, 10)}T12:00:00Z`)) : `${g.slice(8, 10)}.${g.slice(5, 7)}`);

/** Uzun açıklama kelime sınırında kesilir ve kesildiği belli olur. */
export const kisalt = (t, n = 60) => (t.length <= n ? t : `${t.slice(0, n).replace(/\s+\S*$/, '')}…`);

/**
 * @param {{ gecikenler: object[], sorumsuzKirmizilar: object[], sorumluYuku: {ad: string, acik: number, geciken: number}[] }} v
 * @param {{ bugun: string, uygulamaUrl?: string }} o
 * @returns {{ gonderilecek: boolean, baslik: string, metin: string, oncelik: 'high'|'default', baglanti: string|null }}
 */
export function sabahOzeti({ gecikenler, sorumsuzKirmizilar, sorumluYuku, gecikenBakimlar = [] }, { bugun, uygulamaUrl = null }) {
  const n = gecikenler.length;
  const s = sorumsuzKirmizilar.length;
  const baglanti = uygulamaUrl ? `${uygulamaUrl.replace(/\/$/, '')}/#/etiketler?durum=acik&ek=geciken` : null;
  const b = gecikenBakimlar.length;
  if (!n && !s && !b) {
    return { gonderilecek: false, baslik: __('{0} sabah özeti', [gunAy(bugun)]), metin: __('Geciken etiket ve sorumlusuz kırmızı yok.'), oncelik: 'default', baglanti };
  }
  const satirlar = [];
  if (n) {
    satirlar.push(__('{0} geciken etiket:', [n]));
    // En çok geciken üstte: hedefi en eski olan
    for (const e of [...gecikenler].sort((a, b) => a.hedef.localeCompare(b.hedef)).slice(0, 5)) {
      satirlar.push(__('• {0} {1} · {2} · {3} gün', [e.ekipman, kisalt(e.aciklama), e.sorumluAd ?? __('sorumlu yok'), e.gecikmeGun]));
    }
    if (n > 5) satirlar.push(__('• … ve {0} etiket daha', [n - 5]));
  }
  if (s) {
    if (satirlar.length) satirlar.push('');
    satirlar.push(__('{0} kırmızı etiketin sorumlusu yok: {1}{2}', [s, sorumsuzKirmizilar.slice(0, 5).map((e) => e.ekipman).join(', '), s > 5 ? ' …' : '']));
  }
  if (b) {
    if (satirlar.length) satirlar.push('');
    satirlar.push(__('{0} planlı bakım gecikti: {1}{2}', [b, gecikenBakimlar.slice(0, 5).map((x) => __('{0} ({1} gün)', [x.kod, x.gecikmeGun])).join(', '), b > 5 ? ' …' : '']));
  }
  const yuk = sorumluYuku.filter((x) => x.geciken).slice(0, 3);
  if (yuk.length) {
    satirlar.push('');
    satirlar.push(__('Gecikme kimde: {0}', [yuk.map((x) => `${x.ad} (${x.geciken})`).join(', ')]));
  }
  // Ekipmanı duran ve gecikmiş bir etiket varsa acil
  const acil = gecikenler.some((e) => e.durus);
  const baslik = __('{0} sabah özeti: {1}', [gunAy(bugun), [n ? __('{0} geciken etiket', [n]) : '', b ? __('{0} geciken bakım', [b]) : '', !n && !b && s ? __('{0} sorumlusuz kırmızı', [s]) : ''].filter(Boolean).join(', ')]);
  return { gonderilecek: true, baslik, metin: satirlar.join('\n'), oncelik: acil ? 'high' : 'default', baglanti };
}
