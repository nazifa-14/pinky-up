"""
Feature extraction for PinkyUp ML scoring.

This module is the reference implementation.  The TypeScript file
src/ml/features.ts must produce identical values on the shared fixture
ml/fixtures/sample_pairs.json (verified by tests/mlFeatures.test.ts).
"""
from __future__ import annotations

import re
from typing import Optional

from schema import FEATURE_NAMES, PairRecord, ProductAttributes


# ---------------------------------------------------------------------------
# Text helpers
# ---------------------------------------------------------------------------

def _normalize(text: str) -> str:
    return re.sub(r"\s+", " ", text.lower().strip())


def _bigrams(text: str) -> set[str]:
    tokens = _normalize(text).split()
    if len(tokens) < 2:
        return {t for t in tokens}
    return {f"{tokens[i]} {tokens[i+1]}" for i in range(len(tokens) - 1)} | set(tokens)


def bigram_jaccard(a: str, b: str) -> float:
    if not a or not b:
        return 0.0
    sa, sb = _bigrams(a), _bigrams(b)
    intersection = len(sa & sb)
    union = len(sa | sb)
    return intersection / union if union else 0.0


def _brand_tokens(brand: str) -> set[str]:
    brand = _normalize(brand)
    # strip common suffixes/prefixes (mirrors normalizeProduct.ts brand normalization)
    brand = re.sub(r"\s+inc\.?$", "", brand)
    brand = re.sub(r"\s+llc\.?$", "", brand)
    brand = re.sub(r"^by\s+", "", brand)
    brand = re.sub(r"\s+official\s+store$", "", brand)
    return set(brand.split())


def brand_exact(a: str, b: str) -> float:
    if not a or not b:
        return 0.0
    return 1.0 if _brand_tokens(a) == _brand_tokens(b) else 0.0


def brand_fuzzy(a: str, b: str) -> float:
    if not a or not b:
        return 0.0
    ta, tb = _brand_tokens(a), _brand_tokens(b)
    intersection = len(ta & tb)
    union = len(ta | tb)
    return intersection / union if union else 0.0


def category_match(a: Optional[str], b: Optional[str]) -> float:
    if not a or not b or a == "unknown" or b == "unknown":
        return 0.0
    return 1.0 if a == b else 0.0


def quantity_ratio(
    qa: Optional[float], ua: Optional[str],
    qb: Optional[float], ub: Optional[str],
) -> tuple[float, float]:
    """
    Returns (ratio, available).
    ratio  = min/max of comparable quantities; 0 when unavailable.
    available = 1 if both quantities exist in compatible units, else 0.
    """
    if qa is None or qb is None or ua != ub or ua is None:
        return 0.0, 0.0
    if qa <= 0 or qb <= 0:
        return 0.0, 0.0
    return min(qa, qb) / max(qa, qb), 1.0


def set_jaccard(a: list[str], b: list[str]) -> float:
    if not a or not b:
        return 0.0
    sa, sb = set(a), set(b)
    intersection = len(sa & sb)
    union = len(sa | sb)
    return intersection / union if union else 0.0


def formulation_match(a: Optional[str], b: Optional[str]) -> float:
    if not a or not b:
        return 0.0
    return 1.0 if _normalize(a) == _normalize(b) else 0.0


def packaging_match(a: Optional[str], b: Optional[str]) -> float:
    if not a or not b:
        return 0.0
    return 1.0 if _normalize(a) == _normalize(b) else 0.0


def is_multipack(pa: ProductAttributes, pb: ProductAttributes) -> float:
    return 1.0 if (pa.pack_count or 1) > 1 or (pb.pack_count or 1) > 1 else 0.0


# ---------------------------------------------------------------------------
# Main extractor
# ---------------------------------------------------------------------------

def extract_features(pair: PairRecord) -> list[float]:
    """Return a list of floats in FEATURE_NAMES order."""
    s, c = pair.source, pair.candidate

    title_j = bigram_jaccard(s.title or "", c.title or "")
    b_exact = brand_exact(s.brand or "", c.brand or "")
    b_fuzzy = brand_fuzzy(s.brand or "", c.brand or "")
    cat_m = category_match(s.category, c.category)
    q_ratio, q_avail = quantity_ratio(
        s.quantity_ml, s.quantity_unit,
        c.quantity_ml, c.quantity_unit,
    )
    ing_j = set_jaccard(s.ingredients, c.ingredients)
    form_m = formulation_match(s.formulation, c.formulation)
    pack_m = packaging_match(s.packaging, c.packaging)
    multi = is_multipack(s, c)

    return [title_j, b_exact, b_fuzzy, cat_m, q_ratio, q_avail, ing_j, form_m, pack_m, multi]


def extract_features_dict(pair: PairRecord) -> dict[str, float]:
    values = extract_features(pair)
    return dict(zip(FEATURE_NAMES, values))
