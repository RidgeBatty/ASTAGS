# M01-P07c-UI — Local corpus selection

User feedback after P07b: native OS file pickers, two separate documents and remembering their names make starting the parser unnecessarily difficult. This is a targeted integration/usability pass, not final milestone acceptance.

## Implementation

- App-owned modal `Open corpus…` with folder and corpus selectors, paired file role/path/size summary, missing/oversized and incompatible profile feedback, Refresh, Load corpus and Close. Desktop pointer drag and bottom-right resize, native modal keyboard focus and Escape, responsive narrow-screen layout. No automatic parser invocation. Individual file controls remain under Advanced; manual excerpts and custom profiles retain existing file pickers.
- Default root `test-input/`, optionally set `ASTAGS_CORPUS_ROOT` at server startup, `off` disables. Existing `maintext/<book>.txt` and `apparatus/<book>.txt` files are paired by exact basename; immediate child folders with that layout are also listed. No corpus relocation, file modification, filesystem browsing outside the root or new dependency. Legacy XML is excluded. Genesis is the only built-in semantic profile; the chooser prevents the known Isaiah pair being loaded under it.
- Both files are read and indexed before the browser commits the pair. Reject invalid UTF-8, document errors or pairs without a matching selectable verse; preserve previous selection on failure/cancel. Select the first compatible explicit Apparatus I record if available. Source provenance includes role-relative path; selected source offsets and all existing parsing/export contracts are unchanged. Matching names and layout are not proof of scholarly identity.
- Read-only local API outside core, guarded loopback Host, custom header, Origin/Fetch-Site, bounded directory enumeration/file reads, exact catalogued paths, regular files/no symlink descendants, no CORS or static private data. This narrow local exception to historical no-HTTP corpus policy is documented in ADR-025. Configured root must be trusted and dedicated to corpus input. Not a general file server or adversarial concurrent-filesystem sandbox.
- Interchange CLI explicitly identifies JSON Schema inputs and directs the user to export an interchange document.

## Verification

- All 19 P07b overlay files verified byte-identical in supplied ASTAGS-20 before editing. Baseline 117 standard, 13 corpus and 2 benchmark tests passed. No source, profile, reference, parser or benchmark scoring changes.
- Standard tests include synthetic library HTTP fixtures: catalogued pairs, exact bytes (BOM/CRLF), alternate folder, missing/oversize pairs, forbidden paths and methods, host/origin restrictions, symlink cases where supported, disabled library and static private paths. Corpus and benchmark tests retain original hash checks.
- Chromium offline acceptance exercises real DOM, compiled engine, original Genesis bytes via mocked library responses, folder selection, unavailable Isaiah and incomplete pairs, drag and resize, cancellation and failed pair replacement, automatic initial passage, parse and validated downloads, responsive dialog, advanced file fallback and existing regression cases. Actual HTTP endpoints exercised independently through Node; Chromium direct loopback navigation is blocked in the development sandbox (`ERR_BLOCKED_BY_ADMINISTRATOR`). Windows behavior and actual local browser/server integration need user acceptance. Clean dependency install and scholarly/release gates remain open.

## Subsequent local acceptance

The user confirmed that the paired corpus workflow worked and that the saved interchange JSON validated on Windows. ASTAGS-21 contains that real export. P07d independently validated its exact source excerpts and interpretation counts; see [P07d](M01-P07d.md). This is local workflow acceptance, not independent scholarly validation or a fresh-install certification.
