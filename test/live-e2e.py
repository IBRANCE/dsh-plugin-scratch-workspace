"""Live end-to-end check for dsh-plugin-no-workspace.

Drives a running `dsh web` in a real browser: the old footer action is gone, one
click on the shipped New Session button opens a Session in a fresh scratch
directory with a usable composer, and no error reaches the console.

Usage: python3.11 test/live-e2e.py "<url-with-token>" [scratch-root]
"""
import os
import re
import sys

from playwright.sync_api import sync_playwright

base = sys.argv[1]
scratch_root = sys.argv[2] if len(sys.argv) > 2 else None
SCRATCH = re.compile(r"s-[0-9a-z]+-[0-9a-z]+")
EDITABLE = 'textarea, [contenteditable="true"]'


def dirs(root):
    return set(os.listdir(root)) if root and os.path.isdir(root) else set()


with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page(viewport={"width": 1400, "height": 900})
    msgs = []
    page.on("console", lambda m: msgs.append(f"{m.type}: {m.text}"))
    page.on("pageerror", lambda e: msgs.append(f"pageerror: {e}"))
    dialogs = []
    page.on("dialog", lambda d: (dialogs.append(d.type), d.dismiss()))
    page.goto(base, wait_until="domcontentloaded")
    page.wait_for_timeout(6000)

    # A fresh profile raises first-run overlays over the shell in sequence: the
    # "Preview Notice", then "Get started". Dismiss every layer before clicking.
    for _ in range(4):
        dismiss = page.get_by_role(
            "button",
            name=re.compile("^(Continue|Got it|Close|关闭|繼續|继续|閉じる|Cerrar|Fermer|Schließen|Закрыть|Fechar)$"),
        )
        if dismiss.count() == 0:
            break
        dismiss.first.click()
        page.wait_for_timeout(800)
    print("overlay masks left:", page.locator("[class*='_mask']").count())

    root = page.evaluate("() => window.__DSH_NO_WORKSPACE_ROOT__")
    print("published root:", root)
    print("old footer action count:", page.locator(".dshNoWorkspace_action").count())
    page.screenshot(path="/tmp/dsh-nows-before.png")

    # The shipped New Session button. Its hashed class always carries `newSession`.
    new_session = page.locator("button[class*='newSession']").first
    print("new-session button count:", page.locator("button[class*='newSession']").count())
    print("new-session aria-label:", new_session.get_attribute("aria-label"))
    print("before — editable:", page.locator(EDITABLE).count())

    before = dirs(scratch_root)
    new_session.click()
    page.wait_for_timeout(5000)

    body = " ".join(page.locator("body").inner_text().split())
    chip = sorted(set(SCRATCH.findall(body)))
    created = dirs(scratch_root) - before
    print("after — editable:", page.locator(EDITABLE).count())
    print("after — scratch name in page:", chip[:3])
    print("after — 'Choose a workspace' hero:", "Choose a workspace to start" in body)
    print("after — conversation session:", page.locator("[data-conversation-session]").first.get_attribute("data-conversation-session") if page.locator("[data-conversation-session]").count() else "none")
    print("new scratch directories on disk:", sorted(created)[:3])
    page.screenshot(path="/tmp/dsh-nows-after.png")

    # A second click is a second scratch Session, not the previous one.
    new_session.click()
    page.wait_for_timeout(5000)
    second = dirs(scratch_root) - before - created
    print("second click — new directories:", sorted(second)[:3])
    page.screenshot(path="/tmp/dsh-nows-second.png")

    print("dialogs:", dialogs)
    errs = [m for m in msgs if m.startswith("error") or m.startswith("pageerror")]
    print("console errors:", errs[:6])

    ok = (
        root is not None
        and page.locator(".dshNoWorkspace_action").count() == 0
        and page.locator(EDITABLE).count() > 0
        and not ("Choose a workspace to start" in body)
        and len(chip) > 0
        and (not scratch_root or len(created) == 1)
        and (not scratch_root or len(second) == 1)
        and len(errs) == 0
    )
    print("RESULT:", "PASS" if ok else "FAIL")
    browser.close()
    sys.exit(0 if ok else 1)
