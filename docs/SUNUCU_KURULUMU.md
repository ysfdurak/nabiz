# Sunucu kurulumu (nabiz.ysfdurak.com)

Ortak altyapı (VPS, Docker, Caddy, `web` ağı): [ysfdurak.com → sunucu/README.md](https://github.com/ysfdurak/ysfdurak.com/blob/main/sunucu/README.md). Önce Arıza Defteri kurulu olmalı (`kurulum-ariza.sh`).

> Pusula bağlantısı 25.11.2026'da kaldırıldı (V2.1). Pusula'da hizmet hesabı ya da anahtar gerekmez. Neden: [PROJE.md → "Neden Pusula çıkarıldı"](PROJE.md#neden-pusula-çıkarıldı-v21-25112026).

## 1. Nabız

1. Cloudflare DNS'te `nabiz` için A kaydı aç (proxy açık).
2. Sunucuda:
   ```bash
   bash ~/ysfdurak.com/sunucu/kurulum-nabiz.sh
   ```
   Betik soru sormaz. `.env`'i üretir: Arıza Defteri'nin yazma anahtarını oradaki `.env`'den alır; site şifresini, MCP anahtarını ve sabah özeti için ntfy konusunu rastgele üretir. Sonunda abone olunacak konuyu yazar: telefona [ntfy](https://ntfy.sh) uygulamasını kur ve o konuya abone ol. Özet her gün 07:30'dan sonra gelir (`SABAH_OZETI_SAATI`), geciken ya da sorumlusuz etiket yoksa gelmez. Son olarak konteyneri kurar ve Caddy'yi yeniden başlatır.
3. Kontrol: `https://nabiz.ysfdurak.com` açılmalı. Alt bilgideki "Kurum girişi" ile site şifresini (`grep SITE_SIFRESI ~/nabiz/.env`) girip "ekipman çalışamıyor" işaretli bir kırmızı etiket aç. 30 saniye içinde etiket sayfasındaki gönderim "Gönderildi" olmalı ve [ariza.ysfdurak.com](https://ariza.ysfdurak.com)'da kayıt görünmeli.

## 2. Nabız Analiz (V2, Python)

`bash ~/ysfdurak.com/sunucu/kurulum-nabiz-analiz.sh`: dışarı açılmaz, Nabız'ın `.env`'ine `ANALIZ_URL=http://nabiz-analiz:8000` yazar ve Nabız'ı yeniden başlatır. Arıza Defteri `GECMIS_GUN=1095` olmalı (varsayılan; analiz 3 yıl kullanır). Kontrol: `#/bakim` (eski adres `#/analiz` de açılır).

## Kişiye özel giriş (`GIRIS=kisi`, gerçek kurum kullanımı için önerilen)

Tek site şifresinde (`GIRIS=site`, eski varsayılan) şifreyi bilen herkes herkes adına kayıt açabilir; denetim izi güvenilir olmaz. `GIRIS=kisi` ile:

- Herkes **kişi kodu + 6-8 haneli PIN** ile girer (depo telefonlarında SSO'dan pratik). PIN scrypt özetiyle saklanır.
- Kontrol, etiket, duruş, kapatma ve atama kayıtları **oturumdaki kişiye** bağlanır. Başka kişi adına kayıt reddedilir (403).
- **Mühendislik yöneticisi vekaleti:** mühendislik yöneticisi, telefonu olmayan operatör adına kayıt açabilir; işlem izinde "kaydeden: mühendislik yöneticisi, kimin adına: operatör" olarak görünür.
- **Kişi başına** 5 yanlış PIN o kişinin girişini 15 dakika kapatır (farklı cihazlardan tahmin de durur). **Ağ başına** 20 yanlıştan sonra o ağdan yanlış PIN 429 alır, ama **doğru PIN yine girer** (0.3.2, 19 Aralık 2026): depoda telefonlar tek dış adresten çıktığı için bir kişinin yanlışları bütün vardiyayı kilitliyordu.
- Mühendislik yöneticisi ekranı: Özet → **PIN ve iz** (`#/pin`): PIN üret/yenile (eski PIN ve açık oturumlar kapanır), son 200 işlem.

Geçiş adımları:

```bash
# 1) .env'e ekle (SITE_SIFRESI artık gerekmez, kalırsa zararı yok)
echo 'GIRIS=kisi' >> ~/nabiz/.env
# 2) Yeniden başlat
cd ~/nabiz && sudo docker compose up -d
# 3) İlk mühendislik yöneticisinin PIN'i (ekrana bir kez yazılır; diğer PIN'leri mühendislik yöneticisi ekrandan üretir)
sudo docker compose exec nabiz node server/pin.js K-EYILDIRIM
```

Bilinen sınır: MCP kapısı salt okumadır ve anahtarla açılır; kişi kimliği taşımaz.

**Kurum kipinde varsayılan `GIRIS=kisi` (0.3.2, 19 Aralık 2026).** `.env`'de `GIRIS` yazmıyorsa kurum kurulumu kişi kodu + PIN'le açılır. Eski kurulumda `SITE_SIFRESI` dolu ve `GIRIS` yazılmamışsa sunucu başlamaz ve ne yapılacağını söyler: ortak şifreyle devam için `GIRIS=site` ekleyin, kişi girişine geçmek için yukarıdaki adımları izleyip `SITE_SIFRESI`'ni silin. (Sessizce kişi girişine geçseydi PIN'i olmayan herkes dışarıda kalırdı.)

Ortak girişte (`GIRIS=site`) kişi bazlı bölümler (hızlı kontrol yapan kişiler, sorumlu başına iş, "Gecikme kimde") ve **mühendislik yöneticisine özel yazma işleri** (sorumlu atama, aşama: onay/ret, kontrol listesi tanımları, Arıza Defteri gönderiminde kişi değiştirme) yalnız mühendislik yöneticisi Özet ekranında kendi PIN'ini girince 15 dakika açılır (yazma işleri 0.3.2'den beri); telefonda mühendislik yöneticisini seçmek yetmez: özet kırılımsız gelir ve PIN kutusu çıkar, yazma isteği `403 sef_pin` alır. Teknisyenin ve operatörün kendi işleri PIN istemez. **0.3.3 (ek karar):** bu kipte kimlik doğrulanmadığı için onay ve ret yalnız PIN'li mühendislik yöneticisinindir (telefonda etiketi açan kişiyi seçmek yetmez, `403 sef_pin`); etiketi açan kişi kendi kapatsa da etiket mühendislik yöneticisinin onayına düşer. Bu kipte mühendislik yöneticisinin PIN'i de `sudo docker compose exec nabiz node server/pin.js K-EYILDIRIM` ile tanımlanır.

## Çalışma biçimleri

| | Demo (`MOD=demo`) | Kurum (`MOD=kurum`) |
| --- | --- | --- |
| Ziyaretçi | Kendi deneme alanı, 72 saat, örnek geçmişle | Giriş zorunlu |
| Gönderimler | Benzetim | Gerçek |
| Kurum alanı ("ana") | Site şifresiyle; her gece örnek geçmişle **tazelenir** (vitrin) | Kalıcı |
| MCP | Kurum alanını okur | Kurum alanını okur |

Demo kurulumunda kurum alanına girip yaptığın gerçek denemeler ertesi gün vitrin verisiyle silinir. Arıza Defteri kayıtları kalır.

## Sık kullanılanlar

| İş | Komut |
| --- | --- |
| Kayıtlar | `sudo docker logs --tail 50 nabiz` |
| Gönderilemeyenler | Kayıtlarda "başarısız" satırı; etiket sayfasında kırmızı rozet |
| Güncelleme | `bash ~/ysfdurak.com/sunucu/kurulum-nabiz.sh` (`.env`'e ve veriye dokunmaz) |

## Yedek

Demo kurulumunda yedek yok: ziyaretçi alanları geçicidir, vitrin her gün yeniden üretilir. Kurum modunda `nabiz-data` birimindeki `/data/nabiz.db` gece yedeğine eklenmelidir.

## Yerelde üçü birlikte

```bash
# 1) Arıza Defteri (8091)
cd ariza-defteri && PORT=8091 YAZMA_ANAHTARLARI=$(printf 'a%.0s' {1..40}) npm run start:dev
# 2) Nabız Analiz (8093, Python)
cd nabiz-analiz && ARIZA_DEFTERI_URL=http://localhost:8091 PORT=8093 .venv/bin/python -m analiz
# 3) Nabız (8081)
cd nabiz && ARIZA_DEFTERI_URL=http://localhost:8091 ARIZA_YAZMA_ANAHTARI=$(printf 'a%.0s' {1..40}) \
  ANALIZ_URL=http://localhost:8093 SITE_SIFRESI=cok-gizli-deneme-sifresi npm run start:dev
```

## Kuruma hazır paket (Aralık 2026)

Ortak parçalar `ysfdurak.com/sablonlar/kurum-paketi`'den kopyalandı; nasıl çalıştıkları ve neden böyle yapıldıkları oradaki
README'de (öğretici). Burada yalnız Nabız'a özgü olanlar.

### Kurum hesabıyla giriş (OIDC)

Bilerek yok. Nabız'ı vardiyada operatörler telefondan kişi kodu + PIN (`GIRIS=kisi`) ile kullanır; depo
operatörlerinin çoğunun kurumsal hesabı yoktur ve kişi listesinde e-posta alanı bulunmaz. Kurum mühendislik yöneticisi ve teknisyenler için
isterse kişi kodu ↔ e-posta eşlemesiyle eklenir (şablon hazır: `sablonlar/kurum-paketi/node/oidc.js`).

### Excel'e aktarma

Etiketler (**Etiketler → Excel'e aktar**, ekrandaki süzgeçle, `/v1/disa/etiketler.csv`) ve OEE (**Kayıp ve OEE → Excel'e aktar**, ekipman başına + depo toplamı, `/v1/disa/oee.csv?gun=30`). Performans %100'ü geçerse satırda uyarı yazar. Dosya Türkçe Excel'de çift tıkla doğru açılır (UTF-8 BOM, noktalı virgül, ondalık virgül); `=`, `+`, `-`, `@` ile başlayan metin formül olarak çalışmaz.

### Web kancası

`.env`: `KANCA_URL=https://…` ve `KANCA_SIRRI=$(openssl rand -hex 32)`. Olaylar: `etiket_acildi` (`id, ekipman, renk, durus, emniyet, sorumlu, hedef`), yalnız kurum verisindeki etiket (demo alanları gönderilmez). Kırmızı etiket zaten Arıza Defteri'ne gider; kanca kurumun kendi sistemi (Teams, CMMS) içindir. Biçim, imza doğrulama örneği ve teslim kuralları: kurum paketi README → "Web kancası".

### Yedek ve geri yükleme

```bash
docker exec nabiz node tools/yedek.mjs al /data/yedek          # çalışırken alınır; en yeni 14 yedek kalır
docker exec nabiz node tools/yedek.mjs dogrula /data/yedek/<dosya>
cd deploy && docker compose -f docker-compose.ortak.yml stop nabiz
docker compose -f docker-compose.ortak.yml run --rm nabiz node tools/yedek.mjs geri-yukle /data/yedek/<dosya>
docker compose -f docker-compose.ortak.yml start nabiz
```

Geri yükleme mevcut veriyi silmez, `/data/nabiz.db.eski-<zaman>` olarak saklar. Her gece için sunucunun cron'una:
`15 3 * * * docker exec nabiz node tools/yedek.mjs al /data/yedek`. Yedek klasörünü sunucu dışına da kopyalayın.

### Sürüm yükseltme

`tests/surum-gecisi.test.js` canlıdaki sürümün kendi koduyla ürettiği veritabanını (`tests/veri/surum-0.2.0.db`) her commit'te
açar; göçlerin satır kaybettirmediğini ve yedek → geri yükleme döngüsünü denetler. Yükseltmeden önce yine de yedek alın.

### İzleme

`/healthz` → `{"ok":true,"surum":"0.3.0","calismaSn":…}`. Uptime Kuma'da "HTTP(s) - Anahtar kelime" izleyicisi, anahtar `"ok":true`.

### Kapasite (yük testi, Aralık 2026)

| Sanal kullanıcı | İstek | p50 | p95 | p99 | Hata | En çok bellek / konteyner sınırı |
|---|---|---|---|---|---|---|
| 500 (Arıza Defteri ve Analiz birlikte) | 21.790 | 1 ms | 7 ms | 21 ms | 0 | 151 / 320 MB (Arıza Defteri 136 / 256 MB) |

Gerçek tarayıcı katmanı (15 kullanıcı, rol senaryosu: `tests/yuk/senaryo.py`) ve onun kaydının 60 saniyeye yayılarak 500 kullanıcıyla
oynatılması. Kurum modunda tek veritabanı olduğu için bellek bundan düşüktür (deneme alanı açılmaz).

Yük testi belleği 467 MB'a çıkardı (sınır 320 MB, konteyner öldürülürdü): `istanbulGunu()` her çağrıda yeni `Intl.DateTimeFormat` kuruyordu, yerel (ICU) bellek geri dönmüyordu. Sabit UTC+3 hesabıyla 151 MB; `tests/zaman.test.js` kodda çağrı başına `Intl` kurulmasını yasaklar. Aynı düzeltme Arıza Defteri'nde.

**Yük testi** (canlıda değil, yerelde aynı bellek sınırıyla; ayrıntı ve tuzaklar: [kurum paketi README](https://github.com/ysfdurak/ysfdurak.com/tree/main/sablonlar/kurum-paketi#6-y%C3%BCk-testi-iki-katman)):

```bash
export ANAHTAR=$(openssl rand -hex 32)
# Arıza Defteri (8091) ve Nabız Analiz (8093) çalışıyor olmalı ("Yerelde üçü birlikte")
MOD=demo YUK_TESTI_ANAHTARI=$ANAHTAR DEMO_AZAMI_ALAN=1000 PORT=8094 APP_URL=http://127.0.0.1:8094/ ARIZA_DEFTERI_URL=http://127.0.0.1:8091 ANALIZ_URL=http://127.0.0.1:8093 node --max-old-space-size=160 server/index.js &
python ../ysfdurak.com/sablonlar/kurum-paketi/yuk/tarayici.py --adres http://127.0.0.1:8094/ --senaryo tests/yuk/senaryo.py \
  --kullanici 15 --sure 120 --anahtar $ANAHTAR --har 'tmp/yuk-{rol}.har'
node ../ysfdurak.com/sablonlar/kurum-paketi/yuk/oynat.mjs --har tmp/yuk-operator.har:8,tmp/yuk-teknisyen.har:2,tmp/yuk-sef.har:1 --adres http://127.0.0.1:8094/ \
  --kullanici 500 --yayilma 60 --anahtar $ANAHTAR --yeni-kimlik istemciId --pid $(pgrep -f "server/index.js" | head -1)
```

## Yapay zekâ bağlantısı (MCP) ve dışarıya giden veri

MCP için ayrı bir "MCP'siz sürüm" yoktur: tek paket, bağlantı bir ayarla açılır. Kurum kurulumunda varsayılan **kapalıdır**;
açma kararı kurumun BT'sinindir (yapay zekâ kullanım politikasına bakın).

| Durum | Nasıl | Dışarıya ne gider |
|---|---|---|
| Kapalı (varsayılan) | Ayar yazılmaz | Hiçbir şey. `/mcp` 404 döner; yapay zekâ aracı sunucuya bağlanamaz. |
| Açık | `MCP_ENABLED=true` ve `MCP_ANAHTARLARI` (en az 32 karakter) | Yalnız kurumun bağladığı yapay zekâ istemcisi (ör. Claude) bir araç çağırdığında, o aracın döndürdüğü kayıtlar o istemciye gider. Sunucu kendiliğinden hiçbir yere veri göndermez. Araç listesi: README → MCP. |

Kapalı kipin testi CI'da koşar (`/mcp` → 404). Portföy demosu (ysfdurak.com) bağlantıyı açık çalıştırır.
