"""
Export labeled pairs from saved comparison reports.

Usage:
    python export_data.py --reports-dir /path/to/reports --out pairs.csv

Reports are JSON files matching the ComparisonReport schema
(src/core/evidenceTypes.ts).  Each saved report already contains
the feedback signal ('looks-right' | 'not-a-match') stored alongside
the report in chrome.storage, but since we cannot read chrome.storage
from Python, we fall back to treating "sameBrandCandidates with
comparability.verdict == 'comparable'" as label=1, and those with
verdict in {'not-comparable', 'not-enough-information'} and no
match as label=0.

For real labeling, use label_helper.py to review the exported CSV.
"""
from __future__ import annotations

import argparse
import csv
import json
import os
import sys
from pathlib import Path

from schema import PairRecord, ProductAttributes


def _product_from_snapshot(snapshot: dict, normalized: dict | None = None) -> ProductAttributes:
    raw = snapshot.get("rawProduct", {})
    norm = snapshot.get("normalizedProduct", normalized or {})

    brand = None
    if norm.get("brand"):
        brand = norm["brand"].get("value") or raw.get("brand")
    else:
        brand = raw.get("brand")

    category = None
    if norm.get("category"):
        category = norm["category"].get("value") or raw.get("category")

    quantity_ml = None
    quantity_unit = None
    pack_count = None
    if norm.get("quantity"):
        q = norm["quantity"]
        total = q.get("total", {})
        quantity_ml = total.get("value")
        quantity_unit = total.get("unit")
        pack_count = q.get("packCount")

    ingredients: list[str] = []
    if norm.get("ingredients"):
        for ing in norm["ingredients"]:
            canon = ing.get("identity", {}).get("canonicalName")
            if canon:
                ingredients.append(canon)

    formulation = None
    if norm.get("formulation"):
        formulation = norm["formulation"].get("value") or raw.get("formulation")
    packaging = None
    if norm.get("packaging"):
        packaging = norm["packaging"].get("value") or raw.get("packaging")

    title = None
    if norm.get("title"):
        title = norm["title"].get("value") or raw.get("title")
    else:
        title = raw.get("title")

    return ProductAttributes(
        title=title,
        brand=brand,
        category=category,
        quantity_ml=float(quantity_ml) if quantity_ml is not None else None,
        quantity_unit=quantity_unit,
        pack_count=int(pack_count) if pack_count else 1,
        ingredients=ingredients,
        formulation=formulation,
        packaging=packaging,
    )


def report_to_pairs(report: dict) -> list[PairRecord]:
    pairs: list[PairRecord] = []
    snapshots = {s["id"]: s for s in report.get("productSnapshots", [])}
    source_id = report.get("sourceProductSnapshotId")
    if not source_id or source_id not in snapshots:
        return pairs

    source_snap = snapshots[source_id]
    source_attrs = _product_from_snapshot(source_snap)
    source_title = source_attrs.title or report.get("id", "?")

    for group in ("sameBrandCandidates", "crossBrandCandidates"):
        for cand in report.get(group, []):
            snap_id = cand.get("productSnapshotId")
            if not snap_id or snap_id not in snapshots:
                continue
            cand_snap = snapshots[snap_id]
            cand_attrs = _product_from_snapshot(cand_snap)
            verdict = cand.get("comparability", {}).get("verdict", "")
            if verdict == "comparable":
                label = 1
                reason = f"verdict=comparable ({group})"
            elif verdict in ("not-comparable", "not-enough-information"):
                label = 0
                reason = f"verdict={verdict} ({group})"
            else:
                # partly-comparable — skip; ambiguous for binary label
                continue

            pairs.append(PairRecord(
                source=source_attrs,
                candidate=cand_attrs,
                label=label,
                reason=reason,
                group_key=source_title,
                is_synthetic=False,
            ))
    return pairs


def _attrs_to_row(attrs: ProductAttributes) -> dict:
    return {
        "title": attrs.title or "",
        "brand": attrs.brand or "",
        "category": attrs.category or "",
        "quantity_ml": attrs.quantity_ml if attrs.quantity_ml is not None else "",
        "quantity_unit": attrs.quantity_unit or "",
        "pack_count": attrs.pack_count or 1,
        "ingredients": "|".join(attrs.ingredients),
        "formulation": attrs.formulation or "",
        "packaging": attrs.packaging or "",
    }


COLUMNS = [
    "group_key", "is_synthetic",
    "src_title", "src_brand", "src_category", "src_quantity_ml",
    "src_quantity_unit", "src_pack_count", "src_ingredients", "src_formulation", "src_packaging",
    "cand_title", "cand_brand", "cand_category", "cand_quantity_ml",
    "cand_quantity_unit", "cand_pack_count", "cand_ingredients", "cand_formulation", "cand_packaging",
    "label", "reason",
]


def pairs_to_rows(pairs: list[PairRecord]) -> list[dict]:
    rows = []
    for p in pairs:
        s = _attrs_to_row(p.source)
        c = _attrs_to_row(p.candidate)
        rows.append({
            "group_key": p.group_key,
            "is_synthetic": int(p.is_synthetic),
            "src_title": s["title"], "src_brand": s["brand"], "src_category": s["category"],
            "src_quantity_ml": s["quantity_ml"], "src_quantity_unit": s["quantity_unit"],
            "src_pack_count": s["pack_count"], "src_ingredients": s["ingredients"],
            "src_formulation": s["formulation"], "src_packaging": s["packaging"],
            "cand_title": c["title"], "cand_brand": c["brand"], "cand_category": c["category"],
            "cand_quantity_ml": c["quantity_ml"], "cand_quantity_unit": c["quantity_unit"],
            "cand_pack_count": c["pack_count"], "cand_ingredients": c["ingredients"],
            "cand_formulation": c["formulation"], "cand_packaging": c["packaging"],
            "label": p.label,
            "reason": p.reason,
        })
    return rows


def main() -> None:
    parser = argparse.ArgumentParser(description="Export pairs CSV from ComparisonReport JSON files")
    parser.add_argument("--reports-dir", required=True)
    parser.add_argument("--out", default="pairs.csv")
    args = parser.parse_args()

    reports_dir = Path(args.reports_dir)
    all_pairs: list[PairRecord] = []
    for path in sorted(reports_dir.glob("*.json")):
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            pairs = report_to_pairs(data)
            all_pairs.extend(pairs)
            if pairs:
                print(f"  {path.name}: {len(pairs)} pairs")
        except Exception as exc:
            print(f"  SKIP {path.name}: {exc}", file=sys.stderr)

    if not all_pairs:
        print("No pairs extracted. Verify --reports-dir contains ComparisonReport JSON files.")
        sys.exit(1)

    rows = pairs_to_rows(all_pairs)
    with open(args.out, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=COLUMNS)
        writer.writeheader()
        writer.writerows(rows)

    print(f"Exported {len(rows)} pairs → {args.out}")


if __name__ == "__main__":
    main()
