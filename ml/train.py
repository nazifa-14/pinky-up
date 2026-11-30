"""
Train a logistic regression match-strength classifier and export
JSON coefficients for TypeScript inference.

Usage:
    python train.py --input pairs.csv --output ../src/ml/coefficients.json

If the input CSV has fewer than 150 real (non-synthetic) pairs, the script
prints a clear warning, generates SYNTHETIC pairs to fill the gap, and marks
all metrics with [SYNTHETIC DATA — not real performance].
"""
from __future__ import annotations

import argparse
import csv
import json
import sys
from pathlib import Path

import numpy as np
from sklearn.calibration import CalibratedClassifierCV
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import GroupShuffleSplit
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

from schema import PairRecord, ProductAttributes
from features import extract_features, FEATURE_NAMES
from synthetic_pairs import generate_synthetic_pairs

SEED = 42
MIN_REAL_PAIRS = 150


def load_pairs_from_csv(path: Path) -> list[PairRecord]:
    pairs: list[PairRecord] = []
    for row in csv.DictReader(open(path, encoding="utf-8")):
        label = row.get("label", "")
        if label not in ("0", "1"):
            continue

        def _ings(s: str) -> list[str]:
            return [x for x in s.split("|") if x] if s else []

        def _float(s: str):
            try:
                return float(s) if s else None
            except ValueError:
                return None

        def _int(s: str):
            try:
                return int(s) if s else 1
            except ValueError:
                return 1

        src = ProductAttributes(
            title=row.get("src_title") or None,
            brand=row.get("src_brand") or None,
            category=row.get("src_category") or None,
            quantity_ml=_float(row.get("src_quantity_ml", "")),
            quantity_unit=row.get("src_quantity_unit") or None,
            pack_count=_int(row.get("src_pack_count", "1")),
            ingredients=_ings(row.get("src_ingredients", "")),
            formulation=row.get("src_formulation") or None,
            packaging=row.get("src_packaging") or None,
        )
        cand = ProductAttributes(
            title=row.get("cand_title") or None,
            brand=row.get("cand_brand") or None,
            category=row.get("cand_category") or None,
            quantity_ml=_float(row.get("cand_quantity_ml", "")),
            quantity_unit=row.get("cand_quantity_unit") or None,
            pack_count=_int(row.get("cand_pack_count", "1")),
            ingredients=_ings(row.get("cand_ingredients", "")),
            formulation=row.get("cand_formulation") or None,
            packaging=row.get("cand_packaging") or None,
        )
        pairs.append(PairRecord(
            source=src,
            candidate=cand,
            label=int(label),
            reason=row.get("reason", ""),
            group_key=row.get("group_key", ""),
            is_synthetic=row.get("is_synthetic", "0") == "1",
        ))
    return pairs


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True, help="Labeled CSV from export_data.py / label_helper.py")
    parser.add_argument("--output", default="../src/ml/coefficients.json")
    args = parser.parse_args()

    pairs = load_pairs_from_csv(Path(args.input))
    real_pairs = [p for p in pairs if not p.is_synthetic]
    synthetic_warning = len(real_pairs) < MIN_REAL_PAIRS

    if synthetic_warning:
        n_needed = MIN_REAL_PAIRS - len(real_pairs)
        print(
            f"\n[WARNING] Only {len(real_pairs)} real labeled pairs found (need {MIN_REAL_PAIRS}).\n"
            f"  Generating {n_needed} SYNTHETIC pairs for pipeline demonstration only.\n"
            f"  SYNTHETIC DATA — metrics below are NOT real performance figures.\n",
            file=sys.stderr,
        )
        pairs.extend(generate_synthetic_pairs(n_match=n_needed // 2, n_different=n_needed - n_needed // 2))

    X = np.array([extract_features(p) for p in pairs], dtype=np.float64)
    y = np.array([p.label for p in pairs], dtype=np.int32)
    groups = np.array([p.group_key for p in pairs])

    # Group-aware train/test split (source products don't leak across folds)
    gss = GroupShuffleSplit(n_splits=1, test_size=0.2, random_state=SEED)
    train_idx, test_idx = next(gss.split(X, y, groups=groups))
    X_train, y_train = X[train_idx], y[train_idx]
    X_test, y_test = X[test_idx], y[test_idx]

    pipe = Pipeline([
        ("scaler", StandardScaler()),
        ("clf", CalibratedClassifierCV(
            LogisticRegression(max_iter=1000, random_state=SEED, class_weight="balanced"),
            cv=3,
            method="sigmoid",
        )),
    ])
    pipe.fit(X_train, y_train)

    # --- Evaluation ---
    from sklearn.metrics import classification_report, brier_score_loss
    y_pred = pipe.predict(X_test)
    y_prob = pipe.predict_proba(X_test)[:, 1]

    tag = "[SYNTHETIC DATA — not real performance]\n" if synthetic_warning else ""
    report = classification_report(y_test, y_pred, target_names=["different", "same/variant"])
    brier = brier_score_loss(y_test, y_prob)
    print(f"\n{tag}Test set ({len(X_test)} pairs):\n{report}")
    print(f"Brier score (calibration): {brier:.4f}")

    # Variant false-match rate: pairs labeled as different but predicted as match
    different_mask = y_test == 0
    if different_mask.sum() > 0:
        false_match_rate = (y_pred[different_mask] == 1).mean()
        print(f"False-match rate on 'different' pairs: {false_match_rate:.4f}")

    # --- Export coefficients ---
    # For inference in TypeScript we need:
    # 1. The scaler parameters (mean, scale)
    # 2. The logistic regression coefficients and intercept
    # CalibratedClassifierCV wraps estimators; extract the base LR from the first calibrated estimator
    scaler: StandardScaler = pipe.named_steps["scaler"]
    calibrated = pipe.named_steps["clf"]

    # Average coefficients across calibration folds for a single representative vector
    coef_list = []
    intercept_list = []
    for est in calibrated.calibrated_classifiers_:
        base = est.estimator
        coef_list.append(base.coef_[0].tolist())
        intercept_list.append(float(base.intercept_[0]))
    coef_mean = np.mean(coef_list, axis=0).tolist()
    intercept_mean = float(np.mean(intercept_list))

    out = {
        "schemaVersion": 1,
        "features": FEATURE_NAMES,
        "scaler": {
            "mean": scaler.mean_.tolist(),
            "scale": scaler.scale_.tolist(),
        },
        "logisticRegression": {
            "coefficients": coef_mean,
            "intercept": intercept_mean,
        },
        "metadata": {
            "trainSize": int(len(X_train)),
            "testSize": int(len(X_test)),
            "realPairs": len(real_pairs),
            "syntheticPairs": len(pairs) - len(real_pairs),
            "syntheticWarning": synthetic_warning,
            "seed": SEED,
        },
    }

    out_path = Path(args.output)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(out, indent=2))
    print(f"\nCoefficients exported → {out_path}")
    if synthetic_warning:
        print("[SYNTHETIC DATA] Re-train with real labeled data before using in production.")


if __name__ == "__main__":
    main()
