# Kıyas: OEE yayımlanmış örnekle, özellikler bakım yazılımlarıyla (Aralık 2026)

Sorgu Haritası'ndaki yöntem: hesabı ayrı yazılmış bir referansla karşılaştır, rakiplerin sunucusuz yapılabilen
özelliklerinden işe yarayanı ekle.

## 1. OEE: yayımlanmış örnek hesapla

Referans: Vorne Industries, "Calculating OEE" (oee.com). 8 saatlik vardiya, 60 dk mola, 47 dk duruş, ideal hız
60 adet/dk, 19.271 adet, 423 hatalı.

| | Referans | Nabız |
|---|---|---|
| Kullanılabilirlik | %88,81 | %88,8 |
| Performans | %86,11 | %86,1 |
| Kalite | %97,80 | %97,8 |
| OEE | %74,79 | %74,8 |

İkinci örnek (29 Aralık 2026, [iotellect.com](https://blog.iotellect.com/how-to-calculate-oee-formula-worked-examples-and-common-mistakes/)):
hızları farklı iki makine. Dolum %67,60, kolileme %48,00; birlikte %62,70. Üçü de Nabız'da aynı. Düz ortalama %57,80 verirdi.

**Dünya sınıfı eşiği:** Nakajima'nın kitabında kalite için %99'un üstü yazar; kodda %99,9 duruyordu, %99 yapıldı. Ekrandaki %85 değişmedi.

Test: `tests/oee-referans.test.js`. Aynı testte:

- **Toplama kuralı:** iki vardiyanın OEE'si oranların ortalaması değil, süre ve adet toplamından hesaplanır; yanlış yolun
  farklı sonuç verdiği de gösterilir.
- **Performans %100'ü geçerse:** önceden sessizce %104 gösterilirdi. Referansa göre bu, ideal hızın yanlış tanımlandığını
  gösterir. Şimdi sayı kırpılmaz (kırpılırsa hata da gizlenir) ama Kayıp sayfasında uyarı çıkar ve ekipman satırı
  turuncu işaretlenir (`oee.js` → `uyari: 'performans_100_ustu'`).

Duruşun tanımı Arıza Defteri'yle aynıdır: arıza, ayar, küçük duruş, başlangıç. Hız ve kalite kaybı duruşa girmez
(Arıza Defteri 0.2.0'da bu çift sayım düzeltildi; ayrıntı onun docs/KIYAS.md'sinde).

## 2. Özellikler: bakım yazılımlarıyla

| Özellik | Rakiplerde | Nabız | Karar |
|---|---|---|---|
| **Çevrimdışı kontrol** | MaintainX, UpKeep, SafetyCulture: çevrimdışı mod | Yoktu: raf arasında bağlantı koparsa kontrol kaybolurdu | **Eklendi (0.2.0)** |
| QR ile ekipman | Hepsinde | Var | — |
| Talep → onay → atama | MaintainX: talep eden iş emri açamaz, yönetici onaylar ve atar | Operatör kırmızı etiket açar, "kimi çağırdım" notu düşer; sorumlu ve hedefi teknisyen ya da mühendislik yöneticisi belirler | Uygulandı (Aralık 2026) |
| Bildirim | Hepsinde | Mühendislik yöneticisine sabah özeti (ntfy) | Var |
| Sayaç tabanlı bakım | Hepsinde | Var (V3) | — |

### Çevrimdışı kontrol nasıl çalışır?

```
Operatör "Kaydet"e basar
  └─ istek ağ hatası verirse (fetch TypeError)
       └─ kontrol telefonda saklanır: { istemciId, baslangicMs, bitisMs, sonuc }   (localStorage, en çok 50)
            ├─ ekranda: "1 kontrol telefonda bekliyor"
            └─ bağlantı gelince ("online" olayı), uygulama açılınca ve dakikada bir yeniden gönderilir
                 └─ sunucu istemciId'yi görür:
                      ├─ ilk kez → yazar; saati telefonda bitirilen an, vardiyası o anın vardiyası
                      └─ daha önce yazılmış → aynı kaydı döner (iki kez yazmaz)
```

Kurallar ve nedenleri:

- **İdempotency (istemciId):** bağlantı tam gönderim anında koparsa sunucu kaydı yazmış ama cevap telefona ulaşmamış
  olabilir. Telefon tekrar gönderir; aynı kimlik ikinci kaydı engeller (veritabanında `(kum, istemci_id)` tekil indeks).
- **Saat telefonun:** kontrol 08:30'da yapıldıysa ve bağlantı 10:30'da geldiyse kayıt 08:30'dur. Yoksa vardiya uyumu
  yanlış hesaplanır.
- **En çok 12 saat geriye:** bir vardiyadan uzun bekleyen kontrol o vardiyanın kanıtı olmaktan çıkar; sunucu şimdiki
  saati yazar. istemciId gelmeyen eski istemcilerde eski kural (30 dk) geçerli.
- **Sorunlu madde:** etiket de aynı kuyruğa girer (17 Aralık 2026); fotoğrafı saklanmaz, ekran bunu söyler. Bağlantısız
  sonuç sayfası sorunlu maddeleri etiket bağlantısıyla sıralar ve emniyet maddesinde "ekipmanı kullanma" der.
- **Yapılmayan:** uygulamanın kendisi çevrimdışı açılmaz (service worker yok). Kontrol sayfası bağlantı varken açıldıysa
  çalışır. Gerekirse sonraki adım.

Kanıt: `tests/api.test.js` → "bağlantısız kontrol …" (aynı istemciId bir kez, saat, 12 saat sınırı, geçersiz kimlik
400); `tests/tarayici/duman_test.py` → ağ kapatılıp kaydedilir, ağ açılınca gönderilir.

### Karar: operatör atama yapmaz, "kimi çağırdım" notu düşer (Aralık 2026)

Rakiplerin ortak deseni: sahadaki kişi talep açar, atamayı ve önceliği bakım tarafı yapar (MaintainX'te talep eden
yalnız bir ekibe yönlendirebilir). Uygulandı: operatör kırmızı etikette sorumlu ve hedef tarih gönderirse 400 döner;
bunun yerine "Kimi çağırdın?" alanına bir teknisyen ya da mühendislik yöneticisi seçebilir (`cagrilan`). Bu bir atama değildir; etikette
"Açan kişi sahada X adlı kişiyi çağırdı" diye görünür, sorumluyu teknisyen ya da mühendislik yöneticisi atar. Beyaz etikette operatör
yine kendisi sorumlu olabilir (otonom bakım). Testler: `tests/api.test.js` (kurallar), `tests/tarayici/duman_test.py` (ekran).

## 3. Ders

Bir sayının "makul" görünmesi doğru olduğunu göstermez: %104 performans ekranda düzgün bir yüzde olarak duruyordu.
Referans örnek, sayının alabileceği değerlerin sınırını da öğretir.
