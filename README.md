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
validated against a local product-page fixture; live retailer pages have not
been tested.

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

## Documentation

- [React Documentation](https://reactjs.org/)
- [Vite Documentation](https://vitejs.dev/)
- [CRXJS Documentation](https://crxjs.dev/vite-plugin)

## Chrome Extension Development Notes

- Use `manifest.config.ts` to configure your extension
- The CRXJS plugin automatically handles manifest generation
- Content scripts should be placed in `src/content/`
- Popup UI should be placed in `src/popup/`
