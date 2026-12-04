# ASTAGS interchange JSON 0.3

Status: versioned research-data preview, not a scholarly-approved data release. The current structural schema is [astags-interchange-0.3.schema.json](../../schemas/astags-interchange-0.3.schema.json); the [0.2 schema](../../schemas/astags-interchange-0.2.schema.json) and original [0.1 schema](../../schemas/astags-interchange-0.1.schema.json) are retained (JSON Schema Draft 2020-12, no external references). The normative runtime checks are `validateInterchange` and `createInterchange` in `src/core/interchange.ts`. JSON Schema checks shape, not referential or semantic invariants. The reader accepts 0.1, 0.2 and 0.3 and rejects unknown fields for each version. Older readers cannot read the new 0.3 contract.

## Export types

| | Interchange JSON | Diagnostic JSON |
| --- | --- | --- |
| Purpose | Research data for downstream consumers | Reproduce and inspect the engine's invocation |
| Format/version | `astags-interchange` / `0.3` | `astags-diagnostic-run` / `0.1` |
| Accepted runs | Internally consistent complete or partial semantic runs | Complete, partial, failed and syntax-only runs (provided the invocation itself can be serialized) |
| Source | Exact selected main-text and apparatus excerpts, metadata, optional original span | Same plus detailed source coordinate index |
| Grammar, tokens and syntax trees | Not included; fragment ledger retained | Complete snapshots and traces |
| References | Version identities and per-candidate evidence | Full supplied reference dataset snapshots |
| Scholarly approval | Not implied | Not implied |

Use the diagnostic export alongside interchange for full reproducibility. Interchange is not a reconstruction of witness text, a corpus-wide export, a TEI mapping, or an authentication mechanism. Both exports contain potentially restricted private material. Keep them local; provenance rights fields are informational, not permissions to redistribute.

## Root fields

- `format`, `version`, `coordinateUnit` identify the contract and coordinate convention. Strings and source offsets are exact UTF-16 code units, zero-based, half-open; offsets must not split surrogate pairs.
- `engine` identifies the engine version; `profile` records the edition profile ID/version, draft/reviewed/synthetic status and semantic mapping version. `references` records supplied dataset IDs/versions. These identify configurations, not embedded copies or cryptographic proofs. The actual edition is the common edition-qualified ID on both sources.
- `context` records selection metadata (mode, optional passage, page, section, association, locator, Kopfleiste). Inherited passage association is not explicit evidence of reference applicability. The Kopfleiste is copied with its original document coordinates; it is not inferred witness availability.
- `sources` contains two documents, in order main text and apparatus, with text, qualified ID, provenance, formatting status and optional `parentSpan`. The main-text excerpt may be empty. Source text is never normalized for export. For a local span `[a,b)` on an excerpt with parent start `p`, original coordinates are `[p+a,p+b)` in the parent source. Without a parent span, no original location is claimed. The full parent document is not embedded; the validator cannot verify its external bytes or boundary context.
- `syntaxStatus` is the overall workbench syntax status; `semanticStatus` is the semantic stage status. Both are `complete` or `partial`; failed or unconfigured semantics are diagnostic-only. Valid partial data is not an error.
- `fragments` partitions all apparatus characters, including boundary/padding fragments and unmatched, ambiguous and incomplete fragments. `candidateCount` records the number of complete syntax alternatives (not their trees). Recovery partitions retain head, reading and separator parts with candidate counts. A unique recovery head does not establish a complete fragment. Compare entry spans against this ledger to detect unprojected matched or unsupported material; no entry for a fragment does not mean no variation exists.
- `entries` contains fragment-level semantic entries with lemma and its target, readings, unsupported recovery spans and optional lemma-side evidence. These are **not** yet merged overlapping variation units. Each reading has an opaque edition-qualified reading ID, source notation spans, operation and independent evidence. Treat IDs as opaque strings; use source ID plus span for entry anchoring. Nested readings, linked attestations, version-local exclusions, counter-evidence, agreements, citation continuations, notes and their scopes are preserved. `textSpans` and `variantNotation.spans` refer to written source text, not reconstructed full readings. The `notes` and `contextualNotes` fields intentionally preserve both the base note contract and contextual projection; their reference interpretations can overlap, so interpretation counts are field occurrences, not unique scholarly claims.
- `diagnostics` preserves run warnings/info in order. Error diagnostics block interchange; use diagnostic JSON to inspect them.

### Advanced operation target semantics (M02-P03)

`lemma.target` and `reading.target` may describe different things. For same-excerpt homoioteleuton, the lemma's two ordered segments identify the repeated anchors; the reading's contiguous deletion segment starts at the first anchor and ends at the last word before the second. For explicit two-operand transposition, the two ordered nonoverlapping main-text segments are the operands of the swap; text between them is not part of either operand. `transpositionOperands` preserves the written apparatus spans. These are draft edition-profile interpretations; no variant text is synthesized. Ordinary explicit prepend has an insertion target (zero-width word boundary), while a plus without placement does not establish one. A complete-passage boundary insertion has a lemma and reading insertion anchor; a boundary range has an inclusive word-span lemma and omission reading target where applicable. These shapes were already permitted by interchange 0.1; no new fields or schema version.

P03 boundary resolution requires explicit caller-declared complete main-text scope. The diagnostic run records `semantics.completeMainTextPassage`; the interchange retains the matching `context.passage` and source-linked rule evidence. `createInterchange` checks that the export context agrees with the accepted assertion (and that a document-mode association is explicit). This does not independently verify the external source's completeness. Standalone interchange validation checks target shape, scope and coordinate invariants, not the correctness of the scholarly deletion/swap convention.

## Interpretation states and validation

`resolved` requires a selected value with nonempty evidence; `ambiguous` requires two or more candidates and a reason; `unresolved` requires a reason and possibly an empty candidate array. Neither ambiguous nor unresolved may have a selected value. `invalid` is not allowed in interchange 0.1. Exact syntactic or rule-derived recognition is not automatically a verified historical identity. Draft reference assertions stay candidates.

`createInterchange(run, profile, datasets, context)` checks supplied configuration versions and section support, exact token partition and raw text, grammar derivations and token IDs, source-bounded and syntax-backed reading/lemma spans, entry/recovery correspondence, reference identities (including exact notation, authority and uniqueness/applicability of selected non-draft assertions), and consistency of combined diagnostics. It projects the actual run to interchange, then validates the resulting JSON snapshot. It returns `{status:'valid', document, validation, json}` or `{status:'invalid', issues}`. It never silently downgrades an invalid run or mutates it. The caller must pass the same profile/dataset/context used in the original invocation. This is not a parser replay or proof against arbitrary tampering; a truthful input provenance and accurate grammar/semantics remain necessary.

`validateInterchange(value)` can run independently on a parsed interchange JSON object. It checks versioned structure, source and edition identities, Unicode-safe spans, partition coverage, status and candidate consistency, citation locator raw values, reference authority declarations, separate evidence scopes (positive evidence, nested variants, counter-evidence, lemma-side evidence and repeated works), and invalid/duplicate reading IDs. It reports the first encountered invalid invariant, with a field path. Valid results count `resolved`, `ambiguous`, and `unresolved` interpretation fields. It does not have the full grammar, raw tokens, reference datasets or original full source documents to verify the actual derivation, exact reference assertion applicability, original text outside the excerpt or all contextual meanings. Schema validation alone is weaker still. Neither check substitutes for independent scholarly review.

## CLI and browser

```sh
npm run validate:interchange -- path/to/astags-example-interchange.json
```

The CLI uses only Node standard libraries and compiled core. It rejects malformed UTF-8/JSON, duplicate keys, wrong formats/versions and invalid invariants, returning exit 1; valid files exit 0 even when partial. Usage errors exit 2. External JSON Schema tools can additionally validate shape with the schema above; no schema library is a runtime dependency.

In the browser's existing Results workspace, **Export interchange JSON** downloads the validated research data; **Export diagnostic JSON** retains the original engineering trace. Failed/unconfigured/invalid interchange disables only its download and exposes a reason in Diagnostics. Any input/profile change invalidates both downloads. Exported files remain local and should not be published without rights clearance.

### Reference resolution (M02-P04)

The existing `Citation.work` now carries edition-qualified bibliographic-work candidates or a reviewed applicable selection; explicit `workNotation` is retained, and default collection candidates may use the author's original notation as reference evidence. `rangeEvidence` records the source of the applied locator convention. `createInterchange` rechecks candidate identity evidence using the scoped resolver, verifies author/work notation and locator role mapping against unique citation syntax, and checks qualification review state. Repeated work continuations remain locally scoped and unresolved. No new interchange properties or format version. Standalone validation cannot approve references without the external dataset snapshot. Draft source-backed candidates remain unresolved even when the notation is recognized.

### Witness sets and header evidence (M02-P05)

Optional `witnessSet` on an attestation or linked expression carries a normal interpretation of `{members, complete}`. Members are edition-qualified leaf witnesses with optional qualification; no duplicated physical identity within a candidate. `complete` describes candidate membership completeness, not scholarly approval. The existing optional `context.kopfleiste` retains original header text and span preceding the excerpt; availability evidence may refer to this context. Header syntax and universe details remain in diagnostic output; semantic interchange preserves scoped set and availability interpretations. At creation the engine rechecks the interpretation against the supplied source, passage, profile and reference datasets. The standalone reader cannot verify external original source bytes or the correctness of scholarly assertions.

### Remainder evidence (M02-P06)

Version 0.3 adds a reading-level `remainders` evidence collection when present in the semantic projection. Each expression preserves its source span, configured rule interpretation and unresolved `witnessSet` with no candidate members. Recognition is not complement calculation. The runtime validates span scope, disjoint evidence roles, the unresolved set invariant and projection consistency at export; downgrading a document carrying remainder evidence to an older version is rejected. Existing 0.1 and 0.2 exports remain readable. Diagnostic format 0.1 is unchanged.
