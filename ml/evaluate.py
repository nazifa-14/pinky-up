"""
Evaluate the rules engine and optionally a trained model on a test CSV.

Usage:
    # Rules baseline only:
    python evaluate.py --input test_pairs.csv

    # Rules + model:
    python evaluate.py --input test_pairs.csv --coefficients ../src/ml/coefficients.json
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np
from sklearn.metrics import classification_report, brier_score_loss

from train import load_pairs_from_csv
from features import extract_features, FEATURE_NAMES


# ---------------------------------------------------------------------------
# Rules engine baseline (mirrors comparability.ts heuristics, simplified)
# ---------------------------------------------------------------------------

def rules_predict(features: list[float]) -> int:
    """
    Simplified rules baseline:
    - If brand_exact == 0 and brand_fuzzy < 0.5: different
    - If category_match == 0 (both known): different
    - Else: score >= 0.5 → match
    """
    feat = dict(zip(FEATURE_NAMES, features))
    if feat["brand_exact"] == 0 and feat["brand_fuzzy"] < 0.5:
        return 0
    if feat["category_match"] == 0 and feat.get("quantity_available", 0) == 1:
        return 0
    score = (
        0.35 * feat["title_bigram_jaccard"]
        + 0.20 * feat["brand_exact"]
        + 0.10 * feat["brand_fuzzy"]
        + 0.10 * feat["category_match"]
        + 0.10 * feat["quantity_ratio"] * feat["quantity_available"]
        + 0.10 * feat["ingredient_jaccard"]
        + 0.05 * feat["formulation_match"]
    )
    return 1 if score >= 0.45 else 0


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True)
    parser.add_argument("--coefficients", default=None)
    args = parser.parse_args()

    pairs = load_pairs_from_csv(Path(args.input))
    if not pairs:
        print("No labeled pairs found in input.", file=sys.stderr)
        sys.exit(1)

    X = np.array([extract_features(p) for p in pairs], dtype=np.float64)
    y = np.array([p.label for p in pairs])

    # Rules baseline
    rules_pred = np.array([rules_predict(extract_features(p)) for p in pairs])
    print(f"\n=== Rules engine baseline ({len(pairs)} pairs) ===")
    print(classification_report(y, rules_pred, target_names=["different", "same/variant"]))

    # ML model
    if args.coefficients:
        coeff = json.loads(Path(args.coefficients).read_text())
        mean = np.array(coeff["scaler"]["mean"])
        scale = np.array(coeff["scaler"]["scale"])
        w = np.array(coeff["logisticRegression"]["coefficients"])
        b = coeff["logisticRegression"]["intercept"]

        X_scaled = (X - mean) / scale
        logits = X_scaled @ w + b
        probs = 1 / (1 + np.exp(-logits))
        ml_pred = (probs >= 0.5).astype(int)

        tag = "[SYNTHETIC DATA] " if coeff["metadata"].get("syntheticWarning") else ""
        print(f"\n=== {tag}ML model ===")
        print(classification_report(y, ml_pred, target_names=["different", "same/variant"]))
        print(f"Brier score: {brier_score_loss(y, probs):.4f}")

        different_mask = y == 0
        if different_mask.sum() > 0:
            fmr = (ml_pred[different_mask] == 1).mean()
            print(f"False-match rate: {fmr:.4f}")

        # Hybrid (combiner): rules=0 cannot be overridden by ML
        hybrid_pred = np.where(rules_pred == 0, 0, ml_pred)
        print(f"\n=== {tag}Hybrid (combiner) ===")
        print(classification_report(y, hybrid_pred, target_names=["different", "same/variant"]))
        if different_mask.sum() > 0:
            rules_fmr = (rules_pred[different_mask] == 1).mean()
            hybrid_fmr = (hybrid_pred[different_mask] == 1).mean()
            print(f"Rules false-match rate:  {rules_fmr:.4f}")
            print(f"Hybrid false-match rate: {hybrid_fmr:.4f}")


if __name__ == "__main__":
    main()
