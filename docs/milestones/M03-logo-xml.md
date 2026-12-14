# M03 — XML-inspired application mark

Base: supplied full source snapshot `ASTAGS-82.tar.gz`, with M03-P08 documentation and engine checkpoint Build 70, restored with the preceding `ASTAGS-XML-logo.zip` overlay. This is a presentation-only revision; engine provenance is unchanged.

## Design revision

- The first XML mark enclosed a small book in angle brackets. The revised mark places `<` and `>` directly on the left and right book pages, following the approved open-book concept.
- The full-colour mark uses only three flat colours: deep teal (`#063941`), white (`#fff`) and emerald (`#00805e`). The emerald is deliberately darker than the concept rendering for contrast against white pages. A small bookmark repeats the accent.
- The header mark uses the same book geometry in white only, without the rounded-square badge. The brackets are transparent cutouts using the SVG even-odd fill rule, so no background colour is baked into the asset.
- Both marks are native SVG paths, not embedded raster images. Existing asset paths continue to cover the header, welcome screen, About dialog and favicon. No HTML, CSS, server routes, dependencies or parser changes are necessary.

## Verification

- TypeScript build and local server regression tests (3/3) passed on Node 22.16.0 and TypeScript 5.8.3.
- Both SVGs were parsed and rasterized and visually checked at 88, 40, 32, 28 and 16 pixels. The monochrome asset was also checked for white opaque pixels and a transparent background.
- No live deployment, full browser regression or full release acceptance suite was attempted for this asset-only change. The internal engine build stays at 70.
