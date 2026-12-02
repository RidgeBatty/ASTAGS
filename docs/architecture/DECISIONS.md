# Architecture decisions

Decisions apply to the successor, not the historical prototype. Revisit them when a concrete requirement contradicts them; record the reason, alternatives and migration impact.

## ADR-001 — TypeScript and independent core (accepted for M01)

Use TypeScript 5.8.3, ES modules targeting ES2022, Node.js 22.16.0 for development and native Node tests. TypeScript provides explicit contracts without a runtime schema library; JavaScript alone would need equivalent contract checks. The core uses no browser or Node-specific APIs. No framework, database, parser dependency or external service. Node and browser can consume the same compiled modules. Initial execution is browser-local for privacy and simplicity; revisit worker/server execution when realistic workloads justify it. Browser smoke verification is pending in the reconstruction environment.

## ADR-002 — Domain-bounded configurability (accepted)

**Hardcode mechanisms and domain invariants, not edition-specific facts or notation.** ASTAGS is a critical-apparatus parser, not a universal language interpreter. Its domain concepts and guarantees (source spans, witness, group, lemma, reading, attestation, citation, operations, uncertainty and evidence) belong in the engine. A particular siglum, operator spelling, abbreviation, witness membership, occurrence marker, rule priority, normalization convention or citation grammar belongs in a versioned edition profile/reference dataset when it varies by edition. In particular `A` is not intrinsically a manuscript or group and is never internally mapped to Alexandrinus. The same candidate lookup works for two synthetic profiles where `A` has different kinds; this does not demonstrate completed parsing or resolution.

Use this case-by-case decision rule:

1. Is it a domain invariant or general mechanism independent of how any edition encodes it? Put it in the core.
2. Is it an edition-specific factual assertion, notation, grammar choice, or allowed normalization/validation constraint? Put it in data or a declarative profile. Require provenance for scholarly assertions.
3. Would expressing it declaratively make the configuration language disproportionately complicated or obscure? Consider an isolated, named, versioned and tested profile extension behind a documented interface, with no silent fallback. No extension loader is needed yet; never execute arbitrary code from an input file.
4. If uncertain, keep the choice explicit and reversible, document significant boundary decisions here, and test with a contrasting synthetic profile. Do not invent a fact or generalize an edition convention solely because it appears common.

Keep runtime input text, edition configuration and scholarly reference data distinct. An edition profile may select a shared rule set explicitly; core defaults must be domain-independent, documented and must not hide missing evidence. Changes to reference data should not require engine changes. Review rule changes against affected fixtures.

## ADR-003 — Declarative grammar experiment (provisional)

Evaluate rule references, ordered lists of alternative sequences and token-kind/literal terminals using bounded recursive interpretation. The small experiment in `tests/experiments/grammar-spike.mjs` explores all alternatives, retaining full-token matches rather than selecting the first. It supports consuming recursion and rejects non-consuming recursion; steps and depth are bounded. Exhaustion discards candidate claims and returns incomplete. Rules are traversed in declaration order, not ranked by that order. Duplicate names and missing references are rejected in the experiment. No production recovery, precedence/semantic feedback, profile loader, general grammar validation or performance claim. Parser combinators or a more specialized grammar engine remain options if actual apparatus fixtures justify them. P03 must settle recovery, ambiguity and real grammar validation. Do not treat this experiment as a scholarly parser.

## ADR-004 — Source, identifiers and evidence (accepted initial contracts)

Use exact text and half-open UTF-16 offsets, with no span boundaries splitting a valid surrogate pair. Preserve combining marks, line endings and typography as supplied; normalization is separate. Identifiers use explicit edition identity/version, entity kind and source-local stable identifier; a JSON tuple is the collision-free key, not a concatenated delimiter. No generated sentinel positions. Model candidate evidence separately from selected interpretation; a result is not resolved solely because only one candidate exists. See [CONTRACTS.md](CONTRACTS.md). Type contracts are not runtime validation.

## ADR-005 — Scope, rights and review (accepted)

Start with synthetic development fixtures and draft Genesis profile/reference assertions only. No protected source corpus or historical code/schema copied. The SharePoint audit reports historical XSD compilation failure; this milestone exports JSON only, so schema repair remains separate. Reference rights, successor license and reviewer assignment are unresolved; scholarly correctness requires an independent review of expected interpretations, and public redistribution requires rights clearance. Do not treat candidate fixtures, historical output or draft registry as validated.


## ADR-006 — Lossless lexical recognition and comparison (accepted for P02)

Core mechanisms: strict UTF-8 validation with first-invalid-sequence byte offset, exact source retention including BOM and CRLF, Unicode scalar boundaries and five named class matchers, maximal match, ordered tie-break, explicit unknown fallback, per-token comparison normalization and reconstruction. A small dependency-free decoder provides byte offsets and is cross-checked against the native fatal decoder. Unicode classification/normalization uses the runtime Unicode tables; fixed Node tooling supports reproducibility, but cross-runtime Unicode versions may differ.

Profile mechanisms: explicit ordered rules select classes and literal spellings, token kind labels and Unicode normalization mode. Longest match beats shorter matches (e.g. `||` beats `|`); declaration order breaks equal-length ties (literal `A` versus Latin word `A`). Exact duplicate matchers and IDs are errors, legitimate overlapping literal/class rules are resolved by the specified precedence. A class consumes a maximal run, so a shorter literal embedded in a longer word is not independently recognized. If future actual apparatus evidence requires contextual lexical alternatives or other script classes, add an explicit, tested mechanism rather than a Genesis-specific branch. Do not execute arbitrary regex or profile code. Grammar alternatives are not ranked by lexical precedence.

Greek/Latin word classes attach combining marks following a letter; isolated marks can use the explicit mark class. Whitespace includes Unicode White_Space, not every invisible format character. Unknown fallback consumes one Unicode scalar and emits a warning; unknown is reserved by the engine. A BOM is retained; the draft Genesis profile explicitly recognizes U+FEFF as a format character, not a witness or text deletion. No special-case edition punctuation or siglum exists in core code. Profiles select exact distinct dash/prime/asterisk spellings; no silent folding. Draft Genesis profile 0.2 selects NFC for comparison only (instead of none); this is a provisional engineering choice, not proof of scholarly equivalence. No NFKC, accent stripping or punctuation normalization. Whole-token source mapping is sufficient for this slice; revisit finer-grained mapping if downstream use requires it.

Raw JSON lexical loading rejects duplicate keys and invalid lexical fields; already-parsed objects cannot reveal duplicate keys. Grammar/reference validation and full profile schema loading remain separate. Keep caller-provided stable source revision IDs; do not generate implicit identity from filenames or discard bytes on failure. Automatic revision assignment/content hashing, input adapters, streaming and cross-runtime Unicode reproducibility are deferred. See P02 milestone for limitations and tests.
