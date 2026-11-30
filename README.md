# PinkyUp

A local-first Chrome MV3 extension that compares gender-marketed products, unit prices, and ingredients to help surface price and attribute differences.

## Install

1. Run `npm install` and `npm run build`.
2. Open `chrome://extensions` in Chrome, enable **Developer mode**, and click **Load unpacked**.
3. Select the `dist/` folder.

## Usage

1. Navigate to a supported product page and open the PinkyUp side panel.
2. Review detected product details, candidate matches, and attribute differences.
3. Save reports to build your local **digital comparison summary**, or paste a product link manually to compare two specific items.

## Limitations

- **Retailer support:** Candidate search is currently limited to supported retailers; generic extraction on other sites may leave fields unknown.
- **Price caveats:** "From $X" starting prices are never treated as selected-variant prices. Conflicting or uncertain prices are excluded from summary totals.
- **Shipping and taxes excluded:** Listed prices reflect item price only and do not include shipping, taxes, or promotions.
- **Experimental ML:** Local ML match-strength scoring is **experimental**, trained on synthetic data, and never overrides the rules engine's comparability verdict.

## Privacy

- **Local-first:** All extraction, matching, and ML inference run locally in your browser. No product URLs, titles, or browsing history are uploaded.
- **What is stored:** Saved comparison reports, user feedback (`looks-right` / `not-a-match`), and optional anonymized ML disagreement logs (`features` and `label` only) are stored in `chrome.storage.local`.
- **How to delete:** Use **Clear summary** or delete individual reports in the side panel, or clear extension storage in Chrome's extension settings.
