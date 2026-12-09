// Otonom bakım kontrol listeleri (TPM 1. adım: operatör kendi ekipmanının temel durumunu her vardiya başında kontrol eder).
// Bir liste 1-2 dakikada bitmeli: az madde, her madde gözle ya da tek hareketle kontrol edilebilir.
// Sorunlu madde etiket açmaya yönlendirir: önerilen renk ve Arıza Defteri'ndeki ilgili arıza türü buradan gelir.
//   renk: 'beyaz' → operatör kendisi giderebilir (temizlik, sıkma, ayar) · 'kirmizi' → bakım ekibi gerekir
//   emniyet: true → can güvenliği maddesi (fren, çatal, acil stop, bariyer). Sorun varsa ekipman kullanılmaz
//   (kilitlenir), etiket kırmızı ve hedef aynı gün: 3 gün beklemek sahada kabul edilmez.

import '../../server/i18n.js';
export const KONTROL_LISTELERI = {
  forklift: [
    { kod: 'aku', metin: __n('Akü soketi, kablosu ve pabuçları sağlam (ezik, ısınma izi yok)'), renk: 'kirmizi', tur: 'FL-AKU' },
    { kod: 'hidrolik', metin: __n('Zeminde ve silindirlerde yağ izi yok'), renk: 'kirmizi', tur: 'FL-HID' },
    { kod: 'lastik', metin: __n('Lastiklerde kesik, parça kopması yok'), renk: 'kirmizi', tur: 'FL-LAS' },
    { kod: 'fren', metin: __n('Fren ve park freni tutuyor'), renk: 'kirmizi', tur: 'FL-FRN', emniyet: true },
    { kod: 'ikaz', metin: __n('Korna, far ve ikaz ışığı çalışıyor; ekranda hata kodu yok'), renk: 'beyaz', tur: 'FL-SNS' },
    { kod: 'catal', metin: __n('Çatallarda çatlak, eğilme yok; zincir gergin'), renk: 'kirmizi', tur: 'FL-CAT', emniyet: true },
  ],
  reach_truck: [
    { kod: 'aku', metin: __n('Akü soketi, kablosu ve pabuçları sağlam (ezik, ısınma izi yok)'), renk: 'kirmizi', tur: 'RT-AKU' },
    { kod: 'hidrolik', metin: __n('Zeminde ve direkte yağ izi yok, kaldırma sesi normal'), renk: 'kirmizi', tur: 'RT-HID' },
    { kod: 'direk', metin: __n('Direk zinciri gergin, makaralarda takılma yok'), renk: 'kirmizi', tur: 'RT-MAS' },
    { kod: 'sensor', metin: __n('Yükseklik göstergesi doğru, sensör camı temiz'), renk: 'beyaz', tur: 'RT-SNS' },
    { kod: 'fren', metin: __n('Fren tutuyor, korna ve ikaz ışığı çalışıyor'), renk: 'kirmizi', tur: 'RT-AYR', emniyet: true },
  ],
  konveyor: [
    { kod: 'bant', metin: __n('Bant ortada, kayma ve yırtık yok'), renk: 'beyaz', tur: 'KV-BNT' },
    { kod: 'fotosel', metin: __n('Fotoseller temiz ve hizalı'), renk: 'beyaz', tur: 'KV-FTS' },
    { kod: 'acil', metin: __n('Acil stop butonları çalışıyor (birini dene)'), renk: 'kirmizi', tur: 'KV-MTR', emniyet: true },
    { kod: 'ses', metin: __n('Motor ve makaralarda anormal ses, titreşim yok'), renk: 'kirmizi', tur: 'KV-MTR' },
    { kod: 'temiz', metin: __n('Hat üzerinde yabancı cisim, ezik koli yok'), renk: 'beyaz', tur: 'KV-SIK' },
  ],
  sorter: [
    { kod: 'okuyucu', metin: __n('Barkod okuyucu camı temiz, test barkodu okunuyor'), renk: 'beyaz', tur: 'SR-OKU' },
    { kod: 'klape', metin: __n('Klape ve tray\'lerde sıkışma, kırık yok'), renk: 'kirmizi', tur: 'SR-TRY' },
    { kod: 'acil', metin: __n('Acil stop butonları çalışıyor'), renk: 'kirmizi', tur: 'SR-PLC', emniyet: true },
    { kod: 'acilis', metin: __n('Açılış testi hatasız bitti'), renk: 'kirmizi', tur: 'SR-ACL' },
    { kod: 'oluk', metin: __n('Oluk sensörleri temiz, oluklarda koli kalmamış'), renk: 'beyaz', tur: 'SR-SIK' },
  ],
  strec: [
    { kod: 'film', metin: __n('Film rulosu vardiyaya yetecek, doğru takılı'), renk: 'beyaz', tur: 'ST-FLM' },
    { kod: 'gerdirme', metin: __n('Ön gerdirme makaraları temiz'), renk: 'beyaz', tur: 'ST-AYR' },
    { kod: 'tabla', metin: __n('Döner tablada anormal ses yok'), renk: 'kirmizi', tur: 'ST-MTR' },
    { kod: 'bariyer', metin: __n('Güvenlik bariyeri ve fotosel makineyi durduruyor'), renk: 'kirmizi', tur: 'ST-MTR', emniyet: true },
  ],
};

export const listeBul = (tip) => KONTROL_LISTELERI[tip] || [];
