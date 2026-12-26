# Nabız

Depo ekipmanı için **TPM (Toplam Verimli Bakım)** uygulaması. Telefonla kullanılır. Operatör ekipmanın üzerindeki QR kodu okutur ve vardiya başı otonom bakım kontrolünü 1-2 dakikada yapar. Gördüğü sorunu etiketler:

- **Beyaz etiket:** Sorunu operatör kendisi giderir (temizlik, sıkma, akü değişimi) ve etiketi kendisi kapatır.
- **Kırmızı etiket:** Bakım ekibi gerekir. Etiket bakım ekibinin listesine düşer; mühendislik yöneticisi ya da teknisyen bir sorumlu atar. "Ekipman çalışamıyor" işaretliyse [Arıza Defteri](https://github.com/ysfdurak/ariza-defteri)'ne arıza olarak da düşer. Teknisyen etiketi kapatınca arıza kaydı da kapanır.

Her etiketin bir **sorumlusu** ve **hedef tarihi** vardır. Tarih verilmezse kurala göre konur: duran ekipman 1 gün, kırmızı 3 gün, beyaz 7 gün. Hedefi geçen açık etiket "gecikti" olur ve Özet'te görünür.

Ticari olmayan bir portföy projesidir. Arayüz Türkçedir. Demo veri sentetiktir: kurgusal Yıldız Ev & Yaşam deposu.

| Ekipman | Kontrol | Etiket | Kayıp ve OEE | Bakım | A3 |
|---|---|---|---|---|---|
| ![Ekipman](docs/ekranlar/ekipman.png) | ![Kontrol](docs/ekranlar/kontrol.png) | ![Etiket](docs/ekranlar/etiket.png) | ![Kayıp](docs/ekranlar/kayip.png) | ![Bakım](docs/ekranlar/analiz.png) | ![A3](docs/ekranlar/a3.png) |

## Ne yapar

- **QR → ekipman kartı.** Her ekipmanın QR kodu (`#/e/RT-03`) yazdırılabilir sayfada hazır durur. Telefon kamerası yeterlidir, uygulama içinde tarayıcı gerekmez.
- **Kontrol listesi:** Tipine göre 4-6 madde, her biri "tamam" ya da "sorun var". Sorunlu madde etiket açmaya götürür; rengi ve arıza türü önerilir.
- **Fotoğraf:** Telefonda 1280 piksele küçültülür ve JPEG'e çevrilir. Sunucu yalnız JPEG kabul eder, en çok 1,5 MB, başlık baytlarını da denetler.
- **Takip:** Geciken etiketler, "bana atanan" listesi, sorumlu başına açık iş. Mühendislik yöneticisine her sabah telefon bildirimi (ntfy): geciken etiketler ve sorumlusuz kırmızılar; sorun yoksa gelmez. İş takibi için ayrı bir sisteme kayıt taşınmaz; arızanın tek kaynağı Arıza Defteri'dir.
- **Kuruma hazır (0.3.0):** Etiketleri ve OEE'yi Excel'e aktarma, etiket açılınca kurumun sistemine web kancası, yedek aracı. 500 kullanıcılık yük testiyle ölçüldü; bulunan bellek birikmesi düzeltildi (docs/SUNUCU_KURULUMU.md → Kuruma hazır paket).
- **Bağlantısız kontrol ve etiket:** Raf arasında bağlantı koparsa vardiya kontrolü ve etiket telefonda saklanır, bağlantı gelince bir kez gönderilir; saati telefondaki andır (etiketin fotoğrafı saklanmaz).
- **Emniyet sorunu kaybolmaz:** Kontrolde emniyet maddesine "Sorun var" denip etiket açılmazsa ekipman listede, kartta ve Özet'te "Duruyor" kalır; operatörün sonraki kontrolü bunu silmez.
- **Ertelenen hedef görünür:** Hedef tarihi değişince ilk hedef, kaç kez ve kimin ertelediği etikette kalır; Özet ertelenenleri ayrıca listeler.
- **Gönderim kuyruğu:** Arıza Defteri o an cevap vermezse gönderim kaybolmaz. 1, 5, 15 ve 60 dakika arayla yeniden denenir. Durumu etiket sayfasında görünür.
- **Özet:** Kontrol uyumu (bugün, 7 gün, 30 gün), eksik kontroller, açık ve geciken etiketler, sorumlu başına iş (kişi bazlı bölümler yalnız mühendislik yöneticisine), ortalama kapanma süresi ve en sık sorunlu maddeler.
- **Demo:** Her ziyaretçi kendi deneme alanında çalışır. Alan örnek 7 günlük geçmişle açılır ve 72 saat sonra silinir. Gönderimler gerçek sisteme gitmez, "gidecek içerik" olarak gösterilir.
- **Duruş kaydı (V2):** Arıza dışındaki kayıplar da (ayar, küçük duruş, hız, kalite) telefondan girilir ve Arıza Defteri'ne gider.
- **Kayıp ve OEE (V2):** Depo, tip, ekipman ve gün bazında OEE (kullanılabilirlik × performans × kalite), kayıp şelalesi, 6 büyük kayıp, Pareto.
- **Bakım (V3):** Planlı bakım takvimi ve sayaç (bakımdan beri çalışma saati); takvime göre geciken, 3 gün içinde gelen ve analizin önerdiği aralığı aşan ekipmanlar. Geciken bakım ekipman listesinde, ekipman kartında ve mühendislik yöneticisinin sabah özetinde görünür. [Nabız Analiz](https://github.com/ysfdurak/nabiz-analiz) (Python) her arıza türünün aşınma, rastgele ya da erken dönem davranışını, tip başına önerilen bakım aralığını ve takvim-sayaç karşılaştırmasını verir.
- **Otonom bakımın 7 adımı (V3):** Her ekipman tipi için hangi adımda olunduğu; adım beyanla değil son 30 günün kontrol ve etiket kaydıyla geçilir. 5-7. adımlar ölçülmüyor (dürüstçe yazılıyor).
- **A3 taslağı (V2):** Pareto'daki bir türden tek dokunuşla problem çözme sayfası açılır. Karşı önlemler kural tabanlıdır, kök nedeni ekip yazar.
- **MCP:** Claude kurum alanını salt okuma araçlarıyla sorgular ("bu vardiya hangi ekipmanın kontrolü eksik?", "en çok duruş yaratan arıza neden sık?").


## Dil / Language
Arayüz Türkçe ve İngilizce: üstteki düğme ya da adreste `?lang=en`. The app is available in English: use the button
in the header or add `?lang=en` to the address.

Anahtar tabanlı çeviri (Aralık 2026; ortak kaynak ysfdurak.com/araclar/i18n): her arayüz metni kodda
`__('Türkçe metin', [değer])` çağrısıdır, İngilizcesi `web/i18n-en.js` kataloğundadır. Sunucu aynı kataloğu kullanır
(`server/i18n.js`, istek dili `AsyncLocalStorage`, arayüz `X-Dil: en` gönderir); yazma istekleri Türkçe çalışır, kayıt tek
dilde kalır ve ekranda `__d()` ile çevrilir. Arıza Defteri'nden gelen ekipman ve arıza adları (`veri/ana-veriler.json`) ile
Nabız Analiz'in sınıf ve öneri cümleleri başka servisin verisidir: `i18n.json` `harici_json` / `harici_metin` ile katalogda
karşılıkları zorunludur. Kişi adları, kodlar ve kullanıcının yazdığı açıklamalar çevrilmez. `python3 tools/i18n/i18n_kontrol.py`
(CI) katalogda olmayan iletiyi ve `__()` dışında kalan metni durdurur; tarayıcı duman testi bütün sekmelerde ekranda Türkçe
kalmadığını denetler. API alan adları, CSV başlıkları, MCP araç çıktıları ve telefona giden sabah bildirimi Türkçe kalır.
## Yapı

```
src/cekirdek/  kontrol listeleri · kurallar (vardiya, yetki, uyum, hedef ve gecikme) · örnek geçmiş · OEE · A3
server/        servis (kurallar) ─┬─ web kapısı /v1 ─▶ telefon arayüzü (web/)
                                  └─ MCP kapısı /mcp ─▶ Claude (salt okuma)
               store (SQLite, alanlar) · entegrasyon (Arıza Defteri API, Nabız Analiz, giden kutusu) · ana-veri (önbellekli)
```

Ekipman, kişi ve arıza türü listeleri Arıza Defteri'nden gelir; Arıza Defteri onları ortak Yıldız Ev & Yaşam evreninden alır (`veri/evren/evren.json`, kaynak ysfdurak.com/sablonlar/evren). OEE ve kayıp verisi de oradan, güvenilirlik Nabız Analiz'den. Ona ulaşılamazsa son okunan liste, o da yoksa depodaki kopya (`veri/ana-veriler.json`) kullanılır.

## Kendi bilgisayarında dene

Node.js 22.13 ya da üstü gerekir.

```bash
npm install
npm run demo           # örnek veriyle açar: http://localhost:8080 (bağlantısız: gönderimler benzetim)
npm run start:dev      # geliştirirken: aynısı, 8081 kapısında (macOS/Linux)
npm test               # kurallar, giden kutusu, API, MCP, V2
```

`npm start` tek başına açılmaz: uygulama hangi kipte çalışacağının (`MOD=demo` demo, `MOD=kurum` kurum) açıkça yazılmasını ister. Varsayılan yok; unutulan bir ayar uygulamayı girişsiz açmasın diye.

Arıza Defteri ve Nabız Analiz ile birlikte denemek için: [docs/SUNUCU_KURULUMU.md](docs/SUNUCU_KURULUMU.md) → "Yerelde üçü birlikte".

## Belgeler

- [Proje dokümanı](docs/PROJE.md): kararlar, mimari, kod turu, testler, mülakat soruları
- [Sunucu kurulumu](docs/SUNUCU_KURULUMU.md): nabiz.ysfdurak.com, kurum modu

## Lisans

Bu proje [PolyForm Shield 1.0.0](LICENSE.md) lisansıyla yayınlanır. Kaynak kodu açıktır, ancak resmi anlamda bir "açık kaynak" lisansı değildir. Kontrol listeleri ve örnek veri de aynı lisansa tabidir.

- **Serbest:** Kişiler, okullar ve şirketler kendi işlerinde ücretsiz kullanabilir, değiştirebilir ve kendi bilgisayarlarına ya da sunucularına kurabilir. İzin almak gerekmez.
- **Yazılı izin gerekir:** Yazılımı satmak, adını değiştirip ürün gibi sunmak ya da bununla (ücretsiz olsa bile) rakip bir ürün veya hizmet sunmak.
- **Garanti yok:** Yazılım olduğu gibi sunulur. Bağlayıcı olan İngilizce lisans metnidir.
- Üçüncü taraf bileşenler kendi lisanslarına tabidir.

Kurumunuzda kullanıyorsanız haber verirseniz sevinirim: kurulumda yardımcı olabilir, kurumunuza özel ihtiyaçları birlikte değerlendirebiliriz. Kurum içi kurulumda `.env` içinde `MOD=kurum` ve `GIRIS=kisi` (kişi kodu + PIN; kayıtlar giren kişiye bağlanır) önerilir; eski tek şifreli `GIRIS=site` için en az 12 karakterlik `SITE_SIFRESI` gerekir. Ayrıntı: [docs/SUNUCU_KURULUMU.md](docs/SUNUCU_KURULUMU.md). İletişim: iletisim@ysfdurak.com

### License (English)

Released under [PolyForm Shield 1.0.0](LICENSE.md). The source is available, but this is not an OSI "open source" licence. Checklists and sample data are covered by the same licence.

- **Free:** individuals, schools and companies may use it in their own work, change it and run it on their own computers or servers. No permission needed.
- **Needs written permission:** selling it, rebranding it as a product, or providing a product or service that competes with it (even free of charge).
- **No warranty:** provided as is. The English licence text is binding.
- Third-party components keep their own licences.

Using it in your organisation? I'd be glad to hear from you: I can help with setup and look at your organisation's needs together. Contact: contact@ysfdurak.com
