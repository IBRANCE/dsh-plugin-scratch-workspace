"""Negative live check for dsh-plugin-no-workspace, run after uninstalling it.

Confirms the plugin leaves nothing behind: the page publishes no scratch root,
and the shipped New Session opens a Session in the current Workspace instead of
creating a scratch directory. The Session that already exists is reused, so the
scratch directory tree does not change.

Usage: python3.11 test/live-e2e-uninstalled.py "<url-with-token>" <scratch-root>
"""
import os
import re
import sys

from playwright.sync_api import sync_playwright

base = sys.argv[1]
scratch_root = sys.argv[2]
EDITABLE = 'textarea, [contenteditable="true"]'


def dirs(root):
    return set(os.listdir(root)) if os.path.isdir(root) else set()


with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page(viewport={"width": 1400, "height": 900})
    msgs = []
    page.on("console", lambda m: msgs.append(f"{m.type}: {m.text}"))
    page.on("pageerror", lambda e: msgs.append(f"pageerror: {e}"))
    page.goto(base, wait_until="domcontentloaded")
    page.wait_for_timeout(6000)

    # A fresh profile raises first-run overlays in sequence: the Preview Notice,
    # then Get started. Dismiss every layer before clicking.
    for _ in range(4):
        dismiss = page.get_by_role(
            "button",
            name=re.compile("^(Continue|Got it|Close|关闭|繼續|继续|閉じる|Cerrar|Fermer|Schließen|Закрыть|Fechar)$"),
        )
        if dismiss.count() == 0:
            break
        dismiss.first.click()
        page.wait_for_timeout(800)

    published = page.evaluate("() => window.__DSH_NO_WORKSPACE_ROOT__")
    print("published root:", published)
    before = dirs(scratch_root)
    page.locator("button[class*='newSession']").first.click()
    page.wait_for_timeout(5000)
    created = dirs(scratch_root) - before
    print("new scratch directories on disk:", sorted(created))
    print("composer visible:", page.locator(EDITABLE).count() > 0)
    errs = [m for m in msgs if m.startswith("error") or m.startswith("pageerror")]
    print("console errors:", errs[:6])

    ok = published is None and len(created) == 0 and page.locator(EDITABLE).count() > 0 and len(errs) == 0
    print("RESULT:", "PASS" if ok else "FAIL")
    page.screenshot(path="/tmp/dsh-nows-uninstalled.png")
    browser.close()
    sys.exit(0 if ok else 1)
