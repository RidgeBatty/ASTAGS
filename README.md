# ASTAGS

**Automated semantic tagging of critical apparatuses.**

ASTAGS aims to turn the densely encoded information in scholarly critical apparatuses into reliable, searchable and computationally usable data. Its starting point is the Göttingen Septuagint (SVTG), but the long-term goal is an edition-independent parsing platform that can be adapted to other textual traditions.

The project takes its name and scientific foundation from Tuukka Kauhanen and Hannu Kalavainen's 2019 SBL presentation, *Automated Semantic Tagging of the Göttingen Septuagint Apparatus*. The new application will build on that research, the associated XS:SVTG schema and lessons from Josi Purhonen's 2020 Python proof of concept.

## Why ASTAGS?

A digitized apparatus is not necessarily a semantically encoded apparatus. For example, in `ἐποίησεν] επλασεν 664; εκτισεν Ios I 27`, the numbers 664 and 27 have very different roles: one denotes a manuscript candidate, the other is a bibliographic locator in a citation of Josephus (the precise locator unit requires verification). Their meaning depends on context and the conventions of the edition.

ASTAGS should recognize these distinctions automatically, connect variant readings to the main text, resolve witness notation and make the resulting information accessible to researchers without requiring them to write XML or code.

## Intended capabilities

- Import apparatuses and associated main texts, retaining meaningful typography and source provenance whenever available.
- Parse apparatus notation using configurable edition profiles, including grammars, operators, abbreviations and witness registries.
- Recognize lemmas, readings, operations, attestations, witness details, citations and nested structures.
- Resolve explicit and implicit lemmas, witness groups and exclusions against the relevant scholarly reference data.
- Present uncertain or unresolved interpretations for inspection and correction instead of silently guessing.
- Export structured data, including validated TEI-based XML and machine-readable formats.
- Support scholarly search, comparison, linguistic analysis, editorial validation and reconstruction of the recoverable text of individual witnesses.

## Design direction

ASTAGS will be a web application built around an independently usable parsing engine. TypeScript and Node.js have been selected for the initial independent core and tooling (M01-P01); the UI framework remains open. Python or another language may be used where a demonstrated requirement justifies it. The parser should be usable without the web interface and should not depend on a particular output schema or database.

The core design separates source ingestion, lossless tokenization, syntactic parsing, semantic resolution, validation and serialization. Edition-specific knowledge belongs in versioned profiles, rather than in the generic parser. Hardcode domain invariants and mechanisms, not edition-specific facts or notation. Isolated profile extensions are permitted when justified; record borderline decisions in the architecture decision log. Deterministic, reproducible processing is the default. AI-assisted interpretation may be introduced later, but its suggestions must remain distinguishable from established scholarly evidence.

## Source integrity

ASTAGS preserves supplied apparatus and main text even when OCR or transcription defects are suspected. It does not silently correct them or encode errors as edition grammar. Bounded reconstruction uses virtual candidates, explicit provenance and separate coverage metrics; uncertainty remains visible. Build 63 implements a first diagnostic-only guard-delimiter search, not automatic repair. Build 64 compares retained hypotheses and mapped scopes without promoting any candidate to semantic evidence. See [ADR-056](docs/architecture/DECISIONS.md#adr-056--immutable-source-and-explicit-reconstruction-build-61).

## Project status

**M04: Tagging Completeness and Semantic Accuracy — in progress.** [M04-P01](docs/milestones/M04-P01.md) adds an independent lexical-sign presentation for known notation lacking a stronger tag, including the previously unrecognized arrow in Genesis 1:31. Lexical recognition is neither primary coverage nor provisional syntax. [M04-P02](docs/milestones/M04-P02.md) advances the engine to Build 71 (Genesis profile 0.28), raising fixed-cohort primary coverage to 94.18% (7,878/8,365) while preserving prior roles and retaining uncertain local semantics. [M04-P03](docs/milestones/M04-P03.md) advances to Build 72 (Genesis profile 0.29), reaching 96.31% (8,056/8,365) with all prior primary roles preserved. [M04-P04](docs/milestones/M04-P04.md) adds explicit mapped joined-unit analysis (Build 73): 72 additional characters in the conditional projection (97.17%), with strict coverage unchanged pending scholarly verification. [M04-P05](docs/milestones/M04-P05.md) exposes the bounded delimiter hypotheses and their exact source mappings for researcher review (Build 74), without changing strict coverage or applying a repair. [M04-P06](docs/milestones/M04-P06.md) fixes attached Greek elision alignment (Build 75, profile 0.30), resolving three more lemma targets, and exposes conditional ordinal and other main-text candidates without promoting unreviewed conventions. [M04-P07](docs/milestones/M04-P07.md) preserves competing nested membership alternatives (Build 76) and exposes passage extent, header and witness evidence for review; no draft identities or remainder complements are selected. See the [M04 plan](docs/milestones/M04.md) for subsequent passes.

**M03: Researcher Beta & Web Readiness — local implementation complete, deployment pending.** [M03-P01](docs/milestones/M03-P01.md) establishes the researcher-facing presentation; [M03-P02](docs/milestones/M03-P02.md) adds the application identity, welcome state and About/citation guidance. [M03-P03](docs/milestones/M03-P03.md) replaces the folder chooser with a fixed corpus catalogue. [M03-P04](docs/milestones/M03-P04.md) improves the passage layout, annotation interaction and inspector. [M03-P05](docs/milestones/M03-P05.md) organizes scholarly and technical views with exact source navigation. [M03-P06](docs/milestones/M03-P06.md) adds anonymous, source-anchored review notes and private persistence for the fixed corpus catalogue. The [P06 UI refinement](docs/milestones/M03-P06-ui-refinement.md) stabilizes workspace geometry, standardizes modal close controls and hides main-text paragraph markers only in the reading display. All retain the Build 70 engine checkpoint. The user-provided full snapshots are independently numbered; overlay deliveries use milestone/purpose names. See the [M03 plan](docs/milestones/M03.md). The hosted beta is not yet released. Review notes are stored outside the source tree by default (`~/.astags/reviews.jsonl`, configurable with `ASTAGS_REVIEW_FILE`). Maintainers can run `npm run --silent reviews:export` (or `-- --jsonl` for JSON Lines); keep these exports private. No account is required.

**M03-P08:** [Final beta acceptance and deployment handoff](docs/milestones/M03-P08.md). Read the [researcher guide](docs/RESEARCHER_GUIDE.md). Run the live HTTPS smoke test from an authorized workstation after deploying through RBM. The engineering milestone is complete locally; publication still requires operator deployment, privacy and authorization sign-off.

**M03-P07b:** [RBM deployment integration](docs/milestones/M03-P07b.md). For managed hosting use the atomic local Node.js/PM2 profile, the explicit `deploy/rbm-includes.txt` selection, protected server-local `shared/astags.env`, `hosted:validate` before activation and `/api/health` with the expected active release ID. Single-writer review storage stays outside releases; no live deployment or rights clearance is implied. `npm run test:rbm` rehearses candidate validation and rollback.

**M03-P07:** [Hosted application mode and benchmark cleanup](docs/milestones/M03-P07.md). `npm start` remains local-only. The separate `npm run start:hosted` requires an externally staged, explicitly authorized and hash-pinned content directory, HTTPS reverse proxy and private review journal. Do not deploy the private research corpus without authorization. `npm run clean:benchmarks` previews cleanup; `npm run clean:benchmarks:apply` removes known reproducible reports. `npm run clean:benchmarks:all` also removes historical comparisons (archive first). No active tests or source fixtures are deleted.


**Build 66 — Reviewed ordinal counting contract (engineering preview).** Diagnostic report v6 evaluates 29 conditional complete lemma targets and 15 dependent reading targets; Genesis activation is deferred pending review of the counting convention. Ordinary structural and semantic results remain unchanged. See [Build 66](docs/builds/66.md).

**Build 67 — Passage extent and Kopfleiste review (engineering preview).** A separate draft, source-linked availability dataset and report v7 compare catalogue descriptions of missing, fragmentary and supplied text and collation restrictions with page-header candidates and explicit notation. No availability or witness-set selections are changed. See [Build 67](docs/builds/67.md).

**Build 68 — Conditional passage availability (engineering preview).** Report v8 projects source-linked draft restrictions against each existing header candidate separately. Membership and original page states remain unchanged; retained candidates are not established available, and opaque aggregates and remainders remain unresolved. See [Build 68](docs/builds/68.md).

**Build 69 — Comprehensive coverage audit (engineering preview).** Report v9 consolidates all strict gaps, source-use channels, conditional hypotheses and review priorities, retaining separate denominators for unbenchmarked content. No ordinary parser interpretation changes. See [Build 69](docs/builds/69.md).

**Build 65 — Contextual lemma alignment review (engineering preview).** Diagnostic report v5 accounts for all 93 unresolved lemma targets; 46 explicit endpoint reviews, 28 implicit reviews and 19 deferred. Separate occurrence ledgers, independent anchor bounds and bounded relaxed comparisons preserve both sources. 46 ordinal checks disagree; no semantic promotion or strict score change. See [Build 65](docs/builds/65.md).

**Build 64 — Reconstruction hypothesis agreement and scoped dependency diagnostics (engineering preview).** Diagnostic report v4 compares all retained hypotheses on original source scalars, separating role agreement from mapped grammar-scope agreement, abstentions, competing alternatives and edit dependencies. Gen 1:6: 77 provisional characters have shared role and scope paths; none of the 25 potentially recognized unknown characters is shared across all 54 retained hypotheses. The search remains truncated; no semantic promotion or strict score change. See [Build 64](docs/builds/64.md).

**Build 63 — Bounded virtual delimiter reconstruction (engineering preview).** Diagnostic report v3 explores profile-defined guard insertions, deletions and substitutions with exact original-span provenance. Gen 1:6 yields 54 partial hypotheses within a truncated 192-trial search; 25 previously unknown characters possibly recognized, separately from 94 previously provisional characters. Strict primary coverage remains 7,453/8,365 (89.10%). No selected repair or semantic promotion. See [Build 63](docs/builds/63.md).

**Build 62 — Mapped continuation context and source anomaly diagnostics (engineering preview).** Diagnostic report v2 tests same-section boundary fragments across records/pages with explicit original-span mappings and inventories guard/lexical anomalies without proposing source edits. Two unconfirmed candidate joins, one unmatched join and two separated boundaries in the Genesis App I cohort. Strict primary coverage remains 7,453/8,365 (89.10%). No grammar or semantic/interchange changes. See [Build 62](docs/builds/62.md).

**Build 61 — Discontinuous readings, scoped counters and source reconstruction policy (engineering preview).** Written Greek/Latin discontinuities and version-local counter-evidence retained with unresolved targets, plus positive prefixes before nested counter clauses. Primary coverage 7,453/8,365 (89.10%); previous roles retained. Profile 0.27, semantics 0.22, interchange 0.12 unchanged. See [Build 61](docs/builds/61.md).

**Build 60 — Scoped complex citation chains and nested counter evidence (engineering preview).** Recognizes separated dialogue locator suffixes and a spaced author notation without guessing identity or units; permits additional evidence after a nested counter attachment. Primary whole-record coverage rises to 7,396/8,365 (88.42%), with all prior primary roles retained. Profile 0.26, semantics 0.21, interchange 0.12 unchanged. See [Build 60](docs/builds/60.md).

**Build 59 — Scoped recursive apparatus alternatives (engineering preview).** Explicitly attested nested alternatives after parent evidence, bounded local counter-clauses, and unresolved hand-only abbreviated alternatives. Conservative grammar lookahead avoids impossible branches without raising search limits. Primary whole-record coverage rises to 7,226/8,365 (86.38%); all prior classified roles retained. Profile 0.25, semantics 0.20; interchange 0.12 unchanged. See [Build 59](docs/builds/59.md).

**Build 58 — Scoped editorial and named-work evidence (engineering preview).** Draft definitions at recognized editorial marker and explicit named-work scopes. Interchange 0.12, profile 0.24. Source use rises to 601 occurrences across 74 distinct records; structural and semantic resolution metrics remain unchanged. See [Build 58](docs/builds/58.md).

**Build 57 — Version-local and patristic source evidence expansion (engineering preview).** Explicit draft version/source definitions, more Greek author descriptions and an additional default-work binding. Interchange 0.11 preserves scoped version provenance. Existing grammar, identity/availability decisions and benchmark coverage remain unchanged; actual source evidence use rises to 560 occurrences across 54 distinct records. See [Build 57](docs/builds/57.md).

**Build 56 — Evidence utilization and unknown-content diagnostics (engineering preview).** A development-only report inventories structural gaps, provisional framing, unresolved semantic fields and source-catalogue utilization for the fixed Genesis App I cohort. Run `npm run benchmark:diagnostics`; inspect the Markdown summary and JSON under the ignored `benchmark-results/` directory. No parser or evidence interpretation changes, and all prior metrics remain frozen. See [Build 56](docs/builds/56.md).

**Build 55 — Scoped Philo manuscript alternative (engineering preview).** Recognizes a bounded parenthesized alternative in a Philo citation while keeping its source-local siglum, exact attachment and reading expansion unresolved. Profile 0.22, semantics 0.17; interchange remains 0.10. Incoming archive filenames are arbitrary snapshot labels; development numbering uses the verified internal checkpoint. Delivered overlays use `ASTAGS-build-<number>.zip`. See [Build 55](docs/builds/55.md).

**Build 54 — Reference-consumption acceptance and closure (engineering preview).** The reference-consumption workstream is engineering-complete within its explicit draft scope. Combined evidence tests verify all six actual-use categories, snapshot invalidation and restoration, profile-only fallback, annotation projection and both exports. The release gate also checks build-number consistency. Interchange stays 0.10; no scholarly promotion or new parser rules. See [Build 54](docs/builds/54.md). Check `BUILD.json` before applying `ASTAGS-54.zip` to build 53; use `npm run check:release`.

Historical checkpoints follow; their original identifiers are retained for traceability.

**Build 53 — Specification composition (engineering preview).** The new sequential build number replaces multi-level milestone/pass names for delivered patches. Check `BUILD.json` or the workbench header; apply `ASTAGS-53.zip` to build 52; full snapshot filenames are independent of development build numbering (updated in Build 55). Two explicit uncertainty-context definitions and one qualified manuscript-link binding enrich existing interpretations without resolving identities, relationships or membership. Interchange 0.10 preserves the scoped evidence. See [Build 53](docs/builds/53.md). Use `npm run check:release` for combined acceptance.

**M02-P06h — fourth pass: compound attestation definitions (engineering preview).** Three explicit draft sign bindings enrich existing compound relationship interpretations: the linked-manuscript separator, the exact group exclusion example `C-25`, and the exact version exclusion example `Aeth-P`. Whole expressions retain the source definition only after the existing scoped interpretation supports it; no independent positive attestations, membership, physical availability or qualified-hand complements are inferred. Interchange 0.9 preserves the expression-local provenance, with exact source excerpts in the workbench. See [M02-P06h.4](docs/milestones/M02-P06h.4.md).

**M02-P06h — third pass: written textual operation definitions (engineering preview).** Nine already bound operation rules now retain the structured draft sign or abbreviation definition at the exact written operator marker. Existing operation interpretation, placement, omission cause, operands and targets are unchanged; inferred substitutions/transpositions do not consume definitions. The tooltip and inspector expose the marker's own evidence and exact excerpt, and interchange 0.8 preserves it with backward-compatible validation. See [M02-P06h.3](docs/milestones/M02-P06h.3.md).

**M02-P06h — second pass: author and default-work catalogue evidence (engineering preview).** Five explicit author and two default-work bindings now retain the structured catalogue description from the corresponding source record as draft actual-use evidence on the citation. The existing author/work candidates and locator units are unchanged; named work aliases, unresolved continuations and operation bindings are not activated. Tooltip and inspector display each consumed definition and its exact source excerpt. Interchange 0.7 preserves the new `referenceUses` list and reads earlier versions. See [M02-P06h.2](docs/milestones/M02-P06h.2.md).

**M02-P06h — first pass: manuscript catalogue classification (engineering preview).** Six existing explicit draft manuscript bindings now supply the source-record classification (uncial or minuscule) for the corresponding uniquely established identity candidate. Identity, passage availability, qualifications and witness sets are not inferred from catalogue prose. The actual-use payload reaches the existing tooltip, inspector and interchange 0.6; profile-only fallback is explicit. At this checkpoint citation and operation bindings were support-only. See [M02-P06h](docs/milestones/M02-P06h.md).

**M02-P06g.8 — combined reference acceptance (engineering preview).** The complete private reference path is now covered by a single `npm run check:p06g` gate: existing M02 regression suite, real local evidence HTTP integration through semantic projection and exports, and the offline Chromium workbench suite. JSON-only definition/applicability and paragraph changes must propagate consistently to actual-use provenance, tooltips, source excerpts and exports; reactivation restores the original snapshot. No new runtime features or review promotions. See [M02-P06g.8](docs/milestones/M02-P06g.8.md).

**M02-P06g.7 — detailed source evidence inspector (engineering preview).** Expand **Original source excerpt** under **Reference actually used** to read the exact linked extracted paragraphs with their preserved superscripts, subscripts, italics, bold and underline. The excerpt is shown only when the semantic payload matches the active immutable binding snapshot; no notation lookup, extra requests, or export of private paragraph text. See [M02-P06g.7](docs/milestones/M02-P06g.7.md).

**M02-P06g.6 — scholarly hover tooltips (engineering preview).** Hover or keyboard-focus a tagged element for a floating interpretation bubble. Actually consumed qualification references show their definition, applicability outcome, draft status, catalog/record identity, original and extracted source filenames, pages and paragraph IDs. Other roles have a concise semantic or provisional-syntax preview, explicitly without actual-use provenance. No notation lookup, new reference requests or source-text changes. Click remains the detailed inspector; Escape dismisses the bubble. See [M02-P06g.6](docs/milestones/M02-P06g.6.md).

**M02-P06g.5 — structured actual-use reference provenance (engineering preview).** Every actually consumed witness qualification carries a source-edition/catalog/record address, original and extracted filenames, pages and paragraph IDs, consumed fields, draft outcome and snapshot fingerprint, including withheld candidates. Interchange 0.5 and diagnostic 0.1 preserve this provenance; older interchange versions remain readable. The existing inspector uses the semantic payload, not a second notation lookup. See [M02-P06g.5](docs/milestones/M02-P06g.5.md).

**M02-P06g.4 — reference-backed witness qualifications (engineering preview).** Eleven explicitly selected Genesis definitions now supply their text and witness-kind applicability from the loaded reference JSON to the semantic resolver. Draft evidence cannot resolve a qualification; incompatible candidate kinds withhold the meaning candidate. The existing inspector and exports receive the actual parser evidence. Profile-only fallback is explicit; interchange creation replays the same binding snapshot. No new importer, grammar, source JSON changes or hover tooltip. See [M02-P06g.4](docs/milestones/M02-P06g.4.md).

**M02-P06g.3 — explicit operational evidence bindings (engineering preview).** The Genesis profile declares 44 draft links to exact source records. A generic binder validates target identities, record kinds and labels and retains source locations once per activation; no parser consumption, review promotion or tooltip yet. Use `npm run test:evidence` for the dedicated evidence suite (includes build). See [M02-P06g.3](docs/milestones/M02-P06g.3.md).

**M02-P06g.2 — in-memory evidence registry (engineering preview).** Exact catalog/record and document/paragraph lookup, plus non-selecting written-notation candidate lookup, over the validated private evidence collection. Source filenames, pages and formatting remain accessible in memory. No operational binding or semantic activation yet. See [M02-P06g.2](docs/milestones/M02-P06g.2.md).

**M02-P06g.1 — edition evidence loading (engineering preview).** The built-in Genesis workbench loads and validates the private introduction evidence bundle once per edition activation through a read-only loopback endpoint. All nine catalogs and three source snapshots remain in memory, separate from the operational dataset; no new parsing rules, semantic bindings, exports or tooltips yet. Missing/rejected evidence is reported without disabling the existing parser. See [M02-P06g.1](docs/milestones/M02-P06g.1.md).

**M02-P06f — nested evidence and critical notation (engineering preview).** Engine m02p06f; Genesis profile 0.21, semantics 0.16, references 0.9 and interchange 0.4. Recursive explicitly attested subreadings, scoped Hexaplaric asterisk and conjecture notes, and Philo-local citation qualifiers. The sign's witnesses are retained within a source-linked unresolved note, not as attestations of the surrounding reading. Whole-record primary coverage 6982/8365 (83.47%), +181 characters; 7082/8365 (84.66%) with provisional framing. Earlier roles and semantic observations retained. See [M02-P06f](docs/milestones/M02-P06f.md). Apparatus II remains source-only.

**M02-P06e — complex reading and operation grammar (engineering preview).** Engine m02p06e; Genesis profile 0.20, semantics 0.15, references 0.9 and interchange 0.4. Destination transpositions, explicit local omissions, slash/punctuation and editorial sign notation, sibling nested alternatives and selected citation/qualification forms. Operation operands are retained as source evidence with unresolved targets, not replacement text. Whole-record primary coverage 6801/8365 (81.30%), +269 characters; prior roles and semantic observations preserved. Tagged apparatus buttons have vertical outline clearance. See [M02-P06e](docs/milestones/M02-P06e.md). Apparatus II remains source-only.

**M02-P06d — corpus-driven grammar coverage (engineering preview).** Engine m02p06d; Genesis profile 0.19, semantics 0.14, references 0.9 and interchange 0.4. Bounded foreign reading forms, nested alternatives, citations and local notation improve whole-record primary coverage to 6532/8365 (78.09%); P06c provisional coverage is separate (+100 characters). All previously classified roles and semantic observations on the prior cohort remain unchanged. No inferred Greek equivalent or repeated-occurrence scope. See [M02-P06d](docs/milestones/M02-P06d.md). Apparatus II remains source-only.

**M02-P06c — fault-tolerant framing (engineering preview).** Engine m02p06c. Provisional candidate syntax isolates damaged apparatus units and displays later recognized roles without asserting boundaries, main-text links or witness identities. Genesis 1:6 gains 100 provisional classified characters; primary structural and semantic measurements are unchanged. The benchmark reports per-record conditional coverage separately. See [M02-P06c](docs/milestones/M02-P06c.md). Apparatus II remains source-only.

**M02-P06b — scoped remainder resolution (engineering preview).** Engine m02p06b, interchange 0.4; Genesis profile 0.18, semantics 0.13 and references 0.9 unchanged. An opt-in reviewed scope can compute a complete remainder for a single exclusive substitution unit. Synthetic fixtures verify the calculation; the real draft Genesis cases remain unresolved. Cross-page continuation candidates show prior source-page provenance without stitching. See [M02-P06b](docs/milestones/M02-P06b.md). Apparatus II remains source-only.

**M02-P06 — grammar and conservative recovery (engineering preview).** Genesis profile 0.18, semantics 0.13, references 0.9, interchange 0.3. Recognizes remainder notation without inferring an unproved complement; recovers additional compound qualifications, notes and opaque header modifiers. The fixed Genesis cohort improves to 5364/6317 classified characters and 198/248 complete groups; earlier semantic observations remain protected. See [M02-P06](docs/milestones/M02-P06.md). Apparatus II remains source-only.

**M02-P05b — scholarly passage workspace (UI increment).** Corpus loading opens the first compatible passage automatically. The persistent navigation toolbar selects available chapters/verses and apparatus sections, and Tagged view projects the existing semantic model onto the unchanged source with linked main-text spans and a contextual inspector. Original and Structured views, manual excerpts, technical views and both export contracts remain available. The engine/profile/reference/interchange versions remain those of P05. See [M02-P05b](docs/milestones/M02-P05b.md).

**M02-P05 — witness groups and Kopfleiste (engineering preview).** ASTAGS-28 passed its P04 gate. Genesis profile 0.17, semantics 0.12, references 0.9, interchange 0.2. The generic engine interprets external scoped membership and qualification assertions, linked exclusions and explicitly associated headers; all real Genesis reference data remains draft. The 32-case witness-set suite passes 40/40 observations. All 147/228 previously resolved lemma targets and operation/reference observation hashes remain unchanged. Remainder calculation is a guarded primitive, not automatic `rel`/`rell` recognition. See [M02-P05](docs/milestones/M02-P05.md) and [M02-P04](docs/milestones/M02-P04.md).

At the P05 baseline, fixed-cohort character coverage was 84.76% (5354/6317), versus 83.47% (5273/6317) for the legacy prototype. Complete-group proxy: 195/248 versus legacy 108/248; agreement on jointly classified characters 3852/4540 (84.85%), 688 disagreements. This meets the numerical target on the fixed Genesis cohort, not scholarly correctness or full-edition coverage. P07a adds the targeted draft disagreement review; P07b adds semantic invariant validation and interchange JSON; P07c-UI adds paired corpus loading. Independent scholarly review, clean dependency installation and rights/license clearance remain outstanding.

## Development setup

Use Node.js 22.16.0 (see `.nvmrc`) and npm. From the repository root:

```sh
npm ci
npm run check
```

The check runs strict type checks, compilation, native engine and local HTTP server tests. For original-input integration, populate [test-input/](test-input/README.md) with the four separate private originals, then run `npm run test:corpus`. This command fails if the archived inputs are missing or changed. A clean dependency installation remains unverified: both the original and P07d environments could not resolve the npm registry (P07d also had no cached tarball). The pinned lockfile lacks verified tarball integrity metadata. On a networked machine regenerate the lock metadata with `npm install --package-lock-only`, review the diff, then run `npm ci` and `npm run check:m02` with the private inputs installed. See [P01 verification](docs/milestones/M01-P01.md) and [P07d](docs/milestones/M01-P07d.md).

### M02 integration gate

```sh
npm run check:m02
```

Runs strict compilation and standard tests, registry synchronization, the full private corpus suite, deterministic benchmark tests, a fresh benchmark/review, M01 structural snapshot regression on the successor, and the M02-P06e additive structural and semantic snapshot/determinism gates, including P06c provisional framing, operation targets, references and witness sets, including preservation of the frozen P05 cohort. `npm run check:m01` remains the structural regression gate; the exact original M01 candidate metadata is archived in ASTAGS-22. Requires the four original text files, frozen Genesis XML and Python 3 (for the historical XML adapter). Missing or changed inputs fail the command; there is no silent skip or substitute corpus. The normal `npm run check` remains available without private inputs. Reports remain in ignored `benchmark-results/`; the final test prints engineering acceptance and the outstanding scholarly/public-release gates. This command does not install dependencies, run the optional browser harness, or claim scholarly correctness. For browser acceptance and the scope of the snapshot see [P07d](docs/milestones/M01-P07d.md).

### P06g reference acceptance gate

With the original private corpus and Genesis evidence collection installed, plus Python 3 and Python Playwright/Chromium available for development testing:

```sh
python -m pip install playwright
python -m playwright install chromium
npm run check:p06g
```

To use an already installed Chromium, pass its executable path (quote paths containing spaces): `npm run check:p06g -- --chromium /path/to/chromium`. The command runs `check:m02`, the private HTTP/reference integration tests and the actual compiled workbench in the offline DOM harness. All stages must pass; required private evidence is not silently skipped. Browser network responses are mocked in this mode, while native HTTP integration is tested separately. The JSON mutation test changes only a memory copy; no private source files are edited. `npm run test:evidence` is the shorter build-and-reference test suite and does not require Playwright. For live browser acceptance, build/start the local server and run `python tests/workbench.browser.py --require-evidence` separately (without `--offline`). See [P06g.8](docs/milestones/M02-P06g.8.md).

### Semantic benchmark (CLI)

```sh
npm run build
node benchmark/semantic.mjs --synthetic-only
npm run benchmark:semantic
```

Use the direct Node invocation for parameterized benchmark commands, avoiding PowerShell/npm argument-forwarding issues. Synthetic mode runs without private inputs; the full run needs the original Genesis main text and apparatus. Results remain local under `benchmark-results/`. See [semantic benchmark details](benchmark/README.md#m02-p01--semantic-benchmark-v1) for comparisons, scoring and limitations.

### Legacy benchmark (CLI)

Ensure the original `output_gen.xml` exists at `test-input/legacy/output_gen.xml` (restored in the private P06 local overlay; also available in the separate P05 private benchmark input overlay). Python 3 is required for the XML adapter only. Run:

```sh
npm run benchmark -- --book gen
npm run test:benchmark
```

See [benchmark documentation](benchmark/README.md) for scoring, private reports, scope and reproducibility.

### Parity review (CLI)

Run `npm run review:benchmark` to regenerate the fixed benchmark and the source-linked draft review queue at `benchmark-results/gen-review.json`. It records specific structural expectations, granularity differences and unresolved cases separately from legacy coverage. Reports stay private. See [P07a](docs/milestones/M01-P07a.md).

### Validate interchange JSON (CLI)

```sh
npm run validate:interchange -- path/to/astags-example-interchange.json
```

Interchange 0.2 (0.1 remains readable) is a versioned research-data preview with source excerpts, semantic entries, uncertainty and complete fragment ledger. Valid partial results pass the validator; error/invalid/unsupported semantic invocations remain diagnostic-only. See the [interchange contract and structural schema](docs/architecture/INTERCHANGE.md). Validation checks consistency, not scholarly correctness. No additional dependency or external service is required.

### Start the local workbench

```sh
npm start
```

Open **http://127.0.0.1:8765/** in a browser. The server binds to loopback only; stop it with Ctrl+C. `PORT` may be set to change the port. No external service, account or data upload is required. Do not expose this engineering preview to a public network.

1. On the welcome screen or in **Sources → Corpus**, click **Open corpus…** and choose an available edition. **Open corpus** reads both files and automatically opens the first compatible explicit Apparatus I passage (or another compatible single-verse record). The centered dialog sizes to its content and scrolls only on short viewports. For individually chosen files, expand **Individual files (local development)**; a compatible pair also opens automatically.
2. In **Passage**, use the persistent book label, chapter/verse selectors and previous/next buttons to browse available indexed passages. Switch between available apparatus sections directly; only show a **Source part** selector when the current section has multiple records. Parts are in source order; continuation candidates remain explicit. Apparatus II is source-only under the built-in profile. The selected view persists on navigation. A change runs the same local parser automatically. **Open corpus…** remains accessible in the navigation toolbar.
3. **Tagged** shows source-exact main text and apparatus with semantic role colors and review underlines. Select a tag or linked main-text lemma to inspect its role, candidate meanings, evidence and coordinates; use **Structured** for the selected variation unit's full interpretation and **Original** for unannotated source. Syntax, Diagnostics and Tokens remain available. The technical run summary and source provenance are expandable. **Export JSON** opens the two existing download actions; valid partial interchange is permitted, while unsupported/failed interchange is disabled. **Reparse** runs the current selection again.
4. Return to **Sources & settings** for manual excerpts, custom profiles, local files or the synthetic example. Manual excerpts still require **Parse apparatus**. Changing inputs invalidates the previous result. Custom profiles run without browser-loaded reference datasets or source evidence; the built-in profile loads its draft operational references and, when installed, its validated draft source evidence. No source text is rewritten by the visualization.

Framing follows the selected profile automatically; no confirmation checkbox. For Genesis 0.14 (unchanged framing from 0.12), a single top-level `|` flanked by profile whitespace or excerpt edges is a provisional structural boundary; inline/one-sided candidates remain intact and diagnosed. Guarded and double bars are not split. This is not a full contextual interpretation of bars.

Full files up to 8 MiB each are indexed in memory; only the selected record and matching single-verse main text are parsed. Headers, sections and continuation candidates remain in the index. Multi-verse records are not automatically joined. The default corpus API reads only explicitly allowlisted pairs from the configured root; arbitrary repository paths, raw private reference files, legacy XML and reports remain unserved as static files. The separate, same-origin `/api/edition-evidence` endpoint permits only the explicitly configured local Genesis collection; see P06g.1. Custom profile JSON files have a separate 256 KiB limit; manual excerpt files have a 64 KiB limit; selected/manual text has a 16,000 UTF-16 code unit preview limit. Use UTF-8 file loading for exact bytes and line endings. File previews are read-only until detached. Local inputs are not persisted across reloads. See [P04 acceptance](docs/milestones/M01-P04.md#local-acceptance).

### Fixed corpus catalogue and local development

The default catalogue (`scripts/corpus-catalogue.mjs`) identifies the Göttingen Genesis sample by `genesis-1974`, with the existing `test-input/maintext/gen.txt` and `test-input/apparatus/gen.txt` pair. Isaiah is listed as unsupported and its bytes are not served by this API. Missing, oversized or linked files make a pair unavailable. No directory enumeration or path parameters are used by the catalogue. Both files are checked and indexed before the current passage is replaced. File names and sizes are not shown in the chooser; relative source names remain in technical provenance.

For an alternative trusted local source root, stop the server and set its root before restarting. The fixed paths do not change. Use the individual-file inputs and custom profile selection in Sources for other local pairs. In PowerShell:

```powershell
$env:ASTAGS_CORPUS_ROOT = 'C:\Research\ASTAGS-Corpora'
npm start
```

Remove the environment variable to return to the default (`Remove-Item Env:ASTAGS_CORPUS_ROOT`), or set it to `off` to disable both catalogue file access and discovery. Use the exact printed `http://127.0.0.1:PORT/` URL. The historical `/api/corpora` and `/api/corpus` discovery endpoints are disabled by default; local developer tooling can explicitly opt in with `ASTAGS_LOCAL_DISCOVERY=1`. This does not bring back the folder selector. Do not enable discovery in any hosted environment. See [private input layout](test-input/README.md).

The local server remains a read-only convenience, not a public file server. No corpus content is uploaded to an external service. Exact original bytes are transferred from the local Node server to the local browser; the parser still runs in the browser. The server rejects unapproved paths, symlinked descendants, cross-origin requests and writes. Keep the configured root restricted to trusted local inputs, and never expose the workbench to a public network. P07 will define the separate hosted deployment boundary; redistribution rights remain unresolved. The old core smoke page is not exposed by the workbench server.

## Documentation

- [Project description and goals](docs/PROJECT.md) — scientific objectives, architecture, research workflows, requirements, scope and development roadmap.
- [Development and agent instructions](AGENTS.md) — mandatory working principles for contributors and coding agents.
- [Milestone 1 — First working webapp](docs/milestones/M01.md) — proposed v0.1.0 scope, development passes and release criteria.
- [P06 attestation expansion](docs/milestones/M01-P06.md) — registry-backed grammar, linked sigla and updated scores.
- [P06e scoped counter evidence](docs/milestones/M01-P06e.md) — lemma-side and counter evidence, citation extent, notation-only variants, transposition operands.
- [M02-P01 semantic benchmark and alignment](docs/milestones/M02-P01.md) — configurable explicit alignment and state/span evaluation.
- [M02-P02 abbreviations and contextual lemma inference](docs/milestones/M02-P02.md) — marked prefixes, neighbouring anchors and implicit candidates/operations.
- [M02-P05 witness sets and Kopfleiste](docs/milestones/M02-P05.md) — scoped membership, linked expressions, availability and guarded remainder primitive.
- [M02-P04 reference data and resolution](docs/milestones/M02-P04.md) — scoped identity selection, draft work candidates, qualification review and reference evaluation.
- [M02-P03 advanced textual operations](docs/milestones/M02-P03.md) — repeated anchors and deletions, explicit swaps, complete-passage boundaries and operation-target evaluation.
- [P07d integration and acceptance](docs/milestones/M01-P07d.md) — engineering release candidate, reproducible acceptance gate and remaining release blockers.
- [P07c-UI local corpus chooser](docs/milestones/M01-P07c-UI.md) — in-app paired loading and constrained local library.
- [P07b semantic validation and interchange](docs/milestones/M01-P07b.md) — versioned research export, runtime validation, structural schema and CLI.
- [P07a parity review and reliability fixes](docs/milestones/M01-P07a.md) — source-anchored draft review, papyrus alias and validation hardening.
- [P06f nested readings and numerical parity](docs/milestones/M01-P06f.md) — nested suffix alternatives, repeated works, cross-references, version-local exclusion, FIRST lookahead.
- [P06d composite attestations and citations](docs/milestones/M01-P06d.md) — exact sigla, compound qualifiers, ordered citation locators and named works.
- [P06c contextual notation](docs/milestones/M01-P06c.md) — arc omissions, boundary/abbreviation syntax, prepend, agreement, citation forms and bounded search.
- [P06b contextual lemma forms](docs/milestones/M01-P06b.md) — ordinals, ranges, standalone omissions, implicit readings and updated benchmark.
- [P05 legacy benchmark](docs/milestones/M01-P05.md) — fixed cohort, character coverage, agreement and CLI workflow.
- [P04 semantic slice and diagnostic export](docs/milestones/M01-P04.md) — limited supported readings, source-linked interpretations, focused UI tabs and full run export.
- [P03c workbench consolidation](docs/milestones/M01-P03c.md) — simplified UI, automatic framing, and reference-data preparation.
- [Reference data](reference-data/README.md) — provenance, scope and future normalized datasets.
- [P03b corpus and source conventions](docs/milestones/M01-P03b.md) — private corpus integration, document adapter, contextual framing and tests.
- [P03 syntax parser and local workbench](docs/milestones/M01-P03.md) — implemented slice, tests and browser acceptance gate.
- [P02 lexical layer and verification](docs/milestones/M01-P02.md) — implemented API, supported notation, tests and limitations.
- [P01 foundation and verification](docs/milestones/M01-P01.md) — implementation status and outstanding gates.
- [Architecture decisions](docs/architecture/DECISIONS.md) and [core contracts](docs/architecture/CONTRACTS.md) — selected stack, configuration boundary and data contracts.
- Historical prototype: Josi Purhonen’s Python proof of concept (a 30 May 2020 snapshot is available in the project source materials).

## Research provenance and licensing

The intended project is open source, in keeping with the 2019 research vision. The successor's license, attribution requirements and permission to redistribute historical code, schemas and apparatus texts must still be clarified. Access to an edition or a digitized text does not establish redistribution rights. Do not publish protected research material or incorporate unlicensed historical code into the successor without authorization.

**Build 70 — Context-aware structural role projection.** Validated edition-specific direct-terminal selectors expose written connectors, range and local scope delimiters and citation notation in the existing syntax, without resolving their semantic meaning. Primary structural coverage is 7,620/8,365 (91.09%). See [Build 70](docs/builds/70.md).
