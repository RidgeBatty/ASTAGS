# M03-P06 — UI refinement before hosted mode

Base: current full snapshot `ASTAGS-78.tar.gz`, with all 18 files from the P06 overlay verified byte-for-byte before changes. This is a focused presentation follow-up, not P07 or a new engine checkpoint. The user snapshot sequence remains independent of the delivery ZIP naming.

## Workspace geometry

- Use one maximum outer workspace width (1450 CSS px, matching the previous wider Passage layout), shared responsive horizontal gutters and panel padding across Sources and Passage. Align the header's inner content with the same container. Reserve the classic vertical scrollbar gutter even for short content so switching between short and tall views does not shift the column horizontally.
- Remove the separate Sources-only introductory heading above the workspace tabs. Retain the source selection heading inside the source panel, and relocate the Example passage action into that panel; it does not occupy space above the common tabs/navigation or interrupt the active Passage view.
- Both workspace tabs and every result view share the same shell and passage-navigation origin for the same selected record and viewport. Content height can naturally differ; scrolling and intentionally changing the viewport or record can still change the visible region. Do not force fixed-height panels or fake empty content to match their heights.

## Modal dismissal

Corpus catalogue, About and review note dialogs use the same top-right X icon on a native button, with a 44 CSS px target, accessible name, hover/focus indication and tooltip. Keep the existing native Escape behavior, focus restoration, viewport-bounded scrolling and save protection. The review close control remains an X both before and after submission; it is disabled during an in-flight save. Closing an unsaved review retains its established discard-draft behavior (there is no new browser persistence).

## Main-text reading projection

The Annotated reading view omits the pilcrow (`¶`) from the **main text only**. Remove associated horizontal padding when it occurs at a line start; if an internal pilcrow is the only separator between two non-space characters, show a space rather than joining them. Preserve other marks and line breaks. The apparatus is not filtered. Do not generalize this rule to other potentially meaningful marks without separate evidence and agreement.

The display projection operates on the original UTF-16 spans of the annotated partitions; offsets still advance by the original partition length, even when a display slice is empty. Source text, source previews, ingestion, tokens, alignment, diagnostics, review anchors and exports continue to use original source and coordinates. The original source view remains the place to inspect the pilcrow. No engine, grammar, reference, corpus, review contract or server change is included.

## Regression coverage

The presentation unit tests check removal of the specified marker, preservation of other characters and original-coordinate compositional projection (including across partition boundaries). The Chromium regression checks actual geometry of the header container, workspace tabs, navigation and active panel at 1920×900, 1280×650 and 390×650 while switching Sources/Passage and all six result views. It also checks the dialog icon's accessible name and existence before/after review save, raw main-text preservation, linked lemma/source navigation and the lossless apparatus. The complete `ASTAGS_CHROMIUM=/usr/bin/chromium npm run check:release` suite passed (282 standard tests, 25 corpus tests, structural and semantic benchmarks, edition/reference integration, offline Chromium with actual review-payload API replay, and fresh diagnostics). Rendered desktop Sources/Passage, corpus dialog and mobile Passage screenshots were also inspected. The fresh benchmark remains 7,620/8,365 (91.09%) primary, 102 provisional and 643 unknown. Live HTTP browser delivery and cross-browser acceptance remain deferred.

Next: M03-P07 — Hosted application mode, unchanged in scope.
