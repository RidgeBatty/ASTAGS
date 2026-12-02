# Foundation contracts (0.1)

The TypeScript declarations in `src/core/` are the current engineering contract, not a finalized serialization schema. Changes must be versioned and tested. There is no production ingestion, tokenization, parsing, semantic resolution, validation or export in P01.

| Module | Responsibility |
| --- | --- |
| `source.ts` | Edition-qualified identifiers; passage locations, immutable-by-contract source, spans, comparison segments, formatting and lexical tokens. |
| `interpretation.ts` | Candidate evidence, uncertainty, diagnostics, syntax and scholarly semantics. |
| `profile.ts` | Edition profile, lexical and grammar rule declarations, versioned reference assertions; exact candidate lookup. |
| `run.ts` | Run inputs, version provenance, source, syntax candidates, semantic results and diagnostics. |
| `index.ts` | Public core exports. |

## Source and identifiers

Source documents retain exact JavaScript strings. Half-open spans use UTF-16 code units (the native JS string indexing unit), zero-based, end exclusive. `makeSpan` validates offset range, integer bounds and surrogate-pair boundaries; `sourceText` also checks the source ID. Grapheme clusters can span multiple code units; span offsets are not UI cursor columns or UTF-8 byte offsets. P02 owns strict UTF-8 decoding, malformed input diagnostics, original-byte provenance, coverage and comparison normalization. `formatting.status` distinguishes absent typography from provided formatting with zero runs. Readonly types are compile-time constraints, not deep runtime freezing. Input adapters must assign stable local IDs; a changed document must receive a new revision identity (e.g. a distinct local ID) rather than reusing the ID with mutated text. ID generation and hashing are deferred to ingestion. IDs qualify edition and version, entity kind and local ID. Passage coordinates are strings; ordering and validation are edition-specific and not implemented. A comparison segment maps normalized text to a source span; multiple segments may map overlapping or non-identical lengths. Raw token text and spans remain authoritative for reconstruction.

## Interpretation and semantics

`resolved` requires a selected candidate with at least one evidence entry; ambiguity requires at least two candidates and a reason. `unresolved` and `invalid` retain possible candidates and reasons but cannot select a value; runtime enforcement comes later. Candidate existence or type correctness alone does not establish scholarly justification. Distinguish structural recognition from semantic resolution. Syntax has source-linked child tokens, nested nodes and unknown fragments. Lemma targets can be multiple segments or insertion anchors, explicit versus implicit notation is separate. Reading operations, attestations, witness kinds, qualifiers, exclusions, availability, expansion, citations and notes are separate domain concepts. Dictionary lemmatization is out of scope. Run status describes processing completion, not truth. No timestamps or random IDs in deterministic output; review and execution metadata may be added separately.

## Profile and references

`EditionProfile` identifies edition/version and references exact dataset versions. Lexical rules declare literal or class matchers; list order is retained for P02 evaluation, not yet executable. Grammar rules are sequences of token matches or references, with alternatives. Production precedence, normalization algorithms, input schemas, unknown-token behavior and configuration validation (including duplicate JSON keys) are not implemented. Reference assertions record siglum, typed entity, source, review status and scope; unknown scope is not edition-wide. `lookupReferenceCandidates` checks edition and declared dataset identity/version, then matches exact spelling. It does not evaluate scope, status, availability, group expansion or infer meaning. Multiple assertions remain multiple candidates. It assumes already typed inputs; cross-assertion validation, strict JSON loading and reviewed data are future work.

## Fixture status

`tests/fixtures/development.json` contains 16 synthetic candidate cases; `held-out.json` contains four separate synthetic candidates not used to tune the experiment. They are not independent scholarly gold data or an accuracy benchmark; arrange an independently reviewed holdout before scientific evaluation. Each focus is a proposed test requirement, not a validated expected semantic tree. Alpha and Beta profiles are fictitious tests of the configuration boundary, not Genesis data. `profiles/drafts/` is deliberately incomplete and unreviewed.
