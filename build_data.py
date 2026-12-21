#!/usr/bin/env python3
"""Build cleaned JSON and JS data bundles from Dashboard Excel/CSV export."""

from __future__ import annotations

import json
import re
import sys
import zipfile
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from pathlib import Path
from collections import Counter

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
NS = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}


def col_idx(ref: str) -> int:
    m = re.match(r"([A-Z]+)", ref)
    res = 0
    for ch in m.group(1):
        res = res * 26 + (ord(ch) - 64)
    return res - 1


def excel_date(v) -> str:
    if isinstance(v, (int, float)):
        return (datetime(1899, 12, 30) + timedelta(days=int(v))).strftime("%Y-%m-%d")
    s = str(v or "").strip()
    m = re.match(r"^(\d{1,2})/(\d{1,2})/(\d{2,4})$", s)
    if m:
        d, mo, y = int(m.group(1)), int(m.group(2)), int(m.group(3))
        if y < 100:
            y += 2000
        return f"{y:04d}-{mo:02d}-{d:02d}"
    return s


def infer_cat(ig, ig2, cat_apple, desc, ig_desc):
    ig_s = str(ig or "").strip()
    ig2_s = str(ig2 or "").strip()
    ca_s = str(cat_apple or "").strip()
    du = str(desc or "").upper()
    idu = str(ig_desc or "").upper()

    if ca_s and ca_s != "#N/A":
        return (
            ig_s if ig_s and ig_s != "#N/A" else "Accessories",
            ig2_s if ig2_s and ig2_s != "#N/A" else "Accessories",
            ca_s,
        )
    if du.startswith("PO "):
        return "PO", "PO", "iPhone"
    if "TECPRO" in du or "REPCONT" in idu:
        return "Boltech", "Boltech", "Other"
    if "SP-POSTPAID" in idu or "SP-PREPAID" in idu:
        return "Operator", "Operator", "Other"
    if "IPHONE" in du and not any(k in du for k in ("CASE", "TG ", "GLASS", "TEMPERED", "COVER", "SKIN", "CABLE", "ADAPTER", "RING", "LENS")):
        return "Device", "Handphone", "iPhone"
    if "IPAD" in du and not any(k in du for k in ("CASE", "TG ", "GLASS", "PENCIL", "KEYBOARD", "FOLIO", "COVER")):
        return "Device", "Tablet", "iPad"
    if ("MACBOOK" in du or du.startswith("MBA ") or du.startswith("MBP ")) and not any(k in du for k in ("CASE", "SLEEVE", "HUB", "ADAPTER")):
        return "Device", "Laptop", "MacBook"
    if ("APPLE WATCH" in du or du.startswith("AW ")) and not any(k in du for k in ("BAND", "STRAP", "CASE", "TG ", "CHARGER")):
        return "Device", "IOT", "Watch"
    return "Accessories", "Accessories", "Accessories"


def detect_pillar(brand, desc, ig, ig_desc, ca) -> str:
    bu = str(brand or "").upper()
    du = str(desc or "").upper()
    idu = str(ig_desc or "").upper()

    if ig == "Boltech" or "TECPRO" in bu or "TECPRO" in du or "REPCONT" in idu:
        return "Boltech"
    if "MEDPOIN" in bu or du.startswith("MED "):
        return "Medpoin"
    if ig == "Operator" or "SP-POSTPAID" in idu or "SP-PREPAID" in idu:
        if "TELKOMSEL" in bu or "TSEL" in idu or "HALO" in du or "SIMPATI" in du:
            return "Telkomsel"
        if "INDOSAT" in bu or "ISAT" in idu or "PLATINUM" in du or "IM3" in du:
            return "Indosat"
        if "XL" in bu or "XL" in idu or "MYPRIO" in du:
            return "XL"
        return "Operator Other"
    if ca in ("MacBook", "iMac"):
        return "MacBook"
    if ca == "iPad":
        return "iPad"
    if ca == "iPhone":
        return "iPhone"
    if ca == "Watch":
        return "Watch"
    return "Accessories"


def parse_xlsx(xlsx_path: Path):
    with zipfile.ZipFile(xlsx_path) as z:
        ss = []
        if "xl/sharedStrings.xml" in z.namelist():
            root = ET.fromstring(z.read("xl/sharedStrings.xml"))
            for si in root.findall("m:si", NS):
                ss.append("".join(t.text or "" for t in si.findall(".//m:t", NS)))

        sheet_root = ET.fromstring(z.read("xl/worksheets/sheet1.xml"))
        rows = []
        for row in sheet_root.findall(".//m:sheetData/m:row", NS):
            d = {}
            for c in row.findall("m:c", NS):
                t = c.attrib.get("t")
                v = c.find("m:v", NS)
                if v is None:
                    continue
                val = v.text
                if t == "s":
                    d[col_idx(c.attrib["r"])] = ss[int(val)]
                elif t == "str":
                    d[col_idx(c.attrib["r"])] = val
                else:
                    try:
                        d[col_idx(c.attrib["r"])] = float(val)
                    except (ValueError, TypeError):
                        d[col_idx(c.attrib["r"])] = val
            rows.append(d)
    return rows


def main():
    if len(sys.argv) < 2:
        raise SystemExit("Usage: build_data.py <path-to-dashboard.xlsx>")
    xlsx_path = Path(sys.argv[1])
    rows = parse_xlsx(xlsx_path)
    records = []
    fixed_gross_count = 0
    inferred_cat_count = 0

    for r in rows[1:]:
        if not r.get(7):
            continue
        date_str = excel_date(r.get(7))
        if not re.match(r"^\d{4}-\d{2}-\d{2}$", date_str):
            continue
        ero = re.sub(r"^\d+\s*-\s*", "", str(r.get(5, "")).strip())
        qty = int(round(r.get(16, 0))) if isinstance(r.get(16), (int, float)) else 0
        price = round(r.get(17, 0)) if isinstance(r.get(17), (int, float)) else 0
        disc = round(r.get(18, 0)) if isinstance(r.get(18), (int, float)) else 0
        srp = round(r.get(19, 0)) if isinstance(r.get(19), (int, float)) else 0
        raw_g = r.get(20)
        fixed = 0
        if isinstance(raw_g, (int, float)):
            gross = round(raw_g)
        else:
            gross = round(srp / 1.11)
            fixed = 1
            fixed_gross_count += 1

        orig_ig = str(r.get(24, "")).strip()
        orig_ca = str(r.get(26, "")).strip()
        if orig_ig == "#N/A" or orig_ca == "#N/A":
            inferred_cat_count += 1

        brand = str(r.get(13, "")).strip()
        desc = str(r.get(15, "")).strip()
        ig_desc = str(r.get(12, "")).strip()
        type2 = str(r.get(23, "")).strip() or desc
        ig, ig2, ca = infer_cat(orig_ig, r.get(25), orig_ca, desc, ig_desc)
        pillar = detect_pillar(brand, desc, ig, ig_desc, ca)

        # Compact schema:
        # [date, pos, ero, brand, desc, type2, qty, price, disc, srp, gross, ig, ca, pillar, remark, fixed]
        records.append([
            date_str,
            str(r.get(6, "")).strip(),
            ero,
            brand,
            desc,
            type2,
            qty,
            price,
            disc,
            srp,
            gross,
            ig,
            ca,
            pillar,
            str(r.get(21, "")).strip(),
            fixed,
        ])

    # Sort chronologically then by POS
    records.sort(key=lambda x: (x[0], x[1]))

    months = sorted({r[0][:7] for r in records})
    latest_date = max(r[0] for r in records)

    payload = {
        "meta": {
            "storeName": "iBox Lippo Plaza Kendari",
            "siteCode": "X089",
            "orgName": "PT. Data Citra Mandiri",
            "source": "Google Sheets — Dashboard",
            "spreadsheetId": "1oOqQJw0H3hk3Za1bTrgevljFBx2BGJWWjJXVZfJzZJQ",
            "generatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "totalRows": len(records),
            "fixedGrossRows": fixed_gross_count,
            "inferredCategoryRows": inferred_cat_count,
            "months": months,
            "defaultMonth": months[-1],
            "latestDate": latest_date,
        },
        "fields": [
            "date", "pos", "ero", "brand", "desc", "type2",
            "qty", "price", "disc", "srp", "gross", "ig",
            "ca", "pillar", "remark", "fixed",
        ],
        "records": records,
    }

    default_config = {
        "version": 1,
        "storeName": "iBox Lippo Plaza Kendari",
        "siteCode": "X089",
        "sheetSyncUrl": "",
        "metricMode": "gross",
        "includeInactiveInReport": True,
        "monthlyTarget": 10643881000,
        "pillarTargets": {
            "iPhone": 9303531000,
            "MacBook": 133314000,
            "iPad": 155675000,
            "Watch": 170245000,
            "Boltech": 237780000,
            "Medpoin": 20000000,
            "Telkomsel": 42957000,
            "Indosat": 45851000,
            "XL": 34463000,
        },
        "staff": [
            {
                "id": "ayu-andira",
                "name": "Ayu Andira",
                "role": "Senior ERO · Store Specialist",
                "weight": 22,
                "active": True,
                "photo": "https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?auto=format&fit=crop&w=400&q=80",
            },
            {
                "id": "muh-adel-yaumil-awal",
                "name": "Muh Adel Yaumil Awal",
                "role": "ERO · Product Advisor",
                "weight": 21,
                "active": True,
                "photo": "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=400&q=80",
            },
            {
                "id": "romin",
                "name": "Romin",
                "role": "ERO · Product Advisor",
                "weight": 21,
                "active": True,
                "photo": "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=400&q=80",
            },
            {
                "id": "widyasari-solihin-putri",
                "name": "Widyasari Solihin Putri",
                "role": "ERO · Customer Consultant",
                "weight": 20,
                "active": True,
                "photo": "https://images.unsplash.com/photo-1580489944761-15a19d654956?auto=format&fit=crop&w=400&q=80",
            },
            {
                "id": "fidyah-ananda-alasror",
                "name": "Fidyah Ananda Al'Asror",
                "role": "ERO · Sales Associate",
                "weight": 16,
                "active": True,
                "photo": "https://images.unsplash.com/photo-1567532939604-b6b5b0db2604?auto=format&fit=crop&w=400&q=80",
            },
        ],
    }

    DATA_DIR.mkdir(parents=True, exist_ok=True)
    json_path = DATA_DIR / "dashboard-data.json"
    cfg_path = DATA_DIR / "default-config.json"
    js_path = DATA_DIR / "initial-data.js"

    json_text = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    cfg_text = json.dumps(default_config, ensure_ascii=False, indent=2)

    json_path.write_text(json_text, encoding="utf-8")
    cfg_path.write_text(cfg_text, encoding="utf-8")
    js_path.write_text(
        f"window.__IBOX_INITIAL_DATA__={json_text};\nwindow.__IBOX_DEFAULT_CONFIG__={cfg_text};\n",
        encoding="utf-8",
    )

    print(f"Wrote {json_path} ({len(json_text)/1024:.1f} KB)")
    print(f"Wrote {cfg_path} ({len(cfg_text)/1024:.1f} KB)")
    print(f"Wrote {js_path} ({js_path.stat().st_size/1024:.1f} KB)")
    print("Dec 2026 pillar check:")
    for p in ("iPhone", "MacBook", "iPad", "Watch", "Boltech", "Medpoin", "Telkomsel", "Indosat", "XL", "Accessories"):
        sub = [x for x in records if x[0].startswith("2026-12") and x[13] == p]
        print(f"  {p:12s}: qty={sum(x[6] for x in sub):4d}  gross={sum(x[10] for x in sub):>14,.0f}  srp={sum(x[9] for x in sub):>14,.0f}")


if __name__ == "__main__":
    main()
