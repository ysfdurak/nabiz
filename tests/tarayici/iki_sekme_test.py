"""Aynı etiket ve aynı kontrol listesi iki sekmede açıkken (1 Ocak 2027): bayat sekmeden kaydetmek öteki sekmede yapılan atamayı ve
düzeltilen madde metnini geri almaz. Kullanım: python3 tests/tarayici/iki_sekme_test.py [chrome-yolu] [adres]   (demo kipinde çalışan sunucu)"""
import sys
from playwright.sync_api import sync_playwright

chrome = sys.argv[1] if len(sys.argv) > 1 and sys.argv[1] else None
adres = sys.argv[2] if len(sys.argv) > 2 else "http://localhost:8081/"
SEF = "K-EYILDIRIM"
ISTE = "async ([y, g]) => (await fetch(y, g ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(g) } : {})).json()"

with sync_playwright() as p:
    t = p.chromium.launch(args=["--no-proxy-server"], **({"executable_path": chrome} if chrome else {}))
    for dil, ad, kaydedildi, degismedi in [("tr", "Sorumlu", "Sorumlu ve hedef kaydedildi.", "Değişen bir şey yok."), ("en", "Assignee", None, "Nothing has changed.")]:
        b = t.new_context(viewport={"width": 1100, "height": 900})
        b.set_default_timeout(15000)
        A, B = b.new_page(), b.new_page()
        for s in (A, B):
            s.on("pageerror", lambda e: (_ for _ in ()).throw(AssertionError(f"sayfa hatası: {e}")))
        A.goto(f"{adres}?lang={dil}")
        A.wait_for_selector("#kisi-penceresi[open]")
        A.evaluate(f"() => localStorage.setItem('nabiz_kisi', '{SEF}')")
        iste = lambda yol, govde=None: A.evaluate(ISTE, [yol, govde])
        e = iste("/v1/etiket", {"ekipman": "FL-07", "renk": "kirmizi", "aciklama": "Direk zinciri ses yapıyor", "kisi": "K-MKAYA"})
        iste(f"/v1/etiket/{e['id']}/ata", {"kisi": SEF, "sorumlu": None})
        for s in (A, B):
            s.goto("about:blank")
            s.goto(f"{adres}#/etiket/{e['id']}")
            s.wait_for_selector("form.ata select")
        A.select_option("form.ata select", "K-MKAYA")
        A.locator("form.ata button[type=submit]").click()
        A.wait_for_function("(m) => m ? document.getElementById('bildirim').textContent === m : !document.getElementById('bildirim').classList.contains('hata')", arg=kaydedildi)
        A.wait_for_timeout(300)
        iste(f"/v1/etiket/{e['id']}/asama", {"kisi": "K-MKAYA", "eylem": "basla"})
        yeni = B.evaluate("() => { const d = new Date(Date.now() + 9 * 86400e3); return d.toISOString().slice(0, 10); }")
        B.fill("form.ata input[type=date]", yeni)
        with B.expect_response(lambda r: r.url.endswith("/ata") and r.status == 200):
            B.locator("form.ata button[type=submit]").click()
        son = iste(f"/v1/etiket/{e['id']}")
        assert (son["sorumlu"], son["hedef"], son["asama"]) == ("K-MKAYA", yeni, "mudahale"), son
        B.wait_for_function("() => document.querySelector('form.ata select').value === 'K-MKAYA'")
        B.locator("form.ata button[type=submit]").click()
        B.wait_for_function("(m) => document.getElementById('bildirim').textContent === m", arg=degismedi)
        # Kontrol listesi
        for s in (A, B):
            s.goto("about:blank")
            s.goto(f"{adres}#/tanimlar?tip=forklift")
            s.wait_for_selector(".tanim-liste textarea")
        once = iste("/v1/tanimlar")["kontrolListeleri"]["forklift"]
        for s, i, metin in ((A, 0, "Birinci madde A sekmesinde düzeldi"), (B, 1, "İkinci madde B sekmesinde düzeldi")):
            s.locator(".tanim-liste textarea").nth(i).fill(metin)
            with s.expect_response(lambda r: r.url.endswith("/v1/tanimlar/kontrol") and r.status == 200):
                s.locator("main button.birincil").last.click()
        l = iste("/v1/tanimlar")["kontrolListeleri"]["forklift"]
        assert [m["metin"] for m in l[:2]] == ["Birinci madde A sekmesinde düzeldi", "İkinci madde B sekmesinde düzeldi"], l[:2]
        assert [{k: v for k, v in m.items() if k != "metin"} for m in l] == [{k: v for k, v in m.items() if k != "metin"} for m in once], "öteki alanlar değişmez"
        b.close()
    t.close()
print("İki sekme testi geçti.")
