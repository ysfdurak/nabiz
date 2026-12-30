"""Nabız yük senaryosu: vardiya başında telefonlardan kontrol, gün içinde etiket ve duruş.

Ağırlıklar (alan uzmanı gözüyle, bir vardiya): operatörler ekipmanın vardiya kontrolünü yapar, sorun görünce etiket
açar, hat duruşunu yazar; teknisyenler açık etiketlere bakar; şef kayıp ve özet ekranına arada bir bakar.
Not: demoda her sanal kullanıcı kendi deneme alanındadır; aynı ekipmanı başka biri kontrol etmiş olabilir, bu da
gerçek bir durumdur (ekran "kontrol yapıldı" der, kullanıcı yine kaydedebilir).
Çalıştırma: python ../ysfdurak.com/sablonlar/kurum-paketi/yuk/tarayici.py --senaryo tests/yuk/senaryo.py ...
"""
import os
import random
from datetime import datetime, timedelta

ROLLER = {"operator": 8, "teknisyen": 2, "sef": 1}
ROL_EKRAN = {"operator": 390, "teknisyen": 390, "sef": 1280}
ROL_ADI = {"operator": "Operatör", "teknisyen": "Teknisyen", "sef": "Mühendislik yöneticisi"}  # unvan 18 Aralık 2026 (#57) değişti
KISI = {"operator": ["Ali Yılmaz", "Mehmet Kurt", "Fatma Doğan", "Kemal Aksoy"], "teknisyen": ["Serkan Aydın", "Murat Kaya"], "sef": ["Elif Yıldırım"]}
EKIPMAN = ["FL-01", "FL-02", "FL-03", "RT-01", "RT-02", "RT-03", "KV-01", "KV-02", "SR-01", "ST-01"]
ADRES = {}


def basla(sayfa, adres, rol):
    ADRES[id(sayfa)] = adres
    sayfa.goto(adres)
    # Kurum kipi (MOD=kurum, GIRIS=site): önce site şifresi. Yük testi ortamı şifreyi YUK_SITE_SIFRESI ile verir.
    sifre = os.environ.get("YUK_SITE_SIFRESI")
    if sifre:
        sayfa.wait_for_selector("#sifre")
        sayfa.fill("#sifre", sifre)
        sayfa.get_by_role("button", name="Giriş").click()
    sayfa.wait_for_selector("#kisi-penceresi[open]")
    # Kişi seçici önce rolü sorar (Aralık 2026), sonra o rolün kişilerini listeler
    sayfa.locator("#kisi-listesi button").filter(has_text=ROL_ADI[rol]).first.click()
    sayfa.get_by_role("button", name=random.choice(KISI[rol])).click()
    sayfa.wait_for_selector(".liste .satir")
    # Ortak girişli kurumda mühendislik yöneticisinin kişi bazlı bölümleri kendi PIN'iyle açılır (#58, 18 Aralık 2026); PIN'siz
    # özet 403 alır ve kırılımsız gelir. Mühendislik yöneticisi sahada vardiya başında bir kez PIN girer. PIN'i yük testi kabında
    # kurum_tohum tanımlar (node tools/yuk-kurum-tohum.mjs: şef rolündeki herkese aynı PIN; tests/yuk-tohum.test.js).
    pin = os.environ.get("YUK_SEF_PIN")
    if rol == "sef" and sifre and pin:
        git(sayfa, "#/ozet", "main h1")
        sayfa.wait_for_selector("#sef-pin")
        sayfa.fill("#sef-pin", pin)
        sayfa.get_by_role("button", name="Aç", exact=True).click()
        sayfa.wait_for_selector("#sef-pin", state="detached")


def git(sayfa, yol, bekle):
    hedef = ADRES[id(sayfa)] + yol
    if sayfa.url == hedef:  # aynı #/adrese goto hashchange doğurmaz
        sayfa.reload()
    else:
        sayfa.goto(hedef)
    sayfa.wait_for_selector(bekle)


def ekipman_karti(sayfa):
    git(sayfa, f"#/e/{random.choice(EKIPMAN)}", ".kart-baslik h1")


def vardiya_kontrolu(sayfa):
    git(sayfa, f"#/kontrol/{random.choice(EKIPMAN)}", ".madde")
    maddeler = sayfa.locator(".madde")
    for i in range(maddeler.count()):
        maddeler.nth(i).get_by_role("button", name="Tamam").click()
    sorunlu = random.random() < 0.2  # beşte bir kontrolde bir madde sorunlu
    if sorunlu:
        maddeler.nth(random.randrange(maddeler.count())).get_by_role("button", name="Sorun var").click()
    sayfa.get_by_role("button", name="Kaydet").click()
    sayfa.wait_for_selector("text=Kontrol kaydedildi")


def etiket_ac(sayfa):
    git(sayfa, f"#/etiket-ac/{random.choice(EKIPMAN)}", "#aciklama")
    if random.random() < 0.3:  # kırmızı: teknisyen işi (Arıza Defteri'ne gider)
        sayfa.check("input[name=renk][value=kirmizi]")
        # Kırmızıda "Ekipman çalışabiliyor mu?" zorunlu (kör test 1, 17 Aralık 2026). Cevapsız form gönderilmez, ekran
        # yerinde kalır; senaryo bunu bilmediği için ajan her kırmızıda 30 sn takılıyordu (19 Aralık 2026).
        # Sahada kırmızıların çoğu ekipmanı durdurmaz; onda biri "Hayır" (duruyor, Arıza Defteri'ne arıza da düşer).
        # Duran ekipmanda arıza türü de zorunlu (madde seçilmediyse). Senaryo türü seçmediği için bu dal gece 30 sn takılıyordu
        # (30 Aralık 2026); duman testinin zorlamalı turu artık her PR'da dener.
        duruyor = random.random() < 0.1
        sayfa.check(f"input[name=durus][value={'hayir' if duruyor else 'evet'}]")
        if duruyor and sayfa.locator("#tur").is_visible():
            sayfa.select_option("#tur", index=1)
    sayfa.fill("#aciklama", f"Sağ ön tekerde aşınma, titreşim var ({random.randint(1, 10**6)})")  # aynı açıklama "zaten açık" sorusunu getirir
    sayfa.get_by_role("button", name="Etiketi aç").click()
    sayfa.wait_for_url("**#/etiket/*")
    sayfa.wait_for_selector("main h1")


def durus(sayfa):
    """Her kayıt ayrı bir zaman dilimine: aynı ekipman aynı dakikada iki kez duramaz (409 "cakisiyor")."""
    git(sayfa, "#/durus/KV-02", "#tur")
    simdi = datetime.fromisoformat(sayfa.get_attribute("#baslangic", "max"))
    sayfa.select_option("#tur", "KV-HIZ")
    sayfa.fill("#sure", str(random.randint(5, 40)))
    sayfa.fill("#aciklama", "Hat yavaşladı")
    for _ in range(8):  # dilim doluysa kullanıcı gibi başlangıç saatini düzeltip yeniden dener
        dilim = random.randint(1, 200)  # 45'er dakikalık dilimler, en çok 7 gün geri (6,25 gün)
        sayfa.fill("#baslangic", (simdi - timedelta(minutes=45 * dilim)).strftime("%Y-%m-%dT%H:%M"))
        with sayfa.expect_response(lambda r: r.url.endswith("/v1/durus") and r.request.method == "POST") as yanit:
            sayfa.get_by_role("button", name="Kaydet").click()
        if yanit.value.status != 409:
            break
    sayfa.wait_for_selector(".durus")


def etiketler(sayfa):
    git(sayfa, "#/etiketler?durum=acik&renk=kirmizi", "h1:has-text('Etiketler')")


def kayip(sayfa):
    git(sayfa, "#/kayip", ".selale")


def ozet(sayfa):
    git(sayfa, "#/ozet", "main h1")


ADIMLAR = {
    "operator": [("vardiya_kontrolu", vardiya_kontrolu), ("vardiya_kontrolu", vardiya_kontrolu), ("ekipman_karti", ekipman_karti), ("etiket_ac", etiket_ac), ("durus", durus)],
    "teknisyen": [("etiketler", etiketler), ("ekipman_karti", ekipman_karti)],
    "sef": [("kayip", kayip), ("ozet", ozet), ("etiketler", etiketler)],
}
