#!/usr/bin/env python3
"""Açılışta düzen kayması (CLS): telefonda, yavaş ağda ve yavaş işlemcide ölçülür; yerelde hızlı açılışta görünmez.
Sınır 0,1 (Google'ın "iyi" eşiği); gece ölçümünün bütçesi 0,25. Kullanım: python3 tests/ekran/kayma_testi.py http://localhost:8082/"""
import sys
from playwright.sync_api import sync_playwright

SINIR = 0.1
DINLE = """window.__k = []; new PerformanceObserver(l => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__k.push({ v: e.value,
  n: (e.sources || []).map(s => (s.node && (s.node.id || s.node.nodeName)) + ' ' + Math.round(s.previousRect.y) + '→' + Math.round(s.currentRect.y)) }) })
  .observe({ type: 'layout-shift', buffered: true })"""

adres, hata = sys.argv[1], 0
with sync_playwright() as p:
    t = p.chromium.launch()
    for en, boy, dil in [(412, 823, "tr"), (412, 823, "en"), (1280, 900, "tr")]:
        b = t.new_context(viewport={"width": en, "height": boy}, is_mobile=en < 500, has_touch=en < 500)
        s = b.new_page()
        s.add_init_script(DINLE)
        c = b.new_cdp_session(s)
        c.send("Network.enable")
        c.send("Network.emulateNetworkConditions", {"offline": False, "latency": 150, "downloadThroughput": 1600 * 128, "uploadThroughput": 96000})
        c.send("Emulation.setCPUThrottlingRate", {"rate": 4})
        s.goto(f"{adres}?lang={dil}")
        s.wait_for_selector(".liste .satir", state="attached", timeout=60_000)  # veri geldi
        s.wait_for_timeout(1500)
        k = s.evaluate("window.__k")
        toplam = sum(x["v"] for x in k)
        kotu = toplam > SINIR
        hata += kotu
        print(f"{en} px {dil}: CLS {toplam:.3f}" + (f" SINIR AŞILDI: {max(k, key=lambda x: x['v'])['n']}" if kotu else ""))
        assert not s.locator("main > .yukleniyor").count(), "açılış iletisi kaldırılmadı"
        b.close()
    t.close()
sys.exit(1 if hata else 0)
