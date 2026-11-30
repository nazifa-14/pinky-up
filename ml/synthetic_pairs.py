"""
Generate clearly-marked SYNTHETIC pairs for pipeline demonstration.

SYNTHETIC DATA WARNING: These pairs are generated programmatically and have
NOT been labeled by a human reviewing real product pages. They must NEVER be
presented as real performance metrics.  They exist only to demonstrate the
training pipeline when fewer than 150 real labeled pairs are available.
"""
from __future__ import annotations

import json
import random
from pathlib import Path

from schema import PairRecord, ProductAttributes

SEED = 42
random.seed(SEED)

# ---------------------------------------------------------------------------
# Small vocabulary of realistic beauty/personal-care products
# ---------------------------------------------------------------------------
BRANDS = ["CeraVe", "Neutrogena", "La Roche-Posay", "Cetaphil", "Olay", "Nivea"]
CATEGORIES = ["skincare", "haircare", "body-care", "deodorant", "fragrance"]
SIZES_ML = [50.0, 100.0, 150.0, 200.0, 250.0, 300.0, 400.0, 500.0]
INGREDIENTS_POOL = [
    "water", "glycerin", "niacinamide", "hyaluronic acid", "ceramide np",
    "ceramide ap", "ceramide eop", "sodium hyaluronate", "dimethicone",
    "phenoxyethanol", "carbomer", "sodium hydroxide", "xanthan gum",
    "tocopheryl acetate", "retinol", "salicylic acid", "zinc oxide",
]
FORMULATIONS = ["gel", "cream", "lotion", "serum", "foam", "balm", "oil", "spray"]
PACKAGINGS = ["tube", "pump", "jar", "bottle", "stick", "sachet"]


def _rand_attrs(
    brand: str,
    category: str,
    size_ml: float,
    pack: int = 1,
    ingredient_subset: list[str] | None = None,
    formulation: str | None = None,
    packaging: str | None = None,
    title_suffix: str = "",
) -> ProductAttributes:
    ings = ingredient_subset or random.sample(INGREDIENTS_POOL, k=random.randint(4, 8))
    return ProductAttributes(
        title=f"{brand} {category.replace('-', ' ').title()} {formulation or ''} {size_ml}ml{title_suffix}".strip(),
        brand=brand,
        category=category,
        quantity_ml=size_ml * pack,
        quantity_unit="ml",
        pack_count=pack,
        ingredients=ings,
        formulation=formulation or random.choice(FORMULATIONS),
        packaging=packaging or random.choice(PACKAGINGS),
    )


def generate_synthetic_pairs(n_match: int = 80, n_different: int = 80) -> list[PairRecord]:
    pairs: list[PairRecord] = []

    # Positive pairs (same product / variant)
    for i in range(n_match):
        brand = random.choice(BRANDS)
        cat = random.choice(CATEGORIES)
        size = random.choice(SIZES_ML)
        pack = random.choice([1, 1, 1, 2, 3])  # mostly single
        form = random.choice(FORMULATIONS)
        pack_type = random.choice(PACKAGINGS)
        ings = random.sample(INGREDIENTS_POOL, k=random.randint(4, 8))
        src = _rand_attrs(brand, cat, size, pack, ings, form, pack_type)
        # candidate: same product, possibly minor title variant
        suffix = " (Fragrance Free)" if random.random() > 0.7 else ""
        cand = _rand_attrs(brand, cat, size, pack, ings, form, pack_type, title_suffix=suffix)
        pairs.append(PairRecord(
            source=src,
            candidate=cand,
            label=1,
            reason="[SYNTHETIC] Same brand/category/size/ingredients/formulation",
            group_key=f"group-{i}",
            is_synthetic=True,
        ))

    # Negative pairs (different product)
    for i in range(n_different):
        brand_s = random.choice(BRANDS)
        cat_s = random.choice(CATEGORIES)
        size_s = random.choice(SIZES_ML)
        form_s = random.choice(FORMULATIONS)
        # candidate: different brand or category or size
        variant = random.choice(["brand", "category", "size", "ingredients"])
        brand_c = random.choice([b for b in BRANDS if b != brand_s]) if variant == "brand" else brand_s
        cat_c = random.choice([c for c in CATEGORIES if c != cat_s]) if variant == "category" else cat_s
        size_c = random.choice([s for s in SIZES_ML if s != size_s]) if variant == "size" else size_s
        ings_s = random.sample(INGREDIENTS_POOL, k=6)
        ings_c = random.sample(INGREDIENTS_POOL, k=6) if variant == "ingredients" else ings_s
        src = _rand_attrs(brand_s, cat_s, size_s, 1, ings_s, form_s)
        cand = _rand_attrs(brand_c, cat_c, size_c, 1, ings_c)
        pairs.append(PairRecord(
            source=src,
            candidate=cand,
            label=0,
            reason=f"[SYNTHETIC] Different {variant}",
            group_key=f"group-neg-{i}",
            is_synthetic=True,
        ))

    random.shuffle(pairs)
    return pairs


def pairs_to_dicts(pairs: list[PairRecord]) -> list[dict]:
    result = []
    for p in pairs:
        result.append({
            "source": p.source.__dict__,
            "candidate": p.candidate.__dict__,
            "label": p.label,
            "reason": p.reason,
            "group_key": p.group_key,
            "is_synthetic": p.is_synthetic,
        })
    return result


if __name__ == "__main__":
    out_path = Path(__file__).parent / "fixtures" / "synthetic_pairs.json"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    pairs = generate_synthetic_pairs()
    out_path.write_text(
        json.dumps({"WARNING": "SYNTHETIC DATA — not real performance", "pairs": pairs_to_dicts(pairs)}, indent=2)
    )
    print(f"[SYNTHETIC] Wrote {len(pairs)} pairs to {out_path}")
