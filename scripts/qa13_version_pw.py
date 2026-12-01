#!/usr/bin/env python3
"""qa13 — visual proof of the build-version badge (top right, next to the theme switch).

Checks on the join page (no API needed):
  1. desktop 1440x900: the badge sits in the corner to the LEFT of the theme
     switch, no overlap, full version text;
  2. phone 375x812: the short form is shown, nothing overflows the viewport
     and the page title does not slide under the corner;
  3. the switch still flips the theme with the badge in place.

Run: python scripts/qa13_version_pw.py  (serves frontend/dist on :8127)
"""
import subprocess
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1] / "frontend" / "dist"
PORT = 8127
OUT = Path("/home/z/my-project/download")


def main() -> int:
    server = subprocess.Popen(
        ["python3", "-m", "http.server", str(PORT), "--directory", str(ROOT), "--bind", "127.0.0.1"],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            page = browser.new_page(viewport={"width": 1440, "height": 900})
            page.goto(f"http://127.0.0.1:{PORT}/")
            page.wait_for_selector(".build-version")
            page.wait_for_selector(".theme-toggle")

            badge = page.locator(".build-version").bounding_box()
            toggle = page.locator(".theme-toggle").bounding_box()
            assert badge and toggle, "badge/toggle missing"
            full = page.locator(".bv-full").is_visible()
            short = page.locator(".bv-short").is_visible()
            assert full and not short, f"desktop must show the full form, got full={full} short={short}"
            assert badge["x"] + badge["width"] <= toggle["x"] + 2, "badge must sit left of the switch"
            assert badge["y"] < 40 and badge["y"] + badge["height"] > 0, "badge in the top band"
            overlap = not (
                badge["x"] + badge["width"] <= toggle["x"]
                or toggle["x"] + toggle["width"] <= badge["x"]
            )
            assert not overlap, "badge overlaps the theme switch"
            page.screenshot(path=str(OUT / "qa13-badge-desktop.png"))

            phone = browser.new_page(viewport={"width": 375, "height": 812})
            phone.goto(f"http://127.0.0.1:{PORT}/")
            phone.wait_for_selector(".build-version")
            b = phone.locator(".build-version").bounding_box()
            assert b and b["x"] >= 0 and b["x"] + b["width"] <= 375, f"badge overflows: {b}"
            assert phone.locator(".bv-short").is_visible() and not phone.locator(".bv-full").is_visible()
            h1 = phone.locator("h1").bounding_box()
            assert h1 and (h1["y"] >= b["y"] + b["height"] or h1["x"] + h1["width"] <= b["x"]), (
                f"h1 slides under the badge: h1={h1} badge={b}"
            )
            overflow = phone.evaluate("document.documentElement.scrollWidth > 375")
            assert not overflow, "horizontal scroll at 375px"
            phone.screenshot(path=str(OUT / "qa13-badge-phone.png"))

            page.locator(".theme-toggle").click()
            assert page.evaluate("document.documentElement.getAttribute('data-theme')") == "dark"
            still = page.locator(".build-version").is_visible()
            assert still, "badge disappeared with the theme flip"
            page.screenshot(path=str(OUT / "qa13-badge-dark.png"))
            browser.close()
        print("qa13 PASS: badge in the corner, short form on the phone, theme flip intact")
        return 0
    finally:
        server.terminate()


if __name__ == "__main__":
    sys.exit(main())
