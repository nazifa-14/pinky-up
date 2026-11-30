"""
Interactive CLI labeling helper.

Usage:
    python label_helper.py --input pairs.csv --output labeled.csv

Presents each unlabeled pair (or pairs with label=-1) one at a time.
Press 1 (match), 0 (different), s (skip), q (quit).
"""
from __future__ import annotations

import csv
import sys
from pathlib import Path

try:
    import argparse
except ImportError:
    print("argparse not available", file=sys.stderr)
    sys.exit(1)

COLUMNS_LABELER = [
    "group_key", "is_synthetic",
    "src_title", "src_brand", "src_category", "src_quantity_ml",
    "src_quantity_unit", "src_pack_count", "src_ingredients",
    "src_formulation", "src_packaging",
    "cand_title", "cand_brand", "cand_category", "cand_quantity_ml",
    "cand_quantity_unit", "cand_pack_count", "cand_ingredients",
    "cand_formulation", "cand_packaging",
    "label", "reason",
]


def _show(row: dict, index: int, total: int) -> None:
    print(f"\n--- Pair {index + 1}/{total} ---")
    print(f"Source   : {row['src_title']} | {row['src_brand']} | {row['src_category']}")
    print(f"           qty={row['src_quantity_ml']}{row['src_quantity_unit']} | ings={row['src_ingredients'][:80]}")
    print(f"Candidate: {row['cand_title']} | {row['cand_brand']} | {row['cand_category']}")
    print(f"           qty={row['cand_quantity_ml']}{row['cand_quantity_unit']} | ings={row['cand_ingredients'][:80]}")
    print(f"Current label: {row.get('label', '?')}  reason: {row.get('reason', '')}")
    print("  [1] match  [0] different  [s] skip  [q] quit")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--unlabeled-only", action="store_true",
                        help="Only show rows with no label (empty or -1)")
    args = parser.parse_args()

    rows = list(csv.DictReader(open(args.input, encoding="utf-8")))
    to_label = rows if not args.unlabeled_only else [
        r for r in rows if r.get("label", "") in ("", "-1")
    ]

    print(f"Loaded {len(rows)} rows; {len(to_label)} to label.")
    labeled_count = 0

    for i, row in enumerate(to_label):
        _show(row, i, len(to_label))
        while True:
            ch = input("  > ").strip().lower()
            if ch == "1":
                row["label"] = "1"
                row["reason"] = input("  reason (optional): ").strip() or row.get("reason", "human-label")
                labeled_count += 1
                break
            elif ch == "0":
                row["label"] = "0"
                row["reason"] = input("  reason (optional): ").strip() or row.get("reason", "human-label")
                labeled_count += 1
                break
            elif ch == "s":
                break
            elif ch == "q":
                print(f"Quitting. Labeled {labeled_count} pairs.")
                break
            else:
                print("  Enter 1, 0, s or q.")
        else:
            continue
        if ch == "q":
            break

    with open(args.output, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=COLUMNS_LABELER)
        writer.writeheader()
        writer.writerows(rows)
    print(f"Wrote {len(rows)} rows to {args.output} ({labeled_count} newly labeled).")


if __name__ == "__main__":
    main()
