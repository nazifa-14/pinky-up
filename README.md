# React + Vite + CRXJS

This template helps you quickly start developing Chrome extensions with React, TypeScript and Vite. It includes the CRXJS Vite plugin for seamless Chrome extension development.

## Features

- React with TypeScript
- TypeScript support
- Vite build tool
- CRXJS Vite plugin integration
- Chrome extension manifest configuration

## Quick Start

1. Install dependencies:

```bash
npm install
```

2. Start development server:

```bash
npm run dev
```

3. Open Chrome and navigate to `chrome://extensions/`, enable "Developer mode", and load the unpacked extension from the `dist` directory.

4. Build for production:

```bash
npm run build
```

## Project Structure

- `src/popup/` - Extension popup UI
- `src/content/` - Content scripts
- `src/content/extractors/` - Retailer-independent page extractors
- `src/adapters/` - Retailer adapter interface, registry, and Amazon adapter
- `src/core/` - Product types, extraction coordination, and source merging
- `src/sidepanel/` - Product detection UI
- `manifest.config.ts` - Chrome extension manifest configuration

## Product Extraction

The content script runs JSON-LD, metadata, and generic DOM extractors on HTTP(S)
pages, then applies a matching retailer adapter. Merged product fields retain
their source and confidence; differing values are reported as conflicts, and
missing fields remain optional. Price parsing rejects uncontextualized numbers,
recognizes currency codes and symbols, and keeps starting prices distinct from
established prices; a bare `$` is not treated as USD.

The manifest matches HTTP and HTTPS pages so universal extraction can run
without a retailer-specific adapter. The registered Amazon adapter is currently
validated against local fixtures, and its product/search page structures have
been inspected on live Amazon pages. A full live extension search remains
subject to Amazon access checks and page changes.

Run the extraction tests with `npm test`.

## Product Normalization and Comparisons

`normalizeProduct` returns normalized title, brand, explicit category, quantity,
ingredient, and material values alongside a read-only reference to the original
product and field provenance. It does not infer a category from a title or map
ingredient synonyms. Quantities retain their raw representation and normalize
volume to ml, mass to g, and count to individual units; US fluid ounces and
weight ounces remain separate dimensions. Multipacks expose individual and
total amounts. Quantity comparison uses the written measurement precision to
account for rounding after compatible-unit conversion, with a small relative
cap so large-unit rounding cannot make materially different sizes compare equal.

Core attribute comparisons return `match`, `mismatch`, or `unknown`. Unit-price
calculation requires an actual product price, an explicit supported currency
code, and a known quantity; starting prices and currency symbols alone are not
used. These utilities do not perform product matching or produce a final
comparability verdict.

Explicit category values may come from structured data, category metadata,
semantic DOM markup, or the Amazon breadcrumb trail. Known deodorant and
antiperspirant labels share a dedicated category; product titles alone are not
used to assign one.

## Rules-Based Matching

The matching core generates original, neutral, and (when gender-marked) flipped
queries, then calls retailer adapters that implement the optional
`searchProducts` capability. Returned products are normalized, hard-filtered,
and ranked with Fuse.js title search, token overlap, and configured attribute
weights. Hard filters always take precedence over scores. Same-brand twin mode
is the default; cross-brand equivalents require explicit enablement and are
marked ineligible for same-brand receipt totals.

`matchingConfig.ts` centralizes score thresholds, evidence requirements,
quantity ratio bounds, near-tie handling, and top-K limits. These values are
initial hypotheses, not validated scientific thresholds. Comparability is a
separate evaluation with known attributes weighted and renormalized; unknown
attributes are reported but do not add evidence.

The Amazon adapter implements same-origin product search for Amazon.com and
parses up to ten result cards per generated query. Blocked, unavailable, and
empty responses are surfaced separately; retailers without a search adapter
are reported as unsupported rather than as an empty match result. Search-result
parsing and workflow integration are fixture-tested; live extension discovery
may still be limited by Amazon's bot checks or page changes. Other retailers
need their own search adapter before candidate discovery is available for
those sites.

Search results exclude the source by product identifier when available, then
by normalized product URL. The panel separates match strength from the
comparability verdict, consolidates attribute explanations, and identifies
conflicting extracted fields with their chosen/alternative sources and
confidence.

## Evidence-backed comparison reports

When candidate discovery completes, the service worker creates a versioned
report, including searches with no returned candidates. Reports snapshot the
source and candidates, matching context, all retained extraction observations,
conflicts, evidence-linked attribute comparisons, price calculations, and
assessment explanations. Same-brand and cross-brand results remain separate.
Reports are historical snapshots; later page changes do not update them.

Actual and unit-price differences are calculated only when both products have
actual prices, compatible quantities, and the same supported ISO currency
code. Currency symbols such as `$` are retained as observed but are not
silently mapped to a currency code. Starting prices are shown separately and
are excluded from benchmarks. Price freshness is based on captured timestamps;
missing source timestamps are marked unknown. Extraction confidence is
preserved separately from source reliability, which is currently unassessed.

Report history is stored locally in IndexedDB, keeps at most 100 reports, and
can be deleted one report at a time or cleared from the side panel. A report
is not created for a failed/blocked search because no completed candidate
discovery result exists. Receipt scanning, cloud storage, and PDF export are
not part of this phase.

## Documentation

- [React Documentation](https://reactjs.org/)
- [Vite Documentation](https://vitejs.dev/)
- [CRXJS Documentation](https://crxjs.dev/vite-plugin)

## Chrome Extension Development Notes

- Use `manifest.config.ts` to configure your extension
- The CRXJS plugin automatically handles manifest generation
- Content scripts should be placed in `src/content/`
- Popup UI should be placed in `src/popup/`
