#!/usr/bin/env python3
"""
Scholar Citation Updater for Dr. Fran Casino
Fetches live citations, h-index, and i10-index from Google Scholar
(with OpenAlex fallback) and updates js/data.js, js/main.js, and index.html.
Can be triggered manually or run via scheduled GitHub Actions.
"""

import re
import json
import urllib.request
import sys
import os
from datetime import datetime

SCHOLAR_USER_ID = "YzfuK8AAAAAJ"
ORCID = "0000-0003-4296-2876"
ROOT_DIR = os.path.join(os.path.dirname(__file__), "..")
DATA_JS_PATH = os.path.join(ROOT_DIR, "js", "data.js")
MAIN_JS_PATH = os.path.join(ROOT_DIR, "js", "main.js")
INDEX_HTML_PATH = os.path.join(ROOT_DIR, "index.html")

MONTHS_EN = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"
]
MONTHS_ES = [
    "enero", "febrero", "marzo", "abril", "mayo", "junio",
    "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"
]


def fetch_metrics():
    """Fetches citation metrics from Google Scholar first, falling back to OpenAlex."""
    citations = None
    h_index = None
    i10_index = None
    source = None

    # Primary Method: Scrape public Google Scholar profile
    try:
        scholar_url = f"https://scholar.google.com/citations?user={SCHOLAR_USER_ID}&hl=en"
        req = urllib.request.Request(scholar_url, headers={
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
            "Accept-Language": "en-US,en;q=0.9"
        })
        with urllib.request.urlopen(req, timeout=12) as response:
            html = response.read().decode("utf-8", errors="ignore")
            c_match = re.search(r'Citations</a></td><td class="gsc_rsb_std">(\d+)</td>', html)
            h_match = re.search(r'h-index</a></td><td class="gsc_rsb_std">(\d+)</td>', html)
            i10_match = re.search(r'i10-index</a></td><td class="gsc_rsb_std">(\d+)</td>', html)
            if c_match:
                citations = int(c_match.group(1))
                h_index = int(h_match.group(1)) if h_match else None
                i10_index = int(i10_match.group(1)) if i10_match else None
                source = "Google Scholar"
                print(f"[Google Scholar] Citations = {citations}, h-index = {h_index}, i10-index = {i10_index}")
    except Exception as e:
        print(f"[Google Scholar] Scrape failed: {e}")

    # Fallback Method: OpenAlex API by ORCID
    if not citations:
        try:
            url = f"https://api.openalex.org/authors/https://orcid.org/{ORCID}"
            req = urllib.request.Request(url, headers={
                "User-Agent": "AcademicPortfolioBot/1.0 (mailto:franciscojose.casino@urv.cat)"
            })
            with urllib.request.urlopen(req, timeout=12) as response:
                if response.status == 200:
                    data = json.loads(response.read().decode("utf-8"))
                    citations = data.get("cited_by_count")
                    stats = data.get("summary_stats", {})
                    h_index = stats.get("h_index")
                    i10_index = stats.get("i10_index")
                    source = "OpenAlex"
                    print(f"[OpenAlex] Citations = {citations}, h-index = {h_index}, i10-index = {i10_index}")
        except Exception as e:
            print(f"[OpenAlex] Error or timeout: {e}")

    return citations, h_index, i10_index, source


def update_files(citations, h_index, i10_index, source):
    """Updates metrics in js/data.js, js/main.js, and index.html while preserving formatting."""
    if not os.path.exists(DATA_JS_PATH):
        print(f"Error: {DATA_JS_PATH} not found.")
        sys.exit(1)

    now = datetime.now()
    month_en = f"{MONTHS_EN[now.month - 1]} {now.year}"
    month_es = f"{MONTHS_ES[now.month - 1]} de {now.year}"

    with open(DATA_JS_PATH, "r", encoding="utf-8") as f:
        content = f.read()

    curr_match = re.search(r'\{ id: "citations", val: (\d+),', content)
    current_cites = int(curr_match.group(1)) if curr_match else 0

    if source == "OpenAlex" and citations and citations < current_cites:
        print(f"[Notice] OpenAlex citations ({citations}) < current ({current_cites}); preserving current values.")
        return

    updated = False

    if citations and citations > 0:
        content, count = re.subn(r'(\{ id: "citations", val: )(\d+)(,)', rf'\g<1>{citations}\g<3>', content)
        updated = updated or (count > 0)

    if h_index and h_index > 0:
        content, count = re.subn(r'(\{ id: "hindex", val: )(\d+)(,)', rf'\g<1>{h_index}\g<3>', content)
        updated = updated or (count > 0)

    if i10_index and i10_index > 0:
        content, count = re.subn(r'(\{ id: "i10", val: )(\d+)(,)', rf'\g<1>{i10_index}\g<3>', content)
        updated = updated or (count > 0)

    if citations and h_index:
        formatted = f"{citations:,}"
        content = re.sub(
            r'(id:\s*"scholar"[\s\S]*?metric:\s*")[^"]*(")',
            rf'\g<1>{formatted} citations · h-index {h_index}\g<2>',
            content
        )

    content = re.sub(
        r'Verified against Google Scholar \(user=YzfuK8AAAAAJ, [^)]+\)',
        f'Verified against Google Scholar (user=YzfuK8AAAAAJ, {month_en})',
        content
    )

    if updated:
        with open(DATA_JS_PATH, "w", encoding="utf-8") as f:
            f.write(content)
        print(f"Successfully updated js/data.js ({source}: {citations}, h={h_index}, i10={i10_index})")

    # Update js/main.js
    if os.path.exists(MAIN_JS_PATH):
        with open(MAIN_JS_PATH, "r", encoding="utf-8") as f:
            main_content = f.read()
        main_content = re.sub(
            r'(metricsNote:\s*")Google Scholar · [^"]*(")',
            rf'\g<1>Google Scholar · {month_en}\g<2>',
            main_content,
            count=1
        )
        main_content = re.sub(
            r'(metricsNote:\s*")Google Scholar · [a-záéíóú]+ de \d{4}[^"]*(")',
            rf'\g<1>Google Scholar · {month_es}\g<2>',
            main_content,
            count=1
        )
        with open(MAIN_JS_PATH, "w", encoding="utf-8") as f:
            f.write(main_content)
        print("Successfully updated js/main.js")

    # Update index.html
    if os.path.exists(INDEX_HTML_PATH):
        with open(INDEX_HTML_PATH, "r", encoding="utf-8") as f:
            html = f.read()
        if citations and citations > 0:
            formatted = f"{citations:,}"
            html = re.sub(
                r'(<p class="metric__value" data-target=")\d+(" data-prefix="\+">\+)[\d,]+(</p>\s*<p class="metric__label" data-i18n="metricCitations">)',
                rf'\g<1>{citations}\g<2>{formatted}\g<3>',
                html
            )
        if h_index and h_index > 0:
            html = re.sub(
                r'(<p class="metric__value" data-target=")\d+(" data-prefix="">)\d+(</p>\s*<p class="metric__label" data-i18n="metricHIndex">)',
                rf'\g<1>{h_index}\g<2>{h_index}\g<3>',
                html
            )
        if i10_index and i10_index > 0:
            html = re.sub(
                r'(<p class="metric__value" data-target=")\d+(" data-prefix="">)\d+(</p>\s*<p class="metric__label" data-i18n="metricI10">)',
                rf'\g<1>{i10_index}\g<2>{i10_index}\g<3>',
                html
            )
        html = re.sub(
            r'(<span data-i18n="metricsNote">)[\s\S]*?(</span>)',
            rf'\g<1>Google Scholar · {month_en}\g<2>',
            html
        )
        with open(INDEX_HTML_PATH, "w", encoding="utf-8") as f:
            f.write(html)
        print("Successfully updated index.html")


if __name__ == "__main__":
    cits, h, i10, src = fetch_metrics()
    if cits or h:
        update_files(cits, h, i10, src)
    else:
        print("Could not retrieve newer metrics. Existing values preserved.")
