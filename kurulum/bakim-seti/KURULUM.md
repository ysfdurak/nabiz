# Bakım seti: Arıza Defteri + Nabız + Nabız Analiz (tek kurulum)

Üç uygulama birlikte çalışır: operatör telefonda **Nabız** ile kontrol yapar ve arıza bildirir, kayıtlar **Arıza Defteri**'nde
toplanır, **Nabız Analiz** bu kayıtlardan bakım aralığı önerir. Bu klasör üçünü tek komutla kurar ve birbirine bağlar.

> **Kısaca:** `bash kur.sh` → HTTPS veren ters vekil → Tanımlar ekranı → mühendislik yöneticisinin PIN'i.

## 1. Gerekenler

Docker Engine 24+ ve Compose olan bir Linux sunucu; 2 çekirdek, 2 GB bellek. İnternetsiz sunucuda üç imaj arşivini
([Arıza Defteri](https://github.com/ysfdurak/ariza-defteri/releases), [Nabız](https://github.com/ysfdurak/nabiz/releases),
[Nabız Analiz](https://github.com/ysfdurak/nabiz-analiz/releases)) `docker load` ile yükleyin; compose onları kullanır.
Arıza Defteri 0.7.0 ve Nabız 0.4.0 ya da sonrası gerekir (Nabız Analiz: 24 Aralık 2026 ve sonrası).
Saat dilimini değiştirecekseniz (`SAAT_DILIMI`) Nabız Analiz 0.2.0 ya da sonrası gerekir: 0.1.1 bu ayarı tanımaz, uyarı vermeden Türkiye saatini kullanır.
Adı büyük ve küçük harfiyle yazın: `Europe/Berlin` çalışır, `europe/berlin` yazılırsa Nabız Analiz açılmaz.

## 2. Kurulum

```bash
bash kur.sh
```

Betik iki adresi sorar, anahtarları rastgele üretip `.env`'e yazar, üç servisi başlatır ve Nabız'ın öteki ikisine ulaştığını
dener. Yeniden çalıştırmak güvenlidir: `.env` varsa ona dokunmaz.

| Servis | Sunucudaki kapı | Kime açılır |
|---|---|---|
| Nabız | `127.0.0.1:8080` | Telefonlar (ters vekilden) |
| Arıza Defteri | `127.0.0.1:8081` | Pano ve Tanımlar (ters vekilden) |
| Nabız Analiz | yok | Yalnız iç ağ; Nabız çağırır |

## 3. HTTPS (ters vekil)

```caddy
ariza.kurum.local {
    reverse_proxy 127.0.0.1:8081
}
nabiz.kurum.local {
    reverse_proxy 127.0.0.1:8080
}
```

nginx'te her iki sunucu bloğunda:

```nginx
proxy_pass http://127.0.0.1:8080;   # Arıza Defteri için 8081
proxy_set_header Host $host;
proxy_set_header X-Forwarded-Proto https;
proxy_set_header X-Forwarded-For $remote_addr;   # yoksa bütün telefonlar tek adres görünür, istek sınırına takılır
```

## 4. İlk gün

1. `https://ariza.kurum.local/tanimlar.html` → yönetici anahtarı (`.env` → `YONETICI_ANAHTARI`) → **Vardiya**, **Ekipman**,
   **Arıza türleri**, **Kişiler**. Her liste Excel'den alınabilir.
2. **Geçmiş ve üretim** sekmesi: Excel'deki eski arızalar ve bakımlar. Bakım takvimi ve analiz bununla başlar.
3. Mühendislik yöneticisinin PIN'i (kişi kodu Tanımlar'daki kod):
   ```bash
   docker compose restart nabiz
   docker compose exec nabiz node server/pin.js K-AYILMAZ
   ```
   Öteki PIN'leri mühendislik yöneticisi Nabız'da kendisi verir.
4. Nabız → Özet → Tanımlar: kontrol listelerini gözden geçirin. Ekran, arıza türü sizde tanımlı olmayan maddeleri gösterir.
5. OEE istiyorsanız WMS'ten vardiya başına iş adedi: aynı sekmeden CSV ya da
   `POST https://ariza.kurum.local/v1/uretim` (`.env` → `WMS_ANAHTARI`). Gelene kadar Nabız kullanılabilirlik gösterir.

## 5. Yedek ve güncelleme

```bash
docker compose exec ariza-defteri node tools/yedek.mjs al /data/yedek && docker compose cp ariza-defteri:/data/yedek ./yedek-ariza
docker compose exec nabiz node tools/yedek.mjs al /data/yedek && docker compose cp nabiz:/data/yedek ./yedek-nabiz
docker compose pull && docker compose up -d --wait
```

**Ayrı kitlerle kurduysanız:** iki veritabanını yukarıdaki yedek komutuyla alın, ayrı kurulumları durdurun, bu seti kurun ve
yedekleri `node tools/yedek.mjs geri-yukle` ile yükleyin. Eski anahtarları `.env`'e yazabilirsiniz.

---

**English:** one kit for all three apps. Run `bash kur.sh`: it asks for two addresses, generates the keys, starts the services
on one network and checks that they reach each other. Then add an HTTPS reverse proxy, open Setup in Arıza Defteri and
create the engineering manager's PIN. To change the time zone (`SAAT_DILIMI`), Nabız Analiz 0.2.0 or later is required (0.1.1 silently uses Turkish time); type the name with its exact upper and lower case, e.g. `Europe/Berlin`.
