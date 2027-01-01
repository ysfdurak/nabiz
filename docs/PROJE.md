# Nabız: proje dokümanı

Kodu ben yazmamış olsam da projeyi baştan sona anlatabilmem ve savunabilmem için tutulur. Ortak altyapı (GitHub, Cloudflare, VPS, Docker, Caddy, güvenlik temeli, lisans) burada tekrar anlatılmaz: [ysfdurak.com → docs/](https://github.com/ysfdurak/ysfdurak.com/tree/main/docs). Kardeş servis: [Arıza Defteri → docs/PROJE.md](https://github.com/ysfdurak/ariza-defteri/blob/main/docs/PROJE.md).

Son güncelleme: 25 Aralık 2026 (0.5.1).

---

## 1. Bir bakışta

| | |
| --- | --- |
| **Ne** | Depo ekipmanı için TPM uygulaması (telefon): QR ile vardiya başı otonom bakım kontrolü, kırmızı/beyaz etiket (sorumlu ve hedef tarihle), Arıza Defteri'ne arıza |
| **Kimin için** | Operatör (kontrol, etiket), teknisyen (kırmızı etiketi kapatır), mühendislik yöneticisi ve yönetici (özet) |
| **Canlı adres** | https://nabiz.ysfdurak.com (doğrulandı 1 Aralık 2026; güncel durum: `DURUM.md`) |
| **Depo** | https://github.com/ysfdurak/nabiz |
| **Durum** | Yayında, sürüm 0.6.0. Kurum kendi ekipmanı ve vardiya saatleriyle, üç uygulama tek komutla kurulur (§8e). Gerçek bir depoda pilot henüz yok. V3: planlı bakım takvimi ve sayaç (Bakım ekranı), geciken bakım uyarısı (liste, kart, sabah özeti, MCP), otonom bakımın 7 adımı. V2: duruş kaydı, OEE ve 6 büyük kayıp, Pareto → A3, güvenilirlik (Python servisi [Nabız Analiz](https://github.com/ysfdurak/nabiz-analiz)). |

## 2. Sorun ve verdiğim kararlar

**Sorun.** TPM'in ilk adımı otonom bakımdır: operatör kendi ekipmanının temel durumunu her vardiya başında kontrol eder ve gördüğü anormalliği etiketler. Kâğıt formlar kaybolur. Etiketin bakım ekibine ulaşıp ulaşmadığı belli olmaz. Kimin hangi vardiyada kontrol yapmadığı ancak ay sonunda anlaşılır. Depo personeli de işten uzun süre ayrılamaz.

| Karar | Neden | Bedeli |
| --- | --- | --- |
| Kontrol 1-2 dakika, 4-6 madde, iki büyük düğme | Personel işten çekilemiyor; uzun form doldurulmaz | Ayrıntılı ölçüm (basınç, seviye) yok |
| QR telefon kamerasıyla okunur, uygulama içi tarayıcı yok | Her telefonda çalışır, kamera izni ve kitaplık gerekmez | QR adresi değişirse etiketler yeniden basılır |
| Beyaz etiket operatörde kalır, kırmızı bakım ekibinin listesine düşer | TPM'in amacı operatörün küçük sorunları kendisinin gidermesi; bakım ekibine yalnız gerekeni göndermek | Yanlış renk seçilebilir; madde önerisiyle azaltıldı |
| Takip Nabız'da: her etiketin sorumlusu ve hedef tarihi (V2.1) | Arıza zaten Arıza Defteri'nde; aynı işi Pusula'ya da yazmak çift kayıttı (bkz. bölüm 3, "Neden Pusula çıkarıldı") | Pusula'daki bildirim ve pano yok; geciken listesi Nabız'da |
| "Ekipman çalışamıyor" → Arıza Defteri'ne gerçek arıza | Duruş tek kaynakta kalsın; Nabız Analiz aynı kaydı okur | İki sistemde kayıt var; etiket kimliği arıza açıklamasında |
| Gönderimler kuyrukta (giden kutusu) | Arıza Defteri düşerse etiket kaybolmasın, kullanıcı beklemesin | Gönderim en geç 30 saniye sonra gider; "anında" değil |
| Demo: ziyaretçi başına deneme alanı, gönderim benzetimi | Herkes deneyebilsin ama gerçek Arıza Defteri'ni kirletemesin | Ziyaretçi gerçek entegrasyonu göremez, "gidecek içerik"i görür |
| Kurum modu: tek site şifresi + kişi seçimi | V1'i yalın tutmak | Kişiye özel giriş yoktu: herkes herkes adına kayıt açabiliyordu. **1 Aralık 2026'da `GIRIS=kisi` ile kapatıldı** (kişi kodu + PIN, mühendislik yöneticisi vekaleti, işlem izi; denetim GH-011). |

## 3. Mimari ve veri akışı

```mermaid
flowchart LR
  QR[QR: #/e/RT-03] --> T[Telefon arayüzü]
  T -->|/v1 kontrol, etiket, foto| SV[servis.js: kurallar]
  SV --> DB[(SQLite: kum, kontrol, etiket, foto, giden)]
  SV -->|çalışamıyor| G[giden kutusu]
  G -->|30 sn'de bir, yalnız 'ana' alanı| A[Arıza Defteri POST /v1/arizalar]
  SV --> TK[takip: sorumlu, hedef, geciken]
  A -->|ana veriler: ekipman, kişi, tür| AV[ana-veri önbelleği]
  AV --> SV
  M[/mcp salt okuma/] --> SV
  C[Claude] --> M
```

**Alan (kum) kavramı.** Her satır bir alana aittir. `ana` kurumun gerçek alanıdır. Demo ziyaretçisi açtığında kendine rastgele bir alan açılır (çerezle bağlanır, 72 saatte silinir). Gönderimler yalnız `ana` alanından gerçekten gider. Ziyaretçi alanında aynı içerik "benzetim" olarak saklanır ve ekranda gösterilir.

**Bir kırmızı etiketin hayatı:**

```
Operatör kontrol → "Zeminde yağ izi" sorun var → kırmızı etiket + foto + çalışamıyor
  ├─ hedef: ertesi gün (duran ekipman), sorumlu: sonra atanacak
  └─ giden: ariza_bildir → Arıza Defteri: G-20261124-…, RT-HID, açık
Mühendislik yöneticisi (Ayşe) etikete Serkan'ı sorumlu atar; hedef geçerse etiket "1 gün gecikti" olur, Özet'te görünür
Teknisyen (Serkan) "Conta değişti" ile kapatır
  └─ giden: ariza_kapat  → Arıza Defteri kaydı kapanır, süre hesaplanır, çözen Serkan
Operatör "hâlâ damlatıyor" diye reddederse
  └─ giden: ariza_yeniden_ac → aynı kayıt sürer: arıza 1, duruş ilk açılıştan son onarıma
```

Yerelde servisler birlikte çalıştırılıp bu akış uçtan uca denendi (V1'de Pusula dahil; V2.1'de Pusula çıkarıldı).

### Neden Pusula çıkarıldı (V2.1, 25.11.2026)

V1'de her kırmızı etiket Pusula'da da iş açıyordu. Kurulum aşamasında şu soru soruldu: *"Arıza kaydı zaten var, açan kapatan belli. Bunu tekrar Pusula'ya almak gerçekten gerekli mi?"* Cevap hayırdı:

| | Arıza Defteri | Pusula | Nabız (V2.1) |
| --- | --- | --- | --- |
| Cevapladığı soru | Ne oldu? (ekipman, tür, süre, kim açtı, kim çözdü) | Ne yapılacak? (kime, ne zamana) | Ne yapılacak, kimde, gecikti mi? |
| Kırmızı etiket için | Gerekli: analiz ve OEE buradan beslenir | Aynı işin ikinci kopyası | Sorumlu + hedef tarih + geciken listesi |

- **Bu yapı uygun değil, şöyle uygulanır:** Aynı olay iki sistemde açılıp iki sistemde kapanıyorsa biri bozulduğunda ("Pusula'da kapalı, Nabız'da açık") hangisinin doğru olduğu tartışılır. Bu, yalın dilde *çift kayıt* israfıdır. Bir olayın tek bir kaynağı olmalı; diğer sistemler ona bakmalı.
- **Asıl ihtiyaç neydi?** Uzun süren arızanın sahibinin ve tarihinin belli olması. Bunun için kaydı başka sisteme taşımak gerekmiyordu, etikete iki alan eklemek yetti.
- **Ne kaybettik?** Pusula'nın bildirimleri ve panosu. Karşılığında kurulumda bir hizmet hesabı, bir anahtar ve bir hata noktası (MCP çağrısı) gitti.
- **Kurallar** (`src/cekirdek/kurallar.js`): Kırmızının sorumlusu teknisyen olur, beyazın operatör ya da teknisyen (mühendislik yöneticisi sorumlu yapılmaz, işi dağıtır). Hedef verilmezse duran ekipman 1 gün, kırmızı 3 gün, beyaz 7 gün. Hedef günü içinde kapanan gecikmiş sayılmaz. Atamayı teknisyen ve mühendislik yöneticisi yapar; atanmış etiketin sorumlusunu ve hedefini yalnız mühendislik yöneticisi ya da mevcut sorumlu değiştirir, sorumlusuz etiketi teknisyen yalnız kendine alır, her sorumlu değişikliği izde (`atamaYetkisi`, 18 Aralık 2026). Vardiya başından ≤15 dk önce başlayan devir kontrolü kişinin vardiyasına yazılır (`kontrolVardiyasi`). Hedef geçmişe ve 90 günden ileriye girilemez (yanlış yıl yakalanır).
- **Mühendislik yöneticisinin sabah özeti:** Her sabah 07:30'dan sonra (Türkiye saati) mühendislik yöneticisinin telefonuna tek bildirim gider: geciken etiketler (en eskisi üstte, en çok 5), sorumlusu olmayan kırmızılar, gecikme kimde birikiyor. Bildirime dokununca "Geciken" listesi açılır. Geciken ekipman duruyorsa bildirim yüksek öncelikli gelir. Sorun yoksa bildirim gitmez (her sabah "sorun yok" gürültü olur, mühendislik yöneticisi bakmamayı öğrenir). Aynı metin Özet ekranında önizleme olarak da görünür; demo ziyaretçisi bildirimi böyle görür.
  - *İçeride ne oluyor:* `src/cekirdek/sabah-ozeti.js` metni üretir (saf fonksiyon, test edilir). `server/bildirim.js` 5 dakikada bir saate bakar; saati geçtiyse ve `meta` tablosunda bugünün tarihi yoksa önce tarihi yazar, sonra gönderir. Önce yazmasının nedeni: gönderim hata verirse gün içinde tekrar tekrar denenip telefonu doldurmasın.
  - *Kanal:* ntfy.sh (Diyalog Atölyesi ile aynı). Konu adı rastgele üretilir, adresi bilen okuyabildiği için tahmin edilemez olmalı. HTTP başlıkları ASCII olmak zorunda olduğundan Türkçe başlık gövdeye yazılır.
  - **Burada bir test daha yapalım:** Kurulumdan sonra ntfy uygulamasıyla konuya abone ol; ertesi sabah bildirimin geldiğini ve dokununca listenin açıldığını gör. Hemen denemek için `.env`'de `SABAH_OZETI_SAATI`'ni birkaç dakika sonraya al ve betiği yeniden çalıştır (o gün henüz gönderilmediyse gider).
- **Beyaz etiketler için sonraki adım:** İyileştirme önerisi niteliğindeki beyazlar İvme'ye (kaizen) gidebilir. Bu Pusula'dan daha doğal bir eşleşme; karar V3'te.

### V2: kayıp, OEE, güvenilirlik, A3

```mermaid
flowchart LR
  AD[Arıza Defteri] -->|/v1/uretim, /v1/ozet, /v1/arizalar, /v1/bulgular| N[Nabız servis]
  AD -->|360 gün kayıt| NA[Nabız Analiz · Python]
  NA -->|/v1/guvenilirlik| N
  N --> K[Kayıp: OEE, 6 büyük kayıp, Pareto]
  N --> G[Bakım: takvim, sayaç, β, bakım aralığı]
  N --> A3[A3 taslağı]
  T[Telefon: duruş kaydı] --> N -->|giden kutusu| AD
```

- **OEE** Nabız'ın çekirdeğinde hesaplanır (`src/cekirdek/oee.js`). Arıza Defteri ham vardiya verisini verir, TPM yorumu Nabız'dadır. Toplarken oranların ortalaması alınmaz: süreler ve adetler toplanır, oran sonra hesaplanır. Sentetik depoda OEE yaklaşık %75'tir: kullanılabilirlik %97, performans %78, kalite %99,6. Kaybın asıl kaynağı hız (bekleme, yol, arama).
- **Duruş kaydı:** Arıza dışındaki kayıplar (ayar, küçük duruş, hız, kalite) da telefondan girilir. Süre verilirse kapalı kaydedilir, "devam ediyor" seçilirse sonra karttan bitirilir. Arıza Defteri'ne giden kutusuyla gider ve Usta, Emanet, Analiz aynı veriyi görür. Uçtan uca denendi: Arıza Defteri'nde gerçek ve kapalı kayıt oluştu.
- **A3 taslağı** (`src/cekirdek/a3.js`): Pareto'daki bir türe dokununca açılır. 7 bölüm: konu, arka plan, mevcut durum, analiz, hedef, karşı önlemler, takip. Karşı önlemler kural tabanlıdır: aşınma ise bakım aralığı önerisi, rastgele ise kontrol listesi ve 5 Neden, erken dönem ise bakım sonrası kontrol; tekrarlayan gün ve tek kişi bulguları da eklenir. Kök neden ve sorumlular boş bırakılır, onları ekip doldurur.
- **Güvenilirlik** Nabız Analiz'den gelir (10 dakika önbellek). Servis yoksa Bakım ekranında yalnız takvim görünür (öneri sütunu boş), A3 yine açılır ve o bölümde "alınamadı" yazar.

## 4. Teknoloji seçimleri

| Seçim | Neden | Elenen |
| --- | --- | --- |
| Node 26 (LTS), `node:http`, `node:sqlite`, düz HTML/JS | Arıza Defteri ve Pusula ile aynı kalıp; derleme yok | React/Vite (Pusula'da var; burada gerek yok) |
| Takibi Nabız'ın içinde tutmak (V2.1) | Tek kayıt; kurulum sade | Pusula'ya MCP ile iş açmak (V1'de vardı, çift kayıt olduğu için çıkarıldı) |
| Giden kutusu tablosu | Kalıcı, yeniden denenebilir, etiket sayfasında görünür | Bellekte kuyruk (sunucu yeniden başlarsa kaybolur), anında çağrı (kullanıcı bekler) |
| `qrcode` paketi (sunucuda SVG) | Küçük, bağımlılığı az; tarayıcıya kitaplık gitmez | Dış QR servisi (ziyaretçi verisi dışarı çıkar) |
| Fotoğraf telefonda küçültülür, sunucu yalnız JPEG kabul eder | Yükleme hızlı; sunucuda resim işleme kitaplığı yok; SVG/HTML yüklenemez | Sunucuda yeniden kodlama (sharp: yerel kitaplık, büyük imaj) |
| Kişi seçimi tarayıcıda saklanır, sunucu rolü denetler | V1 sadeliği | `GIRIS=kisi` ile kişi oturumdan gelir; tarayıcıdaki seçim yalnız mühendislik yöneticisi vekaletinde kullanılır. `GIRIS=site`'de kişi bazlı bölümler için seçim yetmez, mühendislik yöneticisi kendi PIN'ini girer (18 Aralık 2026, `POST /v1/sef-pin`) |

## 5. Kod turu

| Dosya | Ne yapar | Dikkat |
| --- | --- | --- |
| `src/cekirdek/kontrol-listeleri.js` | Tip başına maddeler; her maddenin önerilen rengi ve Arıza Defteri türü | Test, her türün Arıza Defteri'nde olduğunu denetler |
| `src/cekirdek/kurallar.js` | `vardiyaBul`, `yetkiliMi`, `kontrolUyumu`, `sorumluOlabilirMi`, `varsayilanHedef`, `geciktiMi` | Uyumda henüz başlamamış vardiya beklenmez; hedef günü içinde kapanan gecikmiş sayılmaz |
| `src/cekirdek/ornek.js` | Demo için 7 günlük tohumlu geçmiş (gece vardiyası daha az uyumlu, RT-03 cuma hidrolik, sorter kırmızıları Murat Kaya'da) | Atama ayrı üreteçte: eklenince eski örnek veri değişmedi |
| `server/store.js` | Alanlar, kontroller, etiketler, fotoğraf, giden kutusu, sayaçlar, oturumlar | Alan silinince içindekiler `ON DELETE CASCADE` ile gider |
| `server/servis.js` | Bütün kurallar: doğrulama, yetki, sınır, kuyruğa yazma, atama, özet (geciken, sorumlu başına yük; kişi kırılımı yalnız mühendislik yöneticisine) | `kuyruk()`: alan `ana` değilse ya da bağlantı yoksa benzetim |
| `src/cekirdek/sabah-ozeti.js` | Mühendislik yöneticisinin sabah özeti metni: geciken, sorumlusuz kırmızı, gecikme kimde; ne zaman gönderilmez | Saf fonksiyon; Özet ekranı aynı metni önizler |
| `server/bildirim.js` | Sabah özeti zamanlayıcısı: saat, günde bir kez, ntfy'ye POST | Önce "bugün gönderildi" işaretlenir, sonra gönderilir |
| `server/entegrasyon.js` | Arıza Defteri ve Nabız Analiz istemcileri, giden kutusu işleyicisi | Kalıcı hata (4xx) yeniden denenmez; geçici hata cevap gelene kadar denenir (1, 5, 15, 60 dk, sonra saatte bir) |
| `server/ana-veri.js` | Ekipman/kişi listesi: Arıza Defteri → son okunan → gömülü kopya (yalnız demo) | Arıza Defteri kapalıyken de açılır; kurumda liste okunana kadar boştur, hayali ekipman görünmez |
| `server/app.js` | Alan çözümleme (oturum → `ana`, çerez → deneme alanı), giriş, yollar, başlıklar, fotoğraf, QR | Kural içermez |
| `server/mcp.js` | 10 salt okuma aracı (`ana` alanı) | Yazma yok: kayıt sahadaki kişinin işi |
| `src/cekirdek/oee.js` | OEE bileşenleri, kayıp şelalesi (dakika), ekipman, tip ve gün kırılımı | Oran ortalaması değil, toplam üzerinden |
| `src/cekirdek/a3.js` | A3 taslağı: veriden 7 bölüm, kural tabanlı karşı önlemler | Kök neden ve sorumlu ekipte |
| `web/app.js` | Hash yönlendirme; ekipman, kart, kontrol, etiket, duruş, kayıp (OEE çizgisi SVG), analiz (β çubuğu SVG), A3, etiketler, özet, QR, giriş | Her metin `textContent`; SVG de DOM API ile |

## 6. Sunucu ve yayın

Ayrıntı: [docs/SUNUCU_KURULUMU.md](SUNUCU_KURULUMU.md).

- `bash ~/ysfdurak.com/sunucu/kurulum-nabiz.sh`: soru sormaz. Arıza Defteri yazma anahtarını oradaki `.env`'den alır, site şifresini, MCP anahtarını ve sabah özeti için rastgele bir ntfy konusunu üretir; sonunda abone olunacak konuyu yazar.
- Konteyner dışarıya yalnız ntfy.sh'a çıkar (sabah özeti); diğer bağlantılar iç ağda.
- İç ağ: `http://ariza-defteri:8080`, `http://nabiz-analiz:8000`. Anahtarlar internete çıkmaz.
- Konteyner salt okunur, `cap_drop: ALL`, 320 MB.

## 7. Testler

`npm test`: 149 test (24 Aralık 2026). Tarayıcı duman testi telefon boyutunda, açık ve koyu temada çalışır.

| Dosya | Neyi kanıtlıyor |
| --- | --- |
| `kurallar.test.js` | Vardiya sınırları; kırmızıyı yalnız teknisyen ve mühendislik yöneticisi kapatır; uyum hesabı; her madde Arıza Defteri türüne bağlı; varsayılan hedef (ay geçişi dahil), gecikme, kim sorumlu olabilir |
| `entegrasyon.test.js` | Gönderim sırası ve arıza kimliğinin etikete yazılması; geçici hata yeniden denenir, kalıcı hata hemen "hata"; ziyaretçi alanı hiç gönderilmez |
| `api.test.js` | Deneme alanı açılır ve yalıtılır; çerez bayrakları; kontrol doğrulaması; kırmızı etiket akışı ve yetki (gönderim yalnız Arıza Defteri'ne); sorumlu ve hedef kuralları, atama yetkisi, geciken ve sorumlu filtreleri, özetteki sayılar; fotoğraf (JPEG baytları, 415, 413, başka site 403, sıkı CSP); IP ve alan sınırları; giriş sınırı (5 deneme); kurum modu; QR; MCP |
| `v2.test.js` | OEE elle hesaplananla aynı ve toplamda süre ağırlıklı; gerçek veride A × P × K = OEE; A3'te aşınma ve cuma bulgusu karşı önlem olarak geliyor; kayıp, güvenilirlik ve A3 uçları; analiz servisi yokken 503 ama A3 açık; duruş kaydı (süreli ve devam eden) ve hatalı girdiler; duruşun arıza kimliği giden kutusunda duruşa yazılıyor |
| `sabah-ozeti.test.js` | Sorun yoksa gönderilmez; en eski gecikme üstte, en çok 5 satır, kişi özeti; duran ekipman gecikmişse yüksek öncelik; saatten önce gitmez, günde bir kez gider, başlıklar ASCII, ağ hatası fırlatılmaz; ayar doğrulaması |
| `gercek-ip.test.js` | Sahte başlıkla hız sınırı atlatılamaz |
| `cok-goz.test.js` | Çok gözlü taramanın bulguları (§8d): duruş Kayıp'a yansır ve çift sayılmaz, 30 günlük uyumun paydası, duran ekipman sayısı, etiketsiz emniyet sorunu, erteleme izi, A3 toplamları, İngilizce CSV ve A3 |
| `kuruma-hazir.test.js` | Kurumun kendi kodları ve türleri: kart ve QR açılır, fren arızası deftere düşer, kesintide bildirim kaybolmaz, reddedilen çözüm açık arıza bırakmaz, planlı bakım girişi, 07-15-23 vardiyası |
| `denetim-24.test.js` | 432 etikette toplam ve devam; 2.500 etiketlik Excel; 6.000 kontrol; bakım kaydı yokken sayımlar |
| `tarayici/buyuk_liste_test.py` | Telefonda "200 / 432 etiket gösteriliyor" ve "Devamını göster"; bakım kaydı yokken ekran "geciken yok" demez (TR/EN) |
| `bakim-seti.sh` | Üç uygulama tek compose'da kalkar; Nabız'da açılan fren etiketi Arıza Defteri'ne düşer (CI'da, Docker ile) |
| `ekran/ekran.json` | Çalışan uygulamada beş tür ekran denetimi (aynı sayı her ekranda aynı mı, TR/EN, geçersiz giriş, yarım kalan form, rastgele kullanım); araç: ysfdurak.com/sablonlar/ekran-testleri |
| `tarayici/duman_test.py` | Kişi seç → kart → kontrol (1 sorun) → kırmızı etiket + foto (1280 piksele küçüldü mü) → sayfada Pusula yok → operatör kapatamaz → teknisyen sorumlu atar ve kapatır → geciken etiketler → özet (teknisyen kişi kırılımını görmez; mühendislik yöneticisi sabah özeti önizlemesi ve sorumlu başına işi görür) → QR; konsol hatası yok |

Örneklem (24 Kasım 2026, yerel, üç servis birlikte):

| Adım | Beklenen | Gözlenen | Durum |
| --- | --- | --- | --- |
| Kurum girişi + kırmızı etiket (çalışamıyor) | Arıza Defteri kaydı açılır | 30 sn içinde "gönderildi", kimlik etikette | Geçti |
| Operatör kırmızıyı kapatmaya çalışır | 403 | 403 | Geçti |
| Teknisyen kapatır | Arıza kapalı, çözen Serkan Aydın | Öyle | Geçti |
| (25.11) Teknisyen sorumlu atar, geciken filtresi | Sorumlu kartta, vitrinde geciken etiket "N gün gecikti" | Öyle (ekran: `etiket-ata.png`, `etiketler-geciken.png`) | Geçti |
| Güvenlik taraması | Temiz | Temiz | Geçti |
| Gerçek telefonda QR okutma | Kart açılır | 26.11.2026 Android: kart açıldı | Geçti (Android) |
| Vardiya kontrolü ve kırmızı etiket (fotoğrafsız), deneme alanı | Kayıt açılır | 26.11.2026 Android: kontrol girildi, kırmızı etiket açıldı | Geçti (Android) |
| Etikete fotoğraf ekleme | Fotoğraf etiket detayında görünür | 26.11.2026 Android: fotoğraf yüklendi, detayda göründü | Geçti (Android) |
| iPhone (Safari): QR, kontrol, fotoğraf | Aynı | **Denenmedi: iPhone yok.** Risk en çok fotoğrafta (kamera izni, HEIC biçimi) | Açık |

**Burada bir test daha yapalım:** QR'ı gerçek telefon kamerasıyla okut. Fotoğraf çekmeyi Android ve iPhone'da dene (`capture=environment` davranışı tarayıcıya göre değişir). Kurum alanında bir kırmızı etiketin Arıza Defteri'nde gerçekten açıldığını gör.

## 7b. Kullanıcı gözüyle (26.11.2026)

V2 ve V2.1'de 6 ekran eklendi (Kayıp, Analiz, A3, sorumlu atama, Geciken, sabah özeti). Teknik testler temizdi (taşma yok, konsol hatası yok). Ekranlar bu kez operatör, teknisyen, mühendislik yöneticisi, ilk kez gelen ziyaretçi, mülakatçı ve bakım uzmanı gözüyle, 390 ve 1350 piksel genişlikte gezildi.

**Teşhis:** Uzun sayfalar sonucu söylemiyordu, bazı bilgiler iki kez gösteriliyordu ve iki kural sahada böyle yürümez.

| Bulgu | Rol | Karar |
| --- | --- | --- |
| Kontrolde "Hepsini tamam işaretle" düğmesi | Bakım uzmanı | **Kaldırıldı.** Otonom bakımın özü bakarak kontrol; toplu işaretleme "kâğıt doldurma"yı kolaylaştırır. Yerine Özet'te **Hızlı kontrol** göstergesi: madde başına 6 sn'den kısa süren kontroller ve kimde oldukları (ceza değil, konuşma konusu). |
| Acil stop arızasına 3 gün hedef | Bakım uzmanı | **Emniyet maddeleri** (fren, çatal, acil stop, bariyer): sorun varsa etiket kırmızı, ekipman duruyor sayılır, hedef aynı gün; formda beyaz seçilemez. Sunucu da aynı kuralı uygular. |
| Etiketlerde 9 düğme, etiketsiz 3 grup; "Hepsi" ile "Herkes" yan yana | İlk kez gelen | İki adlı satır: **Göster** (Açık · Geciken · Bana atanan · Kapalı) ve **Renk**. |
| Analiz telefonda 5.835 px, 972 kelime; aynı cümle 20 kartta | Mühendislik yöneticisi, mülakatçı | Üstte tek paragraf sonuç ("forklift, reach truck… için bakım sıklaştırılmalı; streç uzatılabilir"). Kartta yalnız aşınma ve erken dönem türleri; rastgele türler adıyla kısa listede. β açıklaması bir kez, açılır bölümde. **3.378 px, 533 kelime.** |
| Kayıp sayfası sayılarla açılıyor, "bu ne diyor?" yok | Yönetici | Tek cümle: "planlı sürenin %75'i değerli işe gitti, en büyük kayıp hız (%21): ekipman çalışıyor ama ideal hızın altında." OEE formülü açılır bölüme. |
| Özet'te geciken etiketler iki kez (sabah özeti önizlemesi + liste) | Mühendislik yöneticisi | Liste kaldı, önizleme açılır bölümde. |
| Demo şeridi 3 satır, ilk gelen nereden başlayacağını bilmiyor | Mülakatçı | Şerit 1 satır; Ekipman sayfasında demoya özel **5 dakikada dene** (kontrol → geciken → Kayıp/Analiz). |
| Bakım aralığında "Ekipman başına yılda 229 arıza" | Mühendislik yöneticisi | Kafa karıştırıyordu; yerine duruş maliyeti ve yüzde düşüş. |

**Ders:** Bu bulguların hiçbirini teknik test yakalamadı. "Hepsini tamam" düğmesi çalışıyordu, acil stop etiketi açılıyordu. Sorunu görev odaklı ve sahayı bilen bakış buldu: "operatör bunu nasıl kullanır, bakım mühendislik yöneticisi buna ne der?"

**Karar (gerçekçilik, 26.11.2026):** Sentetik veride forklift başına yılda ~230 kayıt vardı; 96'sı "akü şarjı bitti" idi. Akü şarjının bitmesi arıza değildir: şarj planının işidir, arıza kaydına girmez. Bu yüzden Arıza Defteri surum 5'te çıkarıldı. Aynı türde yalnız gerçek arıza kaldı: **akü soketi ya da kablosu hasarlı** (seyrek, forklift başına yılda ~4, teknisyen gerekir). Nabız'daki kontrol maddesi de değişti: "Akü şarjı %30 üstünde" yerine "Akü soketi, kablosu ve pabuçları sağlam"; renk beyazdan kırmızıya (operatör gideremez).
  - **Bu yapı uygun değil, şöyle uygulanır:** Bir olay "durdu" diye arıza sayılmaz. Arıza ekipmanın bozulmasıdır; şarjın bitmesi, malzeme beklemek, operatörün molası planlama ve operasyon konusudur. Bunlar arıza kaydına girerse Pareto'nun tepesine yerleşir ve asıl bozulmaları gizler.
  - **Sonra bütün veri gerçek sıklığa çekildi (surum 6):** sentetik veri sahadakinin 10-20 katıydı; forklift başına yılda ~160 kayıt yerine artık ~9 (~4'ü teknisyen arızası). Sonuçları:
    - Nabız Analiz 3 yıllık veriyle çalışıyor, bulgular 180 günle. A3 varsayılan dönemi de 180 gün (gerçek sıklıkta bir tür 90 günde birkaç kez görülür).
    - **Bakım önerisi yön değiştirdi:** şişirilmiş veride "forklift 30 → 13 gün" çıkıyordu; gerçek sıklıkta "30 gün yeterli, uzatılabilir". Yalnız sorterde (tray aşınması) kısaltma çıkıyor. Ekran uzatma önerisinin yanına "bu yalnız arıza duruşu hesabıdır, emniyet muayenesi ve üretici talimatı ayrıca bakılmalı" yazıyor; A3 de öneri yönüne göre cümle kuruyor (`aralikCumlesi`).
    - **Bu yapı uygun değil, şöyle uygulanır:** Bir ekranın söylediği sonucu, ancak arkasındaki veri sahaya benziyorsa savun. Şişirilmiş veride "bakımı sıklaştır" demek, gerçek depoda gereksiz bakım ve duruş demekti.

## 7c. V3: planlı bakım, sayaç ve 7 adım (26.11.2026)

**Soru:** Kapsam dokümanındaki V3 "planlı bakım ve olgunluk": geciken bakımı görmek, bakımı takvime mi sayaca mı bağlamak gerektiğini bilmek ve otonom bakımın nerede olduğunu kanıtla söylemek.

```mermaid
flowchart LR
  AD[Arıza Defteri surum 4<br>kullanım + sayaç] -->|/v1/ozet: bakım durumu| N[Nabız]
  NA[Nabız Analiz<br>aralık + takvim/sayaç] -->|/v1/guvenilirlik| N
  N --> B[Bakım ekranı<br>gecikti · öneriyi aştı · yaklaşıyor]
  N --> L[Ekipman listesi ve kart<br>bakım rozeti]
  N --> S[Sabah özeti<br>geciken bakım]
  N --> M[MCP bakim_durumu]
  K[Kontrol + etiket kaydı] --> O[7 adım]
```

- **Üç ayrı durum, üç ayrı soru** (`src/cekirdek/bakim.js`):
  - *Takvime göre gecikti:* şirketin kendi kuralına göre geç. Sabah özetine yalnız bu girer.
  - *Önerilen aralığı aştı:* takvim gelmedi ama veri daha sık bakım diyor. Bu bir gecikme değil, karar konusu; ekranda öyle yazılıyor.
  - *Yaklaşıyor:* 3 gün içinde.
  - **Bu yapı uygun değil, şöyle uygulanır:** İlk akla gelen "analizin önerisine göre geciken her şey gecikti" demekti. O zaman 18 ekipmanın 6'sı her gün kırmızı görünür, kural değişmediği için kimse bir şey yapamaz, uyarı körlüğü olur. Kural (takvim) ile öneri (veri) ayrı gösterilir.
- **Sayaç:** Arıza Defteri artık ekipmanın her vardiyada ne kadar kullanıldığını üretiyor (surum 4) ve aşınma çalışılan süreyle ilerliyor. Kartta "Son bakım 29.10 · 28 gün / 524 çalışma saati": takvim periyodunun ortalaması 447 saat, yoğun sezonda aynı 30 gün daha çok saat ediyor.
- **Takvim mi, sayaç mı? Bu depoda takvim yeterli.** Nabız Analiz iki politikayı karşılaştırdı: kullanım yalnız ±%20 oynadığı için sayacın kazancı %2'den az. Asıl kazanç aralığı kısaltmak (forklift 30 → 12 gün). Bakım ekranı bunu tip başına tek cümleyle söylüyor. Ayrıntı: Nabız Analiz dokümanı 4.1.
- **7 adım** (`src/cekirdek/olgunluk.js`): adım beyanla değil kayıtla geçilir, bir adım geçilmeden sonrakine bakılmaz.
  1. Kontrol uyumu ≥ %85.
  2. Beyaz etiketlerin ≥ %80'i hedefinde kapanıyor, geciken beyaz yok.
  3. Hızlı kontrol ≤ %5, geciken emniyet etiketi yok.
  4. Kırmızı etiketlerin ≥ %60'ı vardiya kontrolünde bulunmuş (sorun bozulmadan yakalanıyor).
  5-7. "Ölçülmüyor", denetimle değerlendirilir; uydurma bir yüzde gösterilmez.
  - Kayıt 30 günden kısaysa (demo: 7 gün) dönem kısalır, yoksa uyum yanlış düşük çıkar. **Bunu ekranı açınca gördüm:** ilk sürüm demoda %22 uyum gösteriyordu.
  - Asgari veri: 10 kontrol, 5 kapanmış beyaz, 5 kırmızı; azsa "veri az".
- **Örnek veri gerçekçileşti:** Örnek kırmızı etiketler artık onları bulan kontrole bağlı. Kontrol dışında, çalışırken fark edilen kırmızı etiketler de var: forkliftte az (otonom bakım oturdu), diğerlerinde daha çok. Bu yüzden demoda forklift 3. adımda, diğerleri 1. adımda.
- **Türkçe ek:** "%76'i" yanlış ("%76'sı" olmalı; ek, sayının okunuşuna bağlı). Yüzdenin arkasına ek gelen bütün cümleler eksiz yazıldı ("Vardiya kontrolünde bulunan kırmızı etiket: %76").

## 7d. Pilot çıkışı denetimi (2 Aralık 2026)

Üç parça (Arıza Defteri, Nabız Analiz, Nabız) yerelde birlikte çalıştırıldı. Operatör, teknisyen ve mühendislik yöneticisi olarak bütün sekmeler telefonda ve masaüstünde gezildi; asıl akış baştan sona yapıldı: RT-03 vardiya kontrolü → "yağ izi" sorunlu → kırmızı etiket ("çalışamıyor") → Arıza Defteri'ne gidecek içerik → teknisyen kapatır.

| Bulgu | Düzeltme | Test |
| --- | --- | --- |
| **Kapasite:** istek sınırı IP başına dakikada 90'dı. Vardiya başında aynı şirket Wi-Fi'sından (tek dış IP) gelen 15 telefon bu sınırı paylaşınca 429 alıyordu. Zimmet ve Kalkan bunu düşünüp 300'e çıkarmıştı, Nabız kalmıştı | Girişli kullanıcı kendi oturumuyla sınırlanır; girişsiz istek IP başına kalır | `api.test.js` "kapasite" (önce 70 kez 429) |
| Turuncu rozet ("Kontrol yok", "gecikti") kontrastı 4,36 | Renk koyulaştırıldı (5,11) | `tests/erisilebilirlik.test.js` |

**Açık soru (değiştirilmedi):** Kurallar "sorumlu atama ve hedef tarih: teknisyen ve şef" diyor; ama etiket *açılırken* operatör de sorumlu ve hedef seçebiliyor (`api.test.js`'te bilerek izin verilmiş). Sahada operatörün "Murat'ı çağırdım" demesi olağan olabilir; ya da iş dağıtımı yalnız şefte olmalı. Karar kullanıcının.

## 7e. Pilot bitiş ölçütleri (TPM: Arıza Defteri + Nabız + Nabız Analiz)

| # | Ölçüt | Nasıl bakılır | Durum (2 Aralık 2026) |
| --- | --- | --- | --- |
| 1 | Canlıda 14 gün kararlı (üç konteyner) | VPS'te `docker inspect ariza-defteri nabiz nabiz-analiz --format '{{.Name}} {{.RestartCount}} {{.State.StartedAt}}'` | Kullanıcıda (25 Kasım'dan beri canlı; yeniden başlama 0) |
| 2 | Telefonda gerçek akış | Android'de QR okut, kontrol yap, kırmızı etiket aç, fotoğraf ekle | Tamam (26 Kasım, kullanıcı) |
| 3 | Kurum girişiyle uçtan uca | `GIRIS=kisi` açıkken bir kırmızı etiketin Arıza Defteri'ne gerçek kayıt olarak düşmesi | Kullanıcıda |
| 4 | İlk kez gelen biri yardımsız kullanır | Operatör, teknisyen ve mühendislik yöneticisi görevleri temiz tarayıcıyla | Tamam (bu denetim) |

## 7f. Kıyas: OEE referans örnekle, çevrimdışı kontrol (2 Aralık 2026)

Ayrıntı: [KIYAS.md](KIYAS.md).

- OEE, Vorne'un yayımlanmış örneğiyle (%74,79) aynı çıkıyor (`tests/oee-referans.test.js`). Performans %100'ü geçerse
  uyarı: ideal hız yanlış tanımlanmış.
- **Bağlantısız kontrol:** rakip bakım uygulamalarının hepsinde çevrimdışı mod var; depoda yüksek raf arası kapsama
  boşluğu gerçek. Kontrol kaydedilemezse telefonda saklanır, bağlantı gelince bir kez gönderilir (istemciId), saati
  telefonda bitirilen andır (en çok 12 saat geriye).

```
Telefon  ──Kaydet──▶ ağ yok ──▶ localStorage kuyruğu ──(online / açılış / 60 sn)──▶ POST /v1/kontrol {istemciId}
Sunucu   istemciId daha önce yazıldı mı? ─ evet → aynı kaydı dön (tekrar: true) │ hayır → yaz (saat: bitisMs)
```

**Neden idempotency?** "Gönderildi mi?" sorusunun cevabını telefon her zaman bilemez: istek sunucuya ulaşıp cevap
yolda kaybolabilir. Telefonun "emin değilsem yeniden gönderirim" demesi ancak sunucu "bunu zaten yazdım" diyebiliyorsa
güvenlidir.

## 8. Bilinen sınırlar ve sonraki adımlar

- **iPhone'da denenmedi (26.11.2026).** Android'de QR, kontrol, etiket ve fotoğraf geçti. iPhone'da birine `#/e/FL-01` QR'ını okutup fotoğraflı bir kırmızı etiket açtırmak 2 dakika sürer; yapılana kadar "iOS desteklenir" denmemeli.

- **Kişiye özel giriş (1 Aralık 2026, GH-011):** `GIRIS=kisi` ile herkes kişi kodu + PIN'le girer, kayıtlar oturumdaki kişiye bağlanır, başkası adına kayıt yalnız mühendislik yöneticisi vekaletiyle ve işlem izine yazılarak olur. Neden PIN, SSO değil: depo telefonları paylaşılır, operatörlerin çoğunun kurumsal e-postası yok. *Şöyle daha iyi olur:* kurumda Entra/Google hesabı herkeste varsa Pusula'daki OIDC girişi taşınabilir. Eski `GIRIS=site` demoda kalır.
- **Demo vitrini her gece silinir.** Kurum alanında yapılan gerçek denemeler de gider. Arıza Defteri'ne gönderilmiş ama kapatılmamış arıza orada açık kalır.
- **Sabah özeti tek kişiye, tek kanala.** Bildirim bir ntfy konusuna gider; konuyu bilen herkes okur. Teknisyene "sana atanan geciken" bildirimi yok. *Şöyle daha iyi olur:* kişiye özel giriş gelince (V3) kişi başına bildirim.
- Uygulama bağlantısız açılmaz. Açıkken bağlantı koparsa kontrol ve etiket telefonda bekler, bağlantı gelince gider.
- OEE'nin performans kısmı demoda sentetik (ideal hızın %68–88'i). Kurumda iş adedi Arıza Defteri'ne WMS'ten girilir; girilmezse Nabız OEE yerine kullanılabilirlik gösterir.
- A3 taslağı dışa yalnız metin ve yazdırma ile çıkıyor. Yalın Araçlar yazılınca oraya aktarılacak.
- Sırada: gerçek bir depoda pilot, kişi başına bildirim, beyaz etiketlerin İvme'ye (kaizen) gitmesi, 7 adımda 5-7'nin ölçülmesi (denetim kaydı).

## 8b. Kuruma hazır paket ve yük testi (0.3.0, Aralık 2026)

Ortak parçalar `ysfdurak.com/sablonlar/kurum-paketi`'den (README'si öğretici: OIDC akışı, CSV enjeksiyonu, VACUUM INTO, yük
testi tasarımı). Kurulum komutları: `docs/SUNUCU_KURULUMU.md` → "Kuruma hazır paket".

| Ne | Nerede | Neden böyle |
|---|---|---|
| Excel'e aktarma | `servis.disaEtiketler/disaOee` | Etiket listesi ekrandaki süzgeçle; OEE ekipman başına + depo toplamı, %100 üstü performansta uyarı |
| Web kancası | `etiket_acildi` | Yalnız kurum verisi (demo alanları gitmez) |
| Kurum girişi | yok, bilerek | Operatörlerin çoğunun kurumsal hesabı yok; PIN'li kişi girişi sahaya uygun |
| Yedek, sürüm geçişi | `tools/yedek.mjs`, `tests/surum-gecisi.test.js` | 0.2.0 veritabanı her commit'te |

**Yük testinin bulduğu hata:** 500 kullanıcıda bellek 467 MB'a çıktı (konteyner sınırı 320 MB: Docker süreci öldürürdü).
JS yığını küçüktü (5-15 MB), bellek *yerel* taraftaydı. Ayıklama: alan açmayı ayrı süreçte taklit et → veritabanına yazmak
+8 MB, örnek geçmiş üretmek +268 MB → üreticinin çağırdığı `istanbulGunu()` her çağrıda `new Intl.DateTimeFormat(…, {timeZone})`
kuruyordu. ICU nesnesi yerel bellektedir; çöp toplayıcı sonunda serbest bırakır ama parçalanan bellek işletim sistemine dönmez.
Türkiye 2016'dan beri sabit UTC+3: `new Date(t + 3h).toISOString().slice(0, 10)`; 2020-2030 arası her 97 dakikada Intl ile aynı.
151 MB. `tests/zaman.test.js` sunucu/çekirdek kodunda çağrı başına `Intl` kurulmasını yasaklar (modül düzeyinde bir kez serbest).
Aynı kod Arıza Defteri'nde de vardı.

**Ders:** Birim, API ve tarayıcı duman testleri yeşildi; bu hataları ancak *aynı anda çok kullanıcı* buldu. Hatalar
"yavaşlık" olarak değil, *nadir* 500 ve *yavaş büyüyen* bellek olarak göründü: tek kullanıcıyla hiç tekrar etmezler.

**Burada bir test daha yapalım:** yük testi **demo kipinde** yapıldı (her sanal kullanıcı ayrı deneme alanı = en kötü bellek durumu).
Kurum kipinde (tek veritabanı, girişli oturumlar, eşzamanlı yazma) ölçülmedi: SQLite'ın tek yazar kilidi orada belirleyici olur.
Pilot verisiyle `DEMO_MODE=false` + oturum açan senaryoyla bir tur önerilir.
**Şöyle daha iyi olur:** web kancası kuyruğu bellekte; sunucu yeniden başlarsa bekleyen olay kaybolur. Kurum kayıp kabul etmiyorsa
veritabanında "giden kutusu" (outbox) tablosu + yeniden deneme. OIDC şu an sahte ve sertifikalı sağlayıcıyla denendi; gerçek Entra/Keycloak
ile CI testi (Docker'da Keycloak) bir sonraki adım.

**Mülakatta sorulabilir:**
- Bellek sızıntısı JS yığınında değilse nerede aranır? (yerel: ICU, SQLite, Buffer; `process.memoryUsage()` rss vs heapUsed, ikiye bölerek ayıklama)
- Neden Intl yerine sabit +3 saat? Riskleri? (Türkiye yaz saati uygulamıyor; uygularsa tek fonksiyon değişir, test Intl ile karşılaştırır)
- OIDC neden Nabız'da yok? (kullanıcı kitlesi: kurumsal hesabı olmayan operatörler)

### Yük altında kullanıcı gibi deneyen ajanın bulguları (4 Aralık 2026)

Ortak gece yük testine eklenen ajan (`ysfdurak.com/sablonlar/kurum-paketi/yuk/ajan.py`) 1000 kullanıcı yükteyken projeyi rollerle gezdi.

**Bağlantı kopunca ham "Failed to fetch" (orta).** `fetch` yalnız ağ düzeyinde düşer ve tarayıcının İngilizce iletisini taşır
(Chrome "Failed to fetch", Safari "Load failed"); kod bunu `e.message` ile olduğu gibi gösteriyordu. *Çözüm:* `api()` ağ hatasını yakalar,
okuma için "Sunucuya ulaşılamıyor…", kayıt için "Bağlantı yok, kaydedilmedi. Bağlantı gelince tekrar dene; yazdıkların silinmedi." iletisiyle düşer.
Bağlantısız kontrol kuyruğu `agHatasi` ile `durum === 0`'ı zaten tanıyordu; yeni hata `durum=0` taşıdığı için kuyruk aynen çalışıyor (yerelde denendi: "1 kontrol telefonda bekliyor").

**Kalıcı hata bildirimi.** Duruş ve etiket ekranında bağlantı yokken "Kaydet" düşünce Türkçe ileti çıkıyordu ama 4 sn'de kayboluyor, form
hiçbir şey olmamış gibi duruyordu; raf arasında telefonu cebine koyan operatör bunu kaçırır ve kaydettiğini sanar. Artık `bildir(…, 'hata')`
kullanıcı dokunana (✕) ya da ekran değişene kadar kalır (`role="alert"`); bilgi ve uyarı yine 4 sn.

> **Öğretici not:** Bağlantısız kuyruğu olan bir uygulamada hata iletisini değiştirirken hatanın *türünü* koru. Kuyruk "bu ağ hatası mı?" diye
> `instanceof TypeError` ya da `durum === 0` ile bakıyorsa ve yeni hata bu işareti taşımıyorsa kayıt telefonda saklanmak yerine kaybolur.

Doğrulama: ajan (5 persona) yerelde 0 bulgu; `npm test` geçti.

## 8c. İngilizce sürüm: anahtar tabanlı çeviri (Aralık 2026)

Her arayüz metni `__('Türkçe metin', [değer])`; İngilizcesi `web/i18n-en.js`. Önceki DOM çevirmeni çoğulu ve cümle
bütünlüğünü çözemiyordu; gerekçe ve araçlar ysfdurak.com `araclar/i18n/README.md`.

| Metin | Nasıl |
|---|---|
| Arayüz, sunucu okuma yanıtı | `__()`; sunucuda istek dili `AsyncLocalStorage` (`server/i18n.js`) |
| Kontrol, etiket (yazma) | Türkçe saklanır; hata ve sonuç iletisi ekranda `__d()` |
| Arıza Defteri ana verisi, Nabız Analiz cümleleri | başka servisin metni: `i18n.json` `harici_json`/`harici_metin`; katalogda karşılığı zorunlu (denetleyici), ekranda `__d()` |
| Ad listesi ("forklift, konveyör hattı ve sorter") | `Intl.ListFormat`: bağlaç dile göre ("and") |
| Yüzde | Türkçede `%36`, İngilizcede `36%` |

**Tuzak:** Küçük harfe çevrilmiş ad (`ad.toLocaleLowerCase('tr-TR')`) katalogdaki büyük harfli anahtarla eşleşmez:
önce `__d()`, sonra küçült. **Mülakat:** "Başka bir servisin ürettiği Türkçe cümleyi nasıl çevirdiniz?" → Kataloğa
`harici_metin` olarak girer; denetleyici karşılığını zorunlu tutar, gösterimde katalog deseni ("{0} Öneri üst sınırda…")
değişkenli kısmı da çevirir. Daha iyisi: Nabız Analiz de `X-Dil` başlığını okuyup kendi cümlesini İngilizce üretsin.

## 8d. Çok gözlü tarama: parçaların arasındaki hatalar (17 Aralık 2026)

İki incelemeci uygulamayı mühendislik yöneticisi, operatör, teknisyen ve yönetici gözüyle gezdi. 59 test yeşilken bulunan ciddi hataların ortak yanı:
her parça kendi başına doğruydu, aynı soruya iki yerde iki ayrı cevap veriliyordu.

| Ne görünüyordu | İçeride ne oluyordu | Karar |
| --- | --- | --- |
| 30 gün uyumu %20, 7 gün %87 | Kayıt 7 günlük, payda 30 gün | Payda ilk kontrol gününden başlar (`kayitliDonem`); 7 adım ekranı da aynı fonksiyonu kullanır |
| "4 ekipman duruyor" (3 ekipman) | Etiket sayılıyordu; süren duruş kaydı hiç sayılmıyordu | Tek tanım: `duranlar()` (duruş etiketi, süren duruş, etiketsiz emniyet sorunu). Liste, kart, kontrol sonucu ve Özet bunu okur |
| Emniyet sorunu işaretli ekipman "vardiyaya hazır" | Sorun yalnız etiket açılınca iz bırakıyordu; sonraki kontrol üstünü örtüyordu | `etiketsizSorunlar()`: emniyet maddesi 7 gün izlenir; etiketle ya da teknisyen/mühendislik yöneticisinin "Tamam"ıyla kalkar |
| Kaydedilen duruş OEE'yi değiştirmiyor | Deneme alanının kaydı Arıza Defteri'ne gitmez, Kayıp yalnız oradan okuyordu | `durusEkle()`: gönderilmeyen alanın bitmiş duruşları vardiya satırlarına eklenir. Gönderilen alanda (kurum) eklenmez, çift sayılmaz |
| "En büyük kayıp hız" ve "Hız düşüklüğü 0 dk" yan yana | Biri orandan, öbürü kayıt süresinden geliyordu | Hız ve kalite kaybının süresi OEE'den alınır; duruş kayıpları ayrı listelenir ve karttaki saatle tutar |
| A × P × K, OEE'yi vermiyor | Depo toplamında kalite adetle (koli + palet), OEE ideal süreyle ağırlıklıydı | Kalite de ideal süreyle ağırlıklı; tek tipte sonuç değişmez |
| `Tip;Kod;Madde` sütunlu dosya emniyet işaretini, rengi ve arıza türünü sessizce siliyor | Olmayan sütun boş hücre, boş hücre "hayır" sayılıyordu | Söylenmeyen alan var olan değeri değiştirmez; boş Emniyet hücresi önizlemede adıyla gösterilir ve onay ister |
| Geciken etikete yeni tarih verilince gecikme siliniyor | Hedef sütununun üzerine yazılıyordu | `hedef_iz` tablosu: eski ve yeni hedef, kişi, zaman |

> **Öğretici not:** "Ekipman duruyor mu?" gibi bir soru birden çok ekranda soruluyorsa cevabı tek bir fonksiyon versin. Ekranlar kendi
> sorgusunu yazınca her biri ayrı ayrı doğru testten geçer ama yan yana durunca çelişir. Bunu birim testi değil, iki ekranı karşılaştıran
> test yakalar (`tests/ekran/ekran.json` → `esit`).

Yarım kalan kontrol ve form bu sekmede saklanır (`taslak`, sessionStorage, en çok 2 saat; kontrol 30 dakika): yenileme, dil ve kişi değişimi
ekranı yeniden çizdiği için yazılan siliniyordu. Aynı yerde bir yarış da bulundu: yavaş gelen eski ekranın yanıtı, sonradan açılan formun
üstüne çiziliyordu (`yonlendir.no`).

**Bilinen sınır:** Arıza Defteri'ne gönderilen duruş Pareto'ya ve 6 büyük kayba girer, ama OEE oranları Arıza Defteri'nin vardiya üretim
satırlarından gelir; elle girilen kayıt o satırları değiştirmez. Duruş formu bunu yazar.

## 8e. Kuruma hazırlık ve büyük liste (0.4.0, 0.4.1 ve 0.5.0, 24 Aralık 2026)

**Sorun.** Demoda her şey yerindeydi: 18 ekipman, hazır türler, dolu geçmiş. Kurum boş başlar, kendi kodlarını kullanır ve
yüzlerce etiketi olur. Denetim bu üç durumu ayrı ayrı oynadı.

| Ne oluyordu | Şimdi |
| --- | --- |
| Kart ve QR yalnız `FL-01` biçimini açıyordu | `FL-003`, `FRK-12` gibi kodlar da açılır |
| Hazır kontrol listesinin arıza türü (`FL-FRN`) kurumda yoksa fren arızası deftere düşmüyordu | Tür sorulur; yine de seçilmediyse etiket açılır, türü sonra bakım ekibi seçer |
| Bildirim 6 denemede bırakılıyordu | Cevap gelene kadar denenir |
| Çözüm reddedilip yeniden kapatılınca kapatma eski arıza kaydına gidiyordu | Kapatma, kendisinden önceki son bildirimin açtığı kayda gider |
| Reddedilen onarım ikinci arıza açıyordu; onay sabaha kalınca 8 saat duruş kayboluyordu (0.5.0) | Aynı kayıt yeniden açılır (`ariza_yeniden_ac`). Eski Arıza Defteri'nde yeni kayıt onarımın kapandığı saatten başlar: arıza iki görünür, duruş yine tamdır |
| Kurum Arıza Defteri adresi yazmadan kurunca hayali 18 ekipman ve 23 kişi geliyordu (0.5.0) | Sunucu açılmaz, nedenini kayda yazar. Kendi listesi olmayan uygulama "isteğe bağlı" denen kaynağa aslında bağımlıdır |
| Planlı bakım girilemiyordu, bakım takvimi hiç başlamıyordu | Teknisyen ekipman kartından "Planlı bakım yapıldı" der |
| Üç uygulama ayrı ayrı kurulup elle bağlanıyordu | `kurulum/bakim-seti/kur.sh` üçünü kurar ve bağlantıyı dener |
| Hiç bakım kaydı yokken "Takvime göre geciken bakım yok" yazıyordu (0.4.1) | "Bakımların gecikip gecikmediği bilinmiyor" ve ilk bakımın nereden girileceği |
| Etiket listesi, Excel çıktısı 200 satırda sessizce kesiliyordu (0.4.1) | "200 / 432 etiket gösteriliyor", "Devamını göster"; Excel'de bütün satırlar |
| 0.4.1 düzeltmesi özet ve Excel için sınırı kaldırmamış, 2.000'den 20.000'e çekmişti: 20.001. etikette özetin dönem sayısı, kapanma süresi ve Excel çıktısı yine sessizce eksikti (27 Aralık 2026, 0.6.0) | Özetin sayı ve ortalaması veritabanında hesaplanır (`etiketDonemOzeti`: COUNT, AVG); Excel çıktısı, açık etiket, duruş ve kontrol okumaları sınırsız (`limit: null`). Ders: sınırı büyütmek düzeltme değildir; özet listeden değil veritabanından sayılır |
| Sınır kalkınca Excel çıktısı bütün etiketleri bellekte kurdu: 320 MB'lık kapta 100.000 etikette sunucu düşüyordu (27 Aralık 2026, ikinci tur, 0.6.0) | Önce yalnız kimlikler okunur, satırlar 500'lük sayfalarla akışa yazılır; olgunluk veritabanında gruplanarak sayılır. Tepe bellek kap ayarıyla ölçülür |
| Kontrol listesi Excel'den, düzenleyiciden ya da hazır listeye dönüşle değişince listede olmayan maddeler sormadan pasif oluyordu; kodsuz satır var olan maddeyi ikinci kez açıyordu (27 Aralık 2026, 0.6.0) | Üç yol da tek kapıdan geçer (`kapatmaKapisi`): kapanacaklar tek tek gösterilir, yalnız onaylanan kapanır. Kodsuz ya da kodu değişmiş satır aynı metinli maddeye eşlenir. Sonda boş hücresi yazılmamış satır alınır ve sayısı söylenir; bozuk satır yalnız kendisini ve kapatma adımını durdurur |

**Sessizce kesilen liste neden tehlikeli?** Ekran 200 satır gösterip "200 etiket" yazınca kullanıcı bunun hepsi olduğunu
sanır. Ders: bir sınır koyan sorgu, sınıra çarptığını da söylemeli. Sunucu artık üç şey döndürür:

```js
const etiketler = store.etiketler(kum, { ...suzgec, limit, atla }).map(etiketGorunumu);
const toplam = store.etiketSayisi(kum, suzgec);          // aynı süzgeç, aynı koşul (etiketKosulu)
return { toplam, devamiVar: atla + etiketler.length < toplam, etiketler };
```

- Liste ve sayım **aynı koşul fonksiyonunu** kullanır; ayrı yazılsalardı biri değişince "200 / 432" tutmazdı.
- `atla` ile devam istenirken araya yeni etiket açılırsa sıra bir kayar ve aynı satır ikinci kez gelir; ekran kimliğe bakıp onu atar.
- Aynı hata iki yerde daha vardı: Excel çıktısı ekran listesini kullandığı için o da 200 satırdı; dönem hesabı 5.000 kontrolde
  kesiliyordu. 100 ekipman, 3 vardiya, 30 gün 9.000 kontrol eder: uyum olduğundan düşük görünürdü.

**"Yok" ile "bilinmiyor" farklı cümlelerdir.** Bakım kaydı olmayan ekipmanda gecikme hesaplanamaz. "Geciken yok" cümlesi
yalnız bakım tarihi bilinen ekipman için kurulur; bir kısmı biliniyorsa "Bakım tarihi bilinen 5 ekipmanda geciken yok" yazar.

**Kendini sına:** Kurumda `etiketleri_listele` MCP aracı 20 etiket döndürdü. Claude "20 etiketiniz var" derse neden yanılır?
(Yanıtta `toplam` ve `kesildi` vardır; sayı `toplam`dır.)

## 8f. Kip açıkça yazılır: varsayılan yok (26 Aralık 2026)

**Sorun.** Nabız iki kipte çalışır: demo (giriş yok, her ziyaretçiye örnek geçmişli deneme alanı) ve kurum (kişi kodu ve PIN ile giriş, gerçek kayıt). Hangisinde açılacağını `MOD` söyler. Kod "`kurum` yazmıyorsa demo" diyordu. Kurum kiti `kurum` yazdığı için kitle kurulan yerde sorun yoktu; ama depoyu elle kuran biri ayarı unutursa uygulama **girişsiz** açılır, üstelik kurum alanı her gün örnek geçmişle baştan yazılırdı (15 Aralık 2026’da kurum kiti tam bu yoldan demo açmıştı). Hata vermediği için de fark edilmezdi.

**Karar.** Varsayılan kaldırıldı. `MOD` `demo` ya da `kurum` değilse sunucu başlamaz ve ne yazılacağını söyler.

| Seçenek | Ayar unutulursa | Neden seçilmedi / seçildi |
| --- | --- | --- |
| Varsayılan demo (eski) | Girişsiz açılır, gerçek kayıt her gün örnek veriyle ezilir | Sessiz ve güvensiz |
| Varsayılan kurum | Kurum kipinde açılmaya çalışır; `ARIZA_DEFTERI_URL` yoksa durur | Depoyu deneyen meraklı da "kurum" hatası görür, nedenini anlamaz |
| **Varsayılan yok (seçilen)** | Başlamaz, iki seçeneği de söyler | Hata o gün düzeltilir; hangi kipin istendiği hiç tahmin edilmez |

**Bedeli ve karşılığı.** `npm start` artık tek başına açılmaz. Depoyu indirip deneyen kişi için `npm run demo` eklendi (`node server/index.js --demo`). Bayrak yalnız `MOD` hiç yazılmamışsa `demo` sayar; yazılı bir değeri ezmez. Ortam değişkeni yerine bayrak seçildi çünkü `MOD=demo npm start` yazımı Windows komut satırında çalışmaz.

**Portföy sunucusu nasıl etkilenmedi.** Sunucudaki ayar dosyası (`.env`) elle tutulur ve güncelleme onu değiştirmez. Kip bu yüzden `deploy/docker-compose.ortak.yml` içine yazıldı. Docker Compose'ta `environment:` altındaki değer `env_file:` ile gelen değerin **üstüne geçer**; yani `.env` ne derse desin portföy sunucusu demo açılır ve bu satır kodla aynı commit'te gelir. Kurum kiti bu dosyadaki ortam ayarlarını almaz, kendi `.env`'i `MOD=kurum` yazar.

**Nerede.** `server/config.js` (denetim), `server/index.js` (`--demo`), `deploy/docker-compose.ortak.yml`, `package.json` (`demo`, `start:dev`), iş akışlarında Nabız’ı ve Arıza Defteri’ni başlatan satırlar (Arıza Defteri aynı kuralla `SENTETIK` ister).

**Test.** `tests/kip.test.js`: kip yokken ve tanınmayan değerlerde hata; sunucu gerçekten çıkış kodu 1 ile duruyor; dağıtım dosyası, demo komutu ve iş akışları kipi yazıyor. Denetim silinince test kırmızı oluyor (denendi).

- 🧪 **Burada bir test daha yapalım:** sunucuda güncelleme kurulduktan sonra `docker exec nabiz printenv MOD` → `demo`. `.env`'de satır hiç olmasa da böyle çıkmalı.
- 💡 **Şöyle daha iyi olur:** yeni bir kip ya da "kapalıysa güvensiz" bir ayar eklenirken aynı soru sorulur: ayar unutulursa ne olur? Cevap "sessizce açık kalır" ise varsayılan konmaz.

## 8g. Telefonda açılış: sırayla inen betikler (1 Ocak 2027)

**Sorun.** Telefonda, yavaş ağda ilk boyama ve ilk ekran geç geliyordu. Yerel Lighthouse ölçümü (gerçek kısıtlama, `--throttling-method=devtools`) Türkçede LCP 3,7 sn, İngilizcede 4,8 sn buldu; ilk boyama 3,5 ve 4,4 sn. Aynı sorun aynı gün Zimmet'te 5,1 sn olarak bulunmuştu.

**Kök neden.** `<head>`'deki `i18n.js`, `ortak-arayuz.js`, `ortak-zaman.js`, `saat-dilimi.js` ve İngilizcede katalog (`i18n-en.js`) engelleyen betikti. Sayfadaki `<meta http-equiv="Content-Security-Policy">` Chrome'un önden tarayıcısını (preload scanner) kapatır: her betik bir öncekinin çalışması bitince istenir, her biri bir gidiş-dönüş (yavaş 4G'de ~580 ms). İsteklerin başlama anları bunu gösteriyordu: üç ortak çatı dosyası 1,4 / 2,0 / 2,6 sn'de, İngilizcede katalogdan sonra 2,3 / 2,9 / 3,5 sn'de. `app.js`, `i18n.js` ve stilin 21 Aralık'ta eklenen ön yüklemesi bu üçünü kapsamıyordu.

**Karar.** Adaylar ölçüldü (iki ölçüm ortalaması, yerelde):

| Deneme | LCP TR | İlk boyama TR | LCP EN | İlk boyama EN |
| --- | --- | --- | --- | --- |
| Önceki hâli | 3661 ms | 3472 ms | 4808 ms | 4364 ms |
| Öteki betikler `defer`, katalog `defer` (**seçilen**) | 2259 ms | 1489 ms | 2636 ms | 1598 ms |
| Seçilene ek üç ortak dosyaya `<link rel="preload">` | 2863 ms | 2164 ms | 3070 ms | 2054 ms |
| Seçilen, var olan ön yüklemeler de çıkınca | 3153 ms | 2217 ms | 3015 ms | 2163 ms |

CSP meta satırı bilerek duruyor (dosya başka yerden sunulursa korur). `web/i18n-yukle.js` `<head>`'de engelleyen tek betik: kataloğu yalnız İngilizce açılışta `defer` ile yazar (etiket `i18n.js` ve `app.js`'ten önce geldiği için onlardan önce çalışır) ve `/v1/baslangic`'i erken istemeye devam eder. Defer betikler ilk boyamadan sonra çalıştığı için İngilizce açılışta `index.html`'deki hazır metinler gövde ayrıştırılınca küçük bir sözlükle (`ACILIS_EN`) çevrilir; dil düğmesi de "Türkçe" olur. İlk karede metnin İngilizce olduğu Playwright ile `requestAnimationFrame` içinde okunarak denendi. Var olan üç ön yükleme kaldı: çıkınca stil, engelleyen yükleyiciyi bekliyor ve ilk boyama geç kalıyor.

**Test.** `tests/acilis.test.js`: `<head>`'de engelleyen tek betik `i18n-yukle.js` ve sırası; katalog sayfada doğrudan istenmez, yükleyici onu `defer` ile yazar; sözlük `index.html`'deki her hazır metni kapsar ve katalogla aynıdır. Eski sayfada üç test de kırmızı (denendi).

- 💡 **Şöyle daha iyi olur:** `<head>`'e yeni bir betik eklenirken `defer` yazılır. Engelleyen betik ancak ilk boyamadan önce çalışması gerekiyorsa eklenir ve nedeni yanına yazılır. `index.html`'e yeni hazır metin (`data-i18n`) eklenince `ACILIS_EN`'e de girer (test söyler).

## 9. Mülakat soruları

1. **Neden kontrol listesi bu kadar kısa?** Personel işten çekilemiyor. 2 dakikayı geçen form doldurulmaz ya da ezbere "tamam" basılır. Az ama gözle görülebilen maddeler seçtim.
2. **Beyaz ve kırmızı etiket farkı ne, neden önemli?** Beyazı operatör kendisi giderir; TPM'in amacı operatörü ekipmanının sahibi yapmak. Kırmızı bakım ekibine gider. Böylece bakım ekibinin kuyruğu yalnız gerçek işlerden oluşur.
3. **İlk sürümde kırmızı etiket Pusula'ya da gidiyordu, neden çıkardın?** Aynı arıza iki sistemde açılıp iki sistemde kapanıyordu; çift kayıttı. Arızanın tek kaynağı Arıza Defteri. Asıl ihtiyaç "kimde, ne zamana?" sorusuydu, onu etikete sorumlu ve hedef tarih ekleyerek Nabız'ın içinde çözdüm. Kurulumdan bir hizmet hesabı, bir anahtar ve bir hata noktası da gitti.
4. **Arıza Defteri kapalıysa ne olur?** Etiket yine açılır. Gönderim kuyrukta bekler; 1-5-15-60 dakika arayla, sonra saatte bir, cevap gelene kadar denenir. Yalnız Arıza Defteri'nin reddettiği kayıt (4xx) "hata" kalır ve etiket sayfasında görünür. Önceden 6 denemede bırakıyordu: 2 saat 20 dakikalık kesintide bütün arızalar kayboluyordu.
5. **Demo ziyaretçisi gerçek Arıza Defteri'ni nasıl kirletmiyor?** Her ziyaretçinin kendi alanı var. Gönderimler yalnız `ana` alanından gider. Ziyaretçi gidecek içeriği görür ama gönderim yapılmaz. Test bunu denetliyor.
6. **Fotoğraf yüklemesi nasıl güvenli?** Telefonda küçültülüp JPEG'e çevriliyor. Sunucu başlık ve son baytlara bakıyor, 1,5 MB sınırını okurken sayıyor, yalnız `image/jpeg` kabul ediyor. Okurken `default-src 'none'` CSP veriyor. Deneme alanları için günlük toplam fotoğraf sınırı da var (disk).
7. **Kontrol uyumu nasıl hesaplanıyor?** Ekipmanın çalıştığı ve başlamış her vardiya bir beklentidir. Aynı vardiyada iki kontrol bir sayılır. Sorter gece çalışmadığı için gece beklenmez.
8. **Ekipman listesi nereden geliyor?** Arıza Defteri'nden. Ulaşılamazsa son okunan liste, o da yoksa depodaki kopya kullanılır. Nabız hiçbir durumda listesiz kalmaz.
9. **En büyük eksik?** Gerçek bir depoda pilot. Kurallar sahadan geldi ama veri sentetik; uyum oranı ve kontrol süresi gerçek vardiyada ölçülmedi. Kişiye özel giriş V1'in dışındaydı, 1 Aralık 2026'da eklendi.
10. **Bir şeyi yeniden yapsan?** Entegrasyonu baştan "hangi sistem hangi sorunun tek kaynağı?" sorusuyla tasarlardım. Pusula bağlantısını kurup sonra çıkarmam bu soruyu geç sormamdandı.
11. **OEE'yi nasıl topladın?** Oranların ortalamasını almadım. Planlı süre, duruş, ideal süre ve iyi iş toplanıp oran sonra hesaplandı, böylece uzun vardiya kısa vardiyadan ağır basar. Test, iki vardiyalı örnekte basit ortalamanın farklı çıktığını gösteriyor.
12. **Depo OEE'si %75, iyi mi?** Dünya sınıfı %85 kabul edilir ama bu üretim hatları için. Depoda asıl kayıp hızdır (bekleme, yol, arama). Kullanılabilirlik %97 iyi, yani önce akış ve iş dağıtımı iyileştirilmeli, bakım değil.
13. **A3 neden kural tabanlı?** Her öneri veriden ve kuraldan çıkıyor ve nedeni gösterilebiliyor. Yapay zekâ önerisi denetlenemezdi. Kök nedeni ekip bulur, araç ekibi doğru yere yönlendirir.
14. **Etiketin hedef tarihi neden kuralla geliyor?** Operatörden her seferinde tarih istemek formu uzatır ve çoğu boş geçer. Kural (duran ekipman 1, kırmızı 3, beyaz 7 gün) makul bir varsayılan verir; mühendislik yöneticisi gerekirse değiştirir. Hedef günü içinde kapanan gecikmiş sayılmaz.
15. **Sabah özeti neden sorun yokken gitmiyor?** Her sabah "sorun yok" gelen bildirim kısa sürede okunmaz olur; asıl sorun olduğunda da bakılmaz. Bildirim yalnız müdahale gerektiğinde gider. Durumu merak eden Özet ekranındaki önizlemeye bakar.
16. **Bakımı sayaca bağlamayı neden önermedin?** Hesapladım: bu depoda kullanım ±%20 oynuyor, sayacın kazancı %2'den az. Asıl kazanç aralığı kısaltmak. Sayaç, kullanımı çok oynayan ekipmanda (yedek, sezonluk) değer; ekranda sayaç yine görünüyor çünkü planlamacı için bilgi.
17. **7 adımı neden yüzdeyle değil adımla gösterdin?** TPM'de adım sıralıdır; 2. adımı geçmeden 4. adımın yüzdesi anlamsız. Her adımın ölçütü kayıttan, beyandan değil. 5-7'yi ölçemediğimi açıkça yazdım.

Ek soru (kıyas): **Bağlantı koparsa ne olur?** Kontrol telefonda saklanır ve bağlantı gelince gönderilir. Aynı
kontrolün iki kez yazılmasını istemci kimliği engeller; saat, sunucuya ulaştığı an değil telefonda bitirildiği andır.
Uygulamanın kendisi çevrimdışı açılmaz; bu bilinçli bir sınır (service worker önbelleği sürüm karmaşası getirir).

- **Bir ayarın varsayılanını neden kaldırdınız?** Kip ayarı (`MOD`) unutulunca uygulama girişsiz açılıyordu ve hata vermiyordu. "Güvenli varsayılan" (kurum) da yanlış kipte açılmaya çalışıp anlaşılmaz bir hata verirdi. Varsayılanı kaldırınca unutulan ayar o gün, ne yazılacağını söyleyen bir iletiyle ortaya çıkıyor; ilk kez deneyen için de `npm run demo` var (8f).

## 10. Kendini test et

- Ziyaretçi "çalışamıyor" işaretli kırmızı etiket açtı: Arıza Defteri'nde kayıt açılır mı?
- Operatör kendi açtığı kırmızı etiketi kapatabilir mi?
- Arıza Defteri 2 saat kapalı kaldı: o arada açılan "çalışamıyor" etiketlerine ne olur?
- Hedefi 24.11 olan etiket 24.11 akşamı hâlâ açık: gecikmiş mi?
- Mühendislik yöneticisi Elif Yıldırım bir kırmızı etiketin sorumlusu olabilir mi?
- Sorter için gece vardiyasında kontrol yapılmadı: uyum düşer mi?
- Bir ziyaretçi 1 MB'lık SVG dosyasını `image/jpeg` diye gönderirse?

Cevaplar (önce kendin dene): Hayır, benzetim olarak saklanır · Hayır, 403; beyazı kapatabilir · Kuyrukta bekler, Arıza Defteri açılınca gönderilir (cevap gelene kadar, en çok 60 dk arayla) · Hayır, 25.11'de gecikmiş olur · Hayır, kırmızının sorumlusu teknisyen olur; mühendislik yöneticisi atar · Hayır, sorter gece çalışmaz, beklenmez · 415: ilk baytlar JPEG değil.

## 11. Elle yapılacak alıştırma

**Değişiklik (15 dakika):** Streç makinesi listesine yeni bir madde ekle: `{ kod: 'kesici', metin: 'Film kesici bıçağı keskin, koruması yerinde', renk: 'kirmizi', tur: 'ST-AYR' }`. Ardından:

1. `npm test`: `kurallar.test.js` yeni maddenin türünü denetler.
2. `npm run start:dev`, ST-01 kartından kontrolü başlat: 5 madde görmelisin.
3. Yanlış bir tür yaz (`ST-XXX`) ve testin yakaladığını gör.

**5 dakikalık demo:**
1. QR sayfasını göster, telefonla birini okut: kart açılır.
2. Kontrolü başlat, "hepsini tamam" de, bir maddeyi "sorun var" yap, kaydet: süreyi göster.
3. Kırmızı etiket aç, fotoğraf ekle, "çalışamıyor" işaretle. Etiket sayfasında Arıza Defteri gönderimini göster (demoda "gidecek içerik").
4. Kişiyi operatörden teknisyene değiştir, kendini sorumlu ata, etiketi kapat: kapatma gönderimi eklenir.
5. Özet: bugünkü uyum, geciken etiketler, sorumlu başına iş (sorter işleri Murat Kaya'da), en sık sorunlu maddeler (RT-03 hidrolik).
   "Neden Pusula'ya gitmiyor?" sorusu gelirse bölüm 3'teki karar.
6. Claude'a MCP ile "bu vardiya hangi ekipmanın kontrolü eksik?" diye sor.

## 12. Değişiklik günlüğü

| Tarih | Değişiklik |
| --- | --- |
| Yayınlanmadı | Etikette ve kontrol listesinde yalnız değişen alan gönderilir: ekran iki sekmede ya da iki yöneticide açıkken ikinci kayıt, ötekinin yaptığı atamayı ve düzelttiği madde metnini, rengini, türünü geri almaz. |
| Yayınlanmadı | Kayıp: Pareto'da 10 türden fazlası "Diğer n tür" satırıyla, toplam süre ve kayıt sayısıyla söylenir. |
| Yayınlanmadı | Ekipman OEE: gece yarısını aşan akşam vardiyasında son günün 00:30'daki arızası listede de görünür (duruşta vardı). Planlı bakım sırasında yazılan arıza, Arıza Defteri'nin duruş hesabı gibi, listeye dakika yazmaz. Bu iki kuralın kartla eşleşmesi için önce Arıza Defteri güncellenir. |
| Yayınlanmadı | Yalnız görünmez karakterden (ör. yapıştırılan sıfır genişlikli boşluk) oluşan açıklama, not ya da madde boş sayılır. |
| Yayınlanmadı | Kişi girişinde pasife alınan, ayrılan ya da listeden çıkan kişinin açık oturumu silinir; yeniden etkinleşince PIN'iyle yeniden girer. Kişi istek yapmasa da liste yenilenirken (5 dakikada bir) kapanır. Ortak girişte mühendislik yöneticisinin PIN doğrulaması da kişi pasife alınınca ya da PIN'i yenilenince düşer (`tests/pasif-oturum.test.js`). |
| 2027-01-01 | Yayınlanmadı: telefonda açılış (yerel Lighthouse, gerçek kısıtlama) TR LCP 3,7 → 2,3 sn, EN 4,8 → 2,6 sn: `<head>`'deki betikler `defer`, İngilizce katalog `defer` ile yalnız İngilizcede, hazır metinler ilk boyamadan önce çevrilir (`web/i18n-yukle.js`, bkz. 8g). `tests/acilis.test.js` |
| Yayınlanmadı | Araya ağın giriş ya da vekil sayfası girip 200 dönünce telefonda bekleyen kontrol ve etiket "gönderildi" denip silinmez, duruş "kaydedildi" görünmez: JSON olmayan yanıt ağ hatası sayılır (`tests/tarayici/ara_sayfa_test.py`). |
| 2027-01-01 | Ekipman OEE'de vardiya seçilince önceki vardiyada başlayan arıza da listelenir: bir kez, başladığı vardiyada sayılır; dakikası sürdüğü vardiyalara payı kadar yazılır (`tests/oee-vardiya.test.js`). Örnek üretim verisi duruşu başladığı vardiyaya yazıyordu; Arıza Defteri'nin örnek veri sürümü 8 ile demoda da iki sayı tutar; yalnız üst üste binen iki kayıtta kart süreyi bir kez, liste iki kez sayar. |
| 2026-12-28 | 0.6.0: kurumun saat dilimi ayarlanır: `NABIZ_SAAT_DILIMI` (ör. `Europe/London`; boşsa Türkiye), bakım setinde üç uygulama için tek `SAAT_DILIMI`; tanınmayan ad yazılırsa sunucu başlamaz. Nabız Analiz 0.2.0 ve sonrası gerekir: 0.1.1 bu ayarı tanımaz (bkz. `DURUM.md`). Özet, sabah özeti, olgunluk ve `etiketler.csv` bütün kayıttan hesaplanır (sessiz 20.000 sınırı kalktı), dosya akışla yazılır. Bilinçli sınırlar: etiket ekranı 200'er, MCP 200, OEE kayıt listesi 50; toplam hep söylenir. Kontrol listesi Excel'den, düzenleyiciden ya da hazır listeye dönüşle değişince kapanacak maddeler ve kaybolacak emniyet işareti sorulur; dosyada olmayan sütun kayıtlı değeri silmez. 0.5.2 veritabanı ek adım olmadan açılır, kayıt değişmez. Arıza Defteri 0.9.0 önce yayımlanır. |
| 2026-12-26 | 0.5.2: kip açıkça yazılır: `MOD` yoksa sunucu başlamaz (varsayılan demo kaldırıldı); `npm run demo`; portföy sunucusunun kipi dağıtım dosyasında (bkz. 8f). |
| 2026-12-25 | 0.5.1: ortak girişli kurumda PIN'siz mühendislik yöneticisinin Özet'i 403 almaz: özet kırılımsız ve `sefPin: true` ile gelir, PIN kutusu çıkar (kırılım yine PIN'le). PIN ve iz ekranı yetkisiz kişide istek atmaz. Rol × ekran okuma testi (`tests/yuk/rol_ekran.py`, `tests/yuk/ekranlar.json`) her PR'da demo ve kurumda her rolle her ekranı açar; Senaryo duman testinin girişi de denetleyen sürüm 3'ü ortak şablon birleşince kopyalanır. |
| 2026-12-24 | 0.5.0: Arıza Defteri ya da Nabız Analiz kapalıyken İngilizce ekranda Türkçe hata iletisi çıkmaz (`server/entegrasyon.js`). |
| 2026-12-24 | 0.5.0: Arayüz dosyaları (HTML, betik, stil) sunucudan sıkıştırılmış gider (276 → 77 KB) ve değişmediyse yeniden inmez (ETag, 304); kurumun ters vekilinde sıkıştırma kapalı olsa da telefonda ilk açılış uzamaz. API yanıtları bilerek sıkıştırılmaz (`server/statik.js`, `tests/statik.test.js`). |
| 2026-12-24 | DIY-02 türdeşi: istek ve giriş sınırı IPv6'da adres değil /64 bloğu başına sayılır; tek bağlantı adres değiştirerek sınırı aşamaz (`server/gercek-ip.js` → `sinirAnahtari`, `tests/gercek-ip.test.js`). |
| 2026-12-24 | 0.5.0: ret aynı arıza kaydını yeniden açar (NB-07), kurumda `ARIZA_DEFTERI_URL` zorunlu (NB-08), 48 px dokunma hedefleri (NB-11); bkz. 8e |
| 2026-12-24 | 0.4.1: kesilen etiket listesi toplamını söyler ve devamı gelir, Excel bütün satırlar, bakım kaydı yokken "bilinmiyor", MCP talimatı kurumda kurgusal şirketi anlatmaz; bkz. 8e |
| 2026-12-24 | Nabız Analiz'in yeni uzatma gerekçesi (kaç katı, kademeli geçiş, emniyet notu) İngilizcede de tam çevrilir. |
| 2026-12-24 | 0.4.0 kuruma hazırlık ve bakım seti; bkz. 8e |
| 2026-12-22 | Ortak çatının tarih, arayüz ve MCP parçaları bağlandı. Odaktaki sayı alanı tekerlekle değişmez; benzer etiket karşılaştırması ortak ad anahtarıyla yapılır. |
| 2026-12-19 | 0.3.3 · Ek karar: ortak girişte (`GIRIS=site`) her onay/ret mühendislik yöneticisi PIN'i ister; mühendislik yöneticisi dışında herkesin kapatması onaya düşer, mühendislik yöneticisi olarak kapatmak PIN ister (`docs/kararlar.md`) |
| 2026-12-17 | Çok gözlü tarama düzeltmeleri (§8d) ve ekran testleri |
| 2026-12-02 | 0.3.0 · Kuruma hazır paket: Excel'e aktarma, web kancası, yedek, sürüm geçişi testi, /healthz sürüm; yük testi ve Intl bellek birikmesi (§8b) |
| 2026-12-02 | 0.1.1 · Pilot çıkışı denetimi (§7d): istek sınırı girişli kullanıcıda oturum başına (şirket NAT'ı); turuncu rozet kontrastı; pilot bitiş ölçütleri (§7e) |
| 25.11.2026 | Ortak ölçüm ve geri bildirim (olcum.ysfdurak.com), yalnız nabiz.ysfdurak.com'da. Ekran = adresin ilk parçası (`#/e/F-03` → `e`), işlem = POST yolunun sabit parçaları (`/v1/etiket/12/kapat` → `islem:etiket_kapat`); kimlik, ekipman kodu, not ve fotoğraf gitmez. Kurum kurulumunda betik yüklenmez. Ders: ölçüme ham adres verilseydi her ekipman ayrı bir "ekran" sayılırdı; yönetim sayfası okunmaz hâle gelirdi. |
| 26.11.2026 | Gerçek sıklık (Arıza Defteri surum 6): test verisi yenilendi (bulgular ve RT-HID kayıtları 180 gün). A3 varsayılan dönemi 180 gün; A3 ve Bakım ekranı öneri yönüne göre cümle kuruyor (kısalt / uygun / uzatılabilir + emniyet notu). 30 test. |
| 26.11.2026 | Akü şarjının bitmesi arıza sayılmıyor (Arıza Defteri surum 5): kontrol maddesi "akü soketi, kablosu ve pabuçları sağlam", renk kırmızı; örnek etiket ve A3 metninden "şarj" kaldırıldı; test verisi yenilendi. 30 test. |
| 26.11.2026 | V3 (bölüm 7c): Bakım sekmesi (eski Analiz; `#/analiz` adresi korunur): takvim, sayaç, gecikti / önerilen aralığı aştı / yaklaşıyor; ekipman listesi ve kartta bakım rozeti; sabah özetinde geciken bakım; MCP `bakim_durumu` ve `otonom_bakim_olgunlugu`; 7 adım sayfası (`#/olgunluk`). Örnek etiketler kontrole bağlı, kontrol dışı kırmızılar eklendi. Yüzde arkasındaki Türkçe ekler kaldırıldı. 30 test. |
| 26.11.2026 | Kullanıcı gözüyle inceleme (bölüm 7b): "Hepsini tamam" kaldırıldı, hızlı kontrol göstergesi; emniyet maddeleri (kırmızı, ekipman duruyor, hedef aynı gün); Etiket filtreleri iki adlı satır; Analiz ve Kayıp tek cümlelik sonuçla açılıyor, Analiz %42 kısaldı; sabah özeti önizlemesi açılır bölümde; demoda "5 dakikada dene". 27 test. |
| 25.11.2026 | V2.1: Pusula bağlantısı çıkarıldı (çift kayıt). Etikete sorumlu ve hedef tarih: varsayılan hedef kuralı, atama (teknisyen/şef), geciken ve "bana atanan" filtreleri, Özet'te geciken, sorumlusuz kırmızı ve sorumlu başına iş, ekipman listesinde gecikme rozeti; MCP'de `sorumlu` ve `geciken` filtreleri. Örnek veride atama. Kurulum artık soru sormuyor. CI duman testi üç servisle. Aynı gün: mühendislik yöneticisinin sabah özeti (ntfy, 07:30, sorun yoksa gitmez, Özet'te önizleme; kurulum konu üretir). 26 test. |
| 24.11.2026 | V2: duruş kaydı (süreli ya da devam eden, giden kutusuyla Arıza Defteri'ne), OEE çekirdeği ve Kayıp ekranı (KPI, kayıp şelalesi, günlük OEE çizgisi, 6 büyük kayıp, Pareto, ekipman OEE), Analiz ekranı (Nabız Analiz'den β ve bakım aralığı), Pareto → A3 taslağı (yazdır, metni kopyala), 3 yeni MCP aracı, 6 test + tarayıcı testine V2 adımları, sayfaya meta CSP. Sekmeler: Ekipman · Etiket · Kayıp · Analiz · Özet (QR, Özet'e taşındı). |
| 24.11.2026 | V1: tip başına kontrol listeleri, QR (SVG), vardiya kontrolü, kırmızı/beyaz etiket ve fotoğraf, rol kuralları, giden kutusu (Pusula MCP, Arıza Defteri API), demo alanları ve sınırları, kurum girişi, özet, 5 araçlı salt okuma MCP, 16 test + tarayıcı testi, Docker sertleştirmesi, kurulum betiği ve Caddy bloğu, güvenlik taraması temiz. Uçtan uca yerel deneme: Pusula işi ve Arıza Defteri kaydı açıldı ve kapandı. |
| 02.12.2026 | 0.2.0 · Kıyas: OEE Vorne örneğiyle aynı, performans > %100 uyarısı; bağlantısız vardiya kontrolü (istemciId ile tekrar güvenli, telefon saati, 12 saat sınırı); docs/KIYAS.md |
| 04.12.2026 | Ajan bulguları: Türkçe bağlantı iletisi (kuyruk tanımaya devam eder), kalıcı hata bildirimi |
| 9 Aralık 2026 | İngilizce sürüm anahtar tabanlı çeviriye geçti (`__()` + katalog, sunucuda istek dili, harici veri katalogda); bkz. 8c |
| 22 Aralık 2026 | Kontrol listesi CSV'si ortak çatının içe aktarma paketiyle okunur (`web/ice-aktarma.js`, elle değişmez): Türkçe Excel'in Windows-1254 dosyası bozulmaz, hata Excel satır numarasını söyler, .xlsx seçilirse ne yapılacağı yazılır. `tests/ortak-ice-aktarma.test.js` |

## Bozma testi (31 Aralık 2026)

Testlerin yeşil olması, kuralın korunduğunu göstermez. Bozma testi `tests/bozma.json`'daki 50 iş kuralını kodda tek tek bilerek bozar; testler
kırmızı olmazsa o kural korumasızdır. İlk koşuda 9 kural korumasız çıktı, testleri `tests/kural-sinirlari.test.js` dosyasında. Uygulama kodunda hata çıkmadı.

- Her hafta koşar (`.github/workflows/bozma.yml`); kural listesi değişince PR'da da koşar. Kod değişip listedeki satır uymaz olursa PR'da uyarır.
- Yeni bir iş kuralı eklenince listeye satırı da eklenir. Araç ve yazım: [araclar/bozma](https://github.com/ysfdurak/ysfdurak.com/blob/main/araclar/bozma/README.md).
