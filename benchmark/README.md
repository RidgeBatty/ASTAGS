# ASTAGS legacy benchmark v1

Compare the successor's actual parsing engine against Josi Purhonen's frozen 30 May 2020 XML output. This is a local CLI engineering benchmark, not a correctness oracle or a speed competition. The browser and parser do not depend on these tools or legacy data.

## Run

Requirements: the normal Node 22/TypeScript setup, Python 3.8+ (standard library only), the original private Genesis main text and apparatus, and the original `output_gen.xml` from the supplied `astags-master.zip` (snapshot `8199637c1f55789e230de4eb3cc71acb97ba477d`). Copy the unmodified XML to `test-input/legacy/output_gen.xml`, or extract the private P06 local overlay (or separately supplied P05 private benchmark input overlay) at the repository root. Do not extract into a nested wrapper folder. On Windows PowerShell, check `Test-Path .\test-input\legacy\output_gen.xml` and `Get-FileHash .\test-input\legacy\output_gen.xml -Algorithm SHA256`; expected hash is in `manifest.json`. If packaging excludes ignored files, explicitly include the private XML in local development archives. A missing file is a setup failure, not a parser failure; the integration test deliberately fails rather than skips. Do not copy the Python implementation into ASTAGS. No network or Python package installation is required. On Windows the default Python executable is `python`, elsewhere `python3`; set `PYTHON` to an executable path if needed.

```sh
npm run check
npm run test:corpus
npm run benchmark -- --book gen
npm run test:benchmark
```

The default detailed report is `benchmark-results/gen.json`. To retain successive runs:

```sh
npm run benchmark -- --book gen --out benchmark-results/p05.json
# After a parser improvement, use a different name, e.g. p06.json.
```

Reports contain private original text, XML chunks and diagnostic evidence. The directory is Git-ignored and must not be published or served. Output is restricted to JSON files directly within that directory; a repeated filename replaces that report. Missing or changed inputs fail explicitly. `--help` describes invocation. Isaiah is intentionally not scored until an edition-appropriate profile and benchmark cohort exist; do not score it using Genesis rules.

## Scope and reproducibility

- Inputs are SHA-256 pinned in `manifest.json`: both original Genesis input files and the frozen XML. The original source files are the same bytes as in the historical archive. The XML was not regenerated; legacy dependencies and execution have not been verified. Snapshot output is evidence of prior behavior, not proof of correct tagging.
- Full selected **apparatus I** single-verse records are parsed using `runSemanticWorkbench` with the active draft Genesis profile and reference dataset, default search limits and actual main text. The legacy comments are not fed to the engine. A range record is skipped and recorded. Metadata, Inscriptio and apparatus II are outside this v1 scope. Continuations retain their provisional association. Record and paired-source cohort hashes are pinned independently of the grammar, so a change in record indexing or pairing fails rather than silently moving the goalposts.
- `legacy.py` extracts direct reading-group comments, literal XML text chunks, unknown-element counts and original pointers using XML traversal. Namespace-local element names are mapped to coarse roles; no legacy implementation is executed. Legacy XML may transform, reorder, omit or invent text.
- `metrics.mjs` locates each group comment within original apparatus record text by exact matching after whitespace collapse, optionally removing a matching chapter/verse or verse prefix. Candidate starts and ends must be at record edges or adjacent to whitespace/bar. Duplicate or overlapping candidates are rejected, not assigned by guesswork. The source cohort is frozen via its hash. This is a textual alignment, not an assertion that legacy group boundaries or passage pointers are always correct.
- On each paired group, the ordered non-excluded XML text must be an exact subsequence of source characters. A projected XML character is credited only if its earliest and latest possible monotone positions coincide. No fuzzy alignment, inferred replacement or arbitrary tie-breaking. Groups with reordered/transformed text that fail this test remain in the group-level counts and are listed as `not-subsequence`, but are excluded from the common character score. Unmapped XML and unclassified source positions are not credited. `unknown` is never credited.
- The current ASTAGS projection walks unique complete syntax trees and uniquely recovered head/reading trees; ambiguous and incomplete candidates, lexical-only matches and unrecognized rules are not credited. `genesis-roles.json` maps specific grammar rules to the common roles; the most specific mapped enclosing rule wins. Extend this mapping only when a genuine new construct is implemented; do not map generic entry/reading containers just to improve the score. Draft witness identities and ambiguous note meanings can still receive a **structural role**, but are not declared semantically resolved. No production parsing logic is shared with the legacy adapter.

## Metrics

Unit: Unicode scalar values (code points), not UTF-16 code units or bytes. Offsets in reports are original UTF-16 half-open coordinates, consistent with the engine. The common character denominator excludes whitespace and all `]`, `;`, `|` characters because structural delimiters are often absent from legacy XML. This deliberately does not assess embedded bars/brackets/semicolons; their source preservation and framing have separate tests. The remaining characters all count, even if neither parser recognizes them. There is no NFC normalization or accent stripping during scoring. A decomposed character may occupy more than one scalar.

- **Character role coverage** = characters assigned a supported coarse role / all eligible source characters in the shared aligned cohort. Report both counts, not just percentages.
- **Role agreement** = identically labeled characters / characters classified by both. Also report both-classified disagreement, legacy-only, current-only and neither; high agreement on a tiny intersection is not high coverage or accuracy.
- **Complete group proxy** = legacy groups without `unknown` vs current groups with exactly one full grammar tree covering that same source span (ignoring edge whitespace). The two criteria are not identical; this is a secondary diagnostic, not accuracy.
- **Whole selected corpus coverage** = current role coverage on every selected record, including unpaired material; report paired-but-unprojectable and unmatched groups separately. Check exact reconstruction of both text inputs and apparatus fragment partition on each run.
- Report per-role counts, source-referenced character differences, legacy chunks, original pointers and current lemma alignment candidates, plus engine/profile/reference hashes and versions and search limits. Legacy word-number pointers use a different numbering/cleaning scheme; automatic pointer correctness/ordinal agreement is not claimed. A reviewer can inspect them side by side. Independent reviewed fixtures and adjudication of disagreements are still necessary for scholarly correctness.

## Frozen P04 starting point (P05 benchmark v1)

| Metric | Legacy | ASTAGS P04 |
| --- | ---: | ---: |
| Complete group proxy (248 paired) | 108 (43.55%) | 11 (4.44%) |
| Comparable character role coverage (6,317 characters, 218 groups) | 5,273 (83.47%) | 511 (8.09%) |
| Jointly classified roles | 510 | 510 |

510/510 jointly classified characters agree at coarse role level. This does **not** show scholarly accuracy. 11 legacy groups could not be uniquely paired (6 no match, 5 ambiguous); 30 of the 248 paired groups fail exact XML subsequence projection. 8,073 eligible characters in the entire paired cohort; 648 assigned current roles. 37 selected apparatus I records, 8,365 eligible characters, 648 recognized (7.75%). Report preserves these denominators and skips. The earlier preliminary 241-fragment comparison used a different matching strategy; use only this versioned benchmark for subsequent quantitative comparisons.

For M01, improve grammar and reference data against the fixed cohort until legacy-level coverage is achieved without sacrificing structural agreement, source preservation or uncertainty. Inspect legacy-only roles and disagreements to select next generalizable grammar features. Never optimize for an individual passage or transfer legacy errors into the new parser. Compare independently reviewed examples as well. If the scoring scheme genuinely needs revision, version it and recompute both baselines rather than comparing incomparable numbers.

## P06 comparison

Same metric v1, pinned inputs and cohorts. P06 classifies 811/6317 (12.84%) versus P04 511/6317 and legacy 5273/6317. Complete groups: 18/248 vs P04 11/248 and legacy 108/248. Agreement: 789/802 (98.38%); 13 disagreements retained. Whole selected corpus: 994/8365 (11.88%). The new rule `group-attestation` is mapped to the existing `witness-group` role; the score algorithm and exclusions are unchanged. See [P06](../docs/milestones/M01-P06.md).

## P06b comparison

Same metric v1, pinned corpus and cohorts. P06b: 1842/6317 (29.16%), P06: 811/6317 (12.84%), legacy: 5273/6317 (83.47%). Complete groups: 73/248 (previous 18/248; legacy 108/248). Agreement: 1633/1688 (96.74%), 55 coarse-role disagreements. Whole selected corpus: 2142/8365 (25.61%). No paired row has lower classified-character coverage than P06. The benchmark now maps the actual `lemma-words`, `occurrence`, and `omission-word` syntax roles rather than the enclosing `lemma` rule. This keeps occurrence markers distinct and leaves range dashes unclassified; do not change the v1 exclusion list. Original corpus, XML, cohort, algorithm and legacy score unchanged. See [P06b](../docs/milestones/M01-P06b.md).

## P06c comparison

Metric v1, pinned corpus and cohorts unchanged. P06c: 2698/6317 (42.71%), P06b: 1842/6317 (29.16%), legacy: 5273/6317 (83.47%). Complete groups: 117/248 (previous 73/248; legacy 108/248). Agreement: 2224/2324 (95.70%), 100 coarse-role disagreements. Whole selected corpus: 3091/8365 (36.95%). No paired row loses classified-character coverage or complete status; no budget-truncated selected fragments. New mappings cover actual contextual syntax roles (arc/boundary notation, passage reference, prepend operator, agreement sign and target, single-locator citation author); the metric algorithm and exclusions are unchanged. Search-step counts are engine-version-specific after bounded memoization. The complete-group proxy is not equivalent to scholarly completeness or character coverage. See [P06c](../docs/milestones/M01-P06c.md).

## P06d comparison

Metric v1 algorithm, frozen source and cohorts unchanged. P06d: 3682/6317 (58.29%), P06c: 2698/6317 (42.71%), legacy: 5273/6317 (83.47%). Complete groups: 155/248 (previous 117/248; legacy 108/248). Agreement: 2846/3147 (90.44%), 301 coarse-role disagreements, including 105 witness-to-citation-author/locator changes. Whole selected corpus: 4296/8365 (51.36%). No paired row loses classified-character coverage or complete status; no budget-truncated selected fragments. New explicit mappings for continuation/work author rules, named work/edition spans, source-specific locators and citation qualifications retain their distinct roles. No legacy role is treated as ground truth. See [P06d](../docs/milestones/M01-P06d.md).

## P06e comparison

Metric v1 algorithm, frozen source and cohorts unchanged. P06e: 4601/6317 (72.84%), P06d: 3682/6317 (58.29%), legacy: 5273/6317 (83.47%). Complete groups: 180/248 (previous 155/248; legacy 108/248). Agreement: 3480/3914 (88.91%), 434 coarse-role disagreements. Whole selected corpus: 5254/8365 (62.81%). No paired row loses classified-character coverage or complete status; no budget-truncated selected fragments. New role map entries classify counter markers, citation extent, suffix notation and explicit transposition operands/operators; nested counter evidence retains its own structural roles rather than becoming positive variant support. No legacy role treated as ground truth. See [P06e](../docs/milestones/M01-P06e.md).

## P06f comparison — numerical target reached

Metric v1 algorithm, frozen source and cohorts unchanged. P06f 5354/6317 (84.76%), P06e 4601/6317 (72.84%), legacy 5273/6317 (83.47%). Complete groups: 195/248 (previous 180/248; legacy 108/248). Agreement: 3852/4540 (84.85%), 688 coarse-role disagreements. Whole selected corpus: 6007/8365 (71.81%). No paired row loses coverage or complete status; zero truncated fragments. The role map adds specific nested suffix, structured note, version-member and documented author/work roles. The main score is 81 characters above legacy, on the pinned projected cohort only. 733 legacy-only, 814 current-only and 230 neither-classified characters remain. Do not interpret aggregate coverage as scholarly accuracy: review disagreements and independent examples before milestone acceptance. Original Python executable has not been rerun. See [P06f](../docs/milestones/M01-P06f.md).

## P07a — Source-linked parity review (review format v1)

```sh
npm run review:benchmark
```

This regenerates the normal `benchmark-results/gen.json` with the unchanged metric and then creates `benchmark-results/gen-review.json`. The review step checks the engine/profile/reference/role-map versions/hashes, frozen inputs and row source coordinates. It reconstructs the two coarse role projections, checks their counts against the benchmark, and queues **all** conflicting, one-sided and neither-classified characters from the 218 projected groups. Contiguous Unicode scalars with the same role pair and review anchor are grouped into a span (UTF-16 offsets, original coordinates and local text). Whitespace and excluded delimiters do not join spans. The 41 unprojectable/unpaired groups remain outside this review, as in the main character score; see `gen.json` for their details. No score, parser, cohort or role-map behavior is altered by the review tool.

`genesis-review-cases.json` holds 35 initial draft observations keyed by legacy group ID, exact row SHA-256 and half-open offsets. No corpus excerpts are bundled in that file. Each case records edition evidence, rationale and one of three statuses:

- `draft-expectation`: one specific structural role expected on the selected span. Compare each engine independently with that role, even if a future version agrees with the legacy one.
- `granularity`: multiple coarse tags are defensible for comparison purposes; do not infer interchangeable semantic identities.
- `unresolved`: the role or its scoring granularity is not settled; no correctness score assigned.

To add a case, inspect the full row in `gen.json` and the edition source independently. Record a unique ID, `group`, `start`/`end` (relative to the paired row, UTF-16), `sourceSha256` (SHA-256 of exact row text as UTF-8), status, `acceptableRoles`, evidence and rationale. Cases must not overlap. For unresolved cases use an empty role array. Review expectations are not supplied to the production parser. The tool fails on changed anchors, inconsistent role counts or cohort mismatch. Both reports contain private source excerpts and must remain local, Git-ignored and unserved. `gen-review.json` records both the benchmark report and case-file hashes. Copy reports to separate local filenames to retain successive review snapshots.

Initial P07a results: 991 queued spans / 2465 eligible non-agreeing characters (including 230 neither-classified); 130 anchored, 2335 unanchored. The 30 specific draft expectations cover 115 characters: ASTAGS matches 109, legacy matches 6. This is a deliberately selected discrepancy sample, **not an accuracy estimate or independent scholarly validation**. Four cases (12 characters) remain unresolved, and one 3-character case has acceptable coarse granularity differences. The six current misses are three draft cases in guard-blocked or unsupported syntax, not a basis for relaxing recovery rules. The fixed benchmark remains 5354/6317 (84.76%), legacy 5273/6317 (83.47%), 195/248 complete groups, 3852/4540 agreement. See [P07a](../docs/milestones/M01-P07a.md).

## M02-P01 — Semantic benchmark v1

The structural comparison above is unchanged. The new evaluation is independent of historical XML and requires no Python. Run:

```sh
npm run build
node benchmark/semantic.mjs --synthetic-only --out semantic-synthetic.json
npm run benchmark:semantic
npm run check:m02
```

`semantic-cases.json` contains 19 synthetic engineering expectations authored before changing the parser, not scholar-approved or held-out material. Each expects a state (`resolved`, `ambiguous`, `unresolved`, `invalid`, `not-projected`) and, where specified, exact half-open UTF-16 spans relative to the synthetic main text. An ambiguous expected list is in candidate order. A resolved case must specify one exact span. False resolution means a selected target when the expected state is not resolved, or a selected wrong span; missed resolution means a required resolved state is absent. Full matches require both state and specified span list; report span cases separately when no span expectation is supplied. The historical P01 implementation did not score non-contiguous targets or insertion anchors (observed as null; P03 adds typed observations), full reading scope, citations or witness semantics.

The full run additionally verifies the frozen Genesis text input hashes and M01 selectable-record cohort, preserves every source token and fragment, rejects truncated/failed runs, validates interchange for each record, and reports a separate projected-entry cohort hash. Uses explicit passage association only for reference resolution, as in the workbench; inherited candidate excerpts are not proof of passage association. `corpus.states` is coverage by lemma notation/state, with unresolved reasons; operation and direct reading witness/citation-author states include nested subreadings, not all scoped evidence. `corpus.records` holds excerpt parent spans; `corpus.entries` locates each projected entry by original apparatus offsets and records target spans relative to the associated main-text excerpt. Nonprojected fragments are outside the projected-entry denominator; the legacy structural benchmark tracks structural coverage separately. No independent corpus accuracy is computed. All generated reports remain private under ignored `benchmark-results/`; output arguments are filenames only, not arbitrary paths.

`semantic-baseline.json` preserves aggregate-only M01 and M02-P01 snapshots. For a row-by-row comparison, regenerate an earlier private report with the same harness (instructions in [M02-P01](../docs/milestones/M02-P01.md)), then run `npm run build` followed by `node benchmark/semantic.mjs --out semantic-current.json --compare semantic-m01.json`. The comparator refuses differences in metric version, input hashes, synthetic case hash or record/entry cohort, and lists source-anchored changes and state transitions. When future grammar changes alter the entry cohort, establish a new cohort or explicit pairing instead of claiming direct improvement from unlike totals. The baseline was regenerated on a fresh isolated ASTAGS-22 tree: 15/19 complete synthetic matches and 105/228 resolved corpus targets. M02-P01: 19/19, 123/228, all 105 prior resolved targets unchanged. These results establish engineering behavior, not independent scholarly correctness. The acceptance gate checks exact current aggregate snapshot and report determinism.


### M02-P02 — contextual cases and target observation snapshot

The same CLI also evaluates `contextual-cases.json` as a separate synthetic engineering suite. Each case selects an entry by zero-based `entryIndex` and may expect the first reading operation in addition to target state and exact candidate span(s). The report records its own manifest hash, state/span counts, operation counts and rows under `contextualSynthetic`; the P01 case hash and `synthetic` section remain unchanged, so old private reports can still be compared on the identical corpus/entry cohort. The P02 corpus also records `observationHash`, the SHA-256 of the ordered array of target observations, which the integration gate pins. The aggregate baseline preserves both P01/P02 snapshots and a P01 run of the P02 synthetic cases. Copy the uploaded P01 private `semantic-gen.json` to `semantic-p01.json` in `benchmark-results/` **before** running the new gate, then run `npm run build` and `node benchmark/semantic.mjs --out semantic-p02.json --compare semantic-p01.json`. No generated report is distributed. See [M02-P02](../docs/milestones/M02-P02.md) for measured coverage and unresolved cases.


### M02-P03 — advanced operations and separate reading targets

The new `operations-cases.json` contains 31 synthetic engineering cases with an entry index, an explicit `completePassage` flag and separate expected lemma, operation and operation-target observations. The latter is the first reading's `target`, not the lemma. `operationsSynthetic` scores all three. Its `targetCounts` distinguishes resolved, unresolved and not-projected reading targets; a 31/31 score is not a claim that all 31 targets should resolve. P02 replay: 18/31 lemma expectations, 31/31 operation labels, 17/31 operation-target expectations. P03: 31/31 in all three, with 14 expected operation targets resolved and no false resolutions in these engineering cases.

The `spans` array still has one item per candidate. Existing contiguous observations `[start,end]` are unchanged; a discontiguous candidate is represented by a nested ordered array of pairs (e.g. `[[0,1],[4,5]]` inside the outer candidate array); a zero-width insertion is `{ "anchor": 3 }`. Candidate coordinates remain excerpt-relative and half-open. The validator rejects empty, reversed, overlapping and non-Unicode-boundary segment pairs and invalid insertion offsets. Old P01/P02 corpus observations used only contiguous candidates and remain comparable. Corpus entries now also include `readingTargets` (top-level reading order); `operationObservationHash` pins these and `operationTargets` counts all projected reading targets, including nested targets, by operation/state. These metrics measure engine coverage only.

For the private comparison, keep the P02 report you already generated (`benchmark-results/semantic-p02.json`). If it does not exist and `semantic-gen.json` is still P02, copy it before the new gate; otherwise regenerate P02 in an isolated ASTAGS-26 tree. Run:

```powershell
npm run check:m02
node benchmark/semantic.mjs --out semantic-p03.json --compare semantic-p02.json
```

The direct Node invocation avoids the PowerShell/npm argument-forwarding issue seen by the user. Both structural and semantic benchmark callers now supply complete-passage scope only for explicit indexed single-verse associations; inherited candidates do not authorize passage-boundary resolution or passage-specific references. The P03 baseline pins all three synthetic suites, the same source/entry cohorts, the ordered lemma and reading-target observation hashes and the operation-target state counts. See [M02-P03](../docs/milestones/M02-P03.md).

### M02-P04 — Reference resolution and review observations

`reference-cases.json` and `reference-metrics.mjs` add 27 synthetic cases with 51 explicit state/identity/unit/qualification expectations; `referenceSynthetic` includes ordered observations, counts and case manifest hash. The P03 replay matches 13/27 cases, 34/51 observations with three false-resolution observations. P04 matches 27/27 and 51/51, zero false resolutions. This is not a scholarly gold standard. The synthetic reviewer string is only fixture data. The corpus `referenceObservations` includes occurrence counts and ordered absolute apparatus offsets/roles/candidate IDs across all projected scopes, including counter-evidence, linked parts, nested readings and lemma-side evidence. The observation hash and counts are pinned; reports remain private and are a review queue, not approved assertions. Direct reading identity counters are unchanged in meaning. All 147 P03 lemma targets and reading-target observation hash are retained; character coverage remains 84.76%. See [M02-P04](../docs/milestones/M02-P04.md).

ASTAGS-27's archived default report is P02 despite containing P03 code. Regenerate the named P03 report on the **unmodified** P03 tree before applying P04, if not already present:

```powershell
npm run build
node benchmark/semantic.mjs --out semantic-p03.json
```

After applying P04:

```powershell
npm run check:m02
node benchmark/semantic.mjs --out semantic-p04.json --compare semantic-p03.json
```

Expected lemma transitions: 147 resolved unchanged, 81 unresolved unchanged; no changed spans. The existing comparison is intentionally a lemma-target comparison; reference and operation observations have their own acceptance snapshots. Do not compare stale report filenames as though they identify actual engine versions.

### M02-P05 — Witness sets and Kopfleiste

The 32 synthetic cases in `witness-set-cases.json` evaluate 40 observations (all match; zero false resolutions in these fixtures). `witnessSetSynthetic` records case results and manifest hash; `corpus.witnessSetObservations` records scoped group/linked membership and availability observations plus header terms, their coordinates and separate hashes. All previous cohorts and observation hashes remain unchanged. Candidate coverage is not accuracy. Reports remain private; the baseline contains aggregate counts/hashes only. Use `node benchmark/semantic.mjs --out semantic-p05.json --compare semantic-p04.json` after building, avoiding npm argument forwarding. See [M02-P05](../docs/milestones/M02-P05.md).

### M02-P06 — conservative recovery

The fixed 37-record Genesis cohort and legacy baseline are unchanged. P06 classifies 5364/6317 fixed-cohort characters (84.91%, P05 5354/6317), with 198/248 complete groups (P05 195/248). Whole-record coverage is 6067/8365 (P05 6007/8365). Agreement on jointly classified characters is 3857/4550; disagreements 693. These are engineering comparisons, not accuracy. The semantic gate retains frozen P05 observations for the original 228 entries and all 147 resolved lemma targets, separately from the expanded 230-entry / 149-resolved-target projection. Remainder observations are counted separately from witness sets; one projected expression remains unresolved.

### M02-P06b — scoped remainder resolution

The `m02p06b` baseline entry records the new engine and inherits the entire frozen P06 snapshot, rather than replacing it. The synthetic scoped-remainder fixtures run as part of `npm run check`; they test both resolved and abstaining cases without activating the draft Genesis scope. The 37-record private cohort, 5364/6317 classified characters, 198/248 complete-group proxy, 230 entries, 149 resolved targets, all reference/witness-set hashes and one unresolved remainder remain unchanged. The additional private corpus test covers the actual cross-page orphan without merging it. No increased coverage or scholarly approval is claimed.

## M02-P06c: whole-record provisional framing coverage

The existing report's `corpus.currentRecognized` and legacy comparison remain the primary structural measurements. `recoveryCoverage` adds per-record eligible, primary, additional provisional and combined classified characters, candidate full/partial/unsupported unit counts, and syntax diagnostic code counts. Provisional counts apply the same role mapping to the alternative ledger only, excluding characters already classified by the primary ledger; they do not imply confirmed framing or semantic interpretation. The fixed sample has 6067 primary + 100 provisional = 6167/8365 combined (73.72%), all additional coverage from Genesis 1:6 (20 primary + 100 provisional of 172). Frozen legacy and semantic baselines remain unchanged; m02p06c inherits m02p06b. This report is private and generated locally. See [M02-P06c](../docs/milestones/M02-P06c.md).

## M02-P06d: additive primary coverage

Whole-record primary coverage is 6532/8365 (78.09%), compared with 6067/8365 in P06c; combined provisional coverage is 6632/8365 (79.28%). Fixed legacy cohort 5732/6317 (90.74%), 212/248 complete-group proxy; agreement on jointly classified characters 3993/4875, not accuracy. The report adds per-record `primaryRoleRuns` (consecutive eligible UTF-16 character start offsets, coarse role) and semantic `readingSpans` (absolute original apparatus spans in reading-target order). `p06d-additions.json` pins the previous role and complete-group hashes and enumerates added offsets/entry/reading spans without source text. Removing these additions reproduces the P06c primary roles and the frozen P06/P05 semantic observation hashes. New snapshot `m02p06d` is appended; prior snapshots are retained. The 85% whole-record primary goal is not met. See [M02-P06d](../docs/milestones/M02-P06d.md).

## M02-P06e: complex operations and additive coverage

Whole-record primary coverage is 6801/8365 (81.30%), +269 characters over P06d; combined provisional coverage is 6901/8365 (82.50%). Fixed legacy cohort 5803/6317 (91.86%), 221/248 complete-group proxy; agreement on jointly classified characters 4018/4918 (81.70%), not accuracy. `p06e-additions.json` stores only coordinates, IDs and previous hashes. The gates subtract P06e additions before checking the entire P06d cohort, then continue checking P06/P05 observations with the previous additions file. Earlier snapshots remain intact. No changes to the 37-record denominator or provisional Genesis 1:6 recovery. See [M02-P06e](../docs/milestones/M02-P06e.md).

## M02-P06f: nested and critical notation

Whole-record primary coverage is 6982/8365 (83.47%), +181 characters over P06e; combined provisional coverage is 7082/8365 (84.66%). Fixed legacy cohort 5845/6317 (92.53%), 226/248 complete-group proxy; agreement on jointly classified characters 4039/4947 (81.65%), not accuracy. `p06f-additions.json` stores coordinates and prior hashes; remove only those additions to verify the complete P06e cohort before verifying earlier snapshots. The 37-record denominator and the 100-character provisional gain in Genesis 1:6 are unchanged. See [M02-P06f](../docs/milestones/M02-P06f.md).

## Build 56 — Unknown-content and source evidence diagnostics

Run `npm run benchmark:diagnostics` with the original private Genesis pair and the complete validated `reference-data/sources/genesis/` collection. The independent development tool produces `benchmark-results/gen-diagnostics.json` and a prioritized `benchmark-results/gen-diagnostics.md`. It uses the same fixed record cohort, eligible scalar denominator and primary/provisional role projection as the structural benchmark, with source evidence bound for the separate semantic observation queue. It lists out-of-cohort records without adding them to the coverage denominator. Exact written-label matches and explicitly source-linked review routes are non-selecting development leads; do not treat them as resolved meanings, missing-evidence determinations or scholarly gold. The source catalogue inventory distinguishes configured bindings from actual draft-use occurrences. Both reports are ignored private local outputs; do not include them in overlays. `npm run test:diagnostics` runs the two existing benchmarks and the private diagnostic integration; the combined release gate includes the new report and test. See [Build 56](../docs/builds/56.md).

## Build 57 — Source-evidence expansion

The same diagnostic command now inventories 84 bindings, 75 consumption-enabled entries and 560 actual draft uses across 54 distinct source records. Primary/provisional/unknown coverage and the profile-only semantic benchmark remain unchanged. The new corpus gate compares full semantic entries against the hash-pinned Build 56 profile, ignoring only the explicitly added source definitions. See [Build 57](../docs/builds/57.md).

## Build 58 — Scoped editorial and named-work source evidence

`npm run benchmark:diagnostics` reports 115 bindings, 106 consumption-enabled, 601 actual draft uses across 74 distinct catalogue records (25 new editorial marker uses and 16 named-work uses). Same frozen structural and semantic denominators and outcomes. Actual evidence use does not measure scholarly resolution.

## Build 59 — Recursive alternatives, first pass

Whole-record primary coverage is 7,226/8,365 (86.38%), +212 characters; +100 provisional remains separate. Complete paired groups 228/248; comparable character coverage remains 5,845/6,317. `build59-additions.json` pins the additive roles, newly complete group, reading and newly enabled insertion anchor, plus semantic observation counts and hashes. The gates subtract only those additions before checking all earlier snapshots; the private corpus gate compares full semantic entries and syntax trees against the reconstructed Build 58 profile. Actual draft evidence use reaches 619 occurrences across 75 records, without new bindings. The 37-record denominator and search limits remain unchanged. See [Build 59](../docs/builds/59.md).

## Build 61 — Strict recognition and future source reconstruction

Whole-record primary coverage is 7,453/8,365 (89.10%), +57 characters; 100 existing provisional framing characters remain separate (combined 7,553/8,365, 90.29%). The paired subset is 5,902/6,317, with 230/248 complete groups. `build61-additions.json` pins only the new source-coordinate roles, complete group, entry and semantic observations, preserving previous hashes and interpretations. Source preservation remains mandatory; no source reconstruction was performed. Future reconstruction-assisted recognition must be measured separately from primary and existing provisional framing, against the same original eligible characters. Report virtual edits, competing candidates and dependent interpretations; hypothetical inserted characters never increase the numerator or denominator. Do not equate parse success or fewer unknowns with correct transcription. See [ADR-056](../docs/architecture/DECISIONS.md#adr-056--immutable-source-and-explicit-reconstruction-build-61) and [Build 61](../docs/builds/61.md).

## Build 62 — Continuation context and anomaly diagnostics

`npm run benchmark:diagnostics` writes report v2 with `sourceContext` (continuation counts, mapped candidate fragments and diagnostics, skipped record spans, apparatus anomaly counts and deduplicated main-text lexical observations), per-record `sourceAnomalies`, and original-span links from existing gaps. The Markdown companion lists the continuation decisions and exact anomaly locations. This is diagnostic-only: two matched context candidates, two boundary-separated and one unmatched; two apparatus guard observations, three distinct main-text lexical unknowns. Keep every candidate outside primary, provisional, semantic and future reconstruction-assisted metrics. No virtual edits yet. Fixed cohort 7,453/8,365 primary, 100 provisional, 812 unknown; existing historical regression expectations unchanged. See [Build 62](../docs/builds/62.md).

## Build 63 — Virtual guard reconstruction possibilities

Report v3 adds `sourceReconstruction` with the bounded local guard search, unreviewed virtual edit hypotheses and mapped structural observations. It distinguishes full/partial/ambiguous matches and truncated searches. The candidate metric counts only unchanged original eligible scalars assigned roles by uniquely matched complete candidate fragments; inserted, deleted or substituted characters never count. Previously unknown and previously provisional counts, candidate maxima and unions are separate, not consensus or confirmed coverage. Gen 1:6: 192 trials, 54 retained partial hypotheses, truncated, 25 previously unknown and 94 previously provisional characters in the respective unions (also the maxima in a single hypothesis). Primary 7,453/8,365 and existing provisional 100 unchanged, no semantic promotion. JSON report includes private virtual and original excerpts; keep local. See [Build 63](../docs/builds/63.md).


## Build 64 — Conditional reconstruction agreement

Report v4 adds per-review `consensus` to `sourceReconstruction`. Every eligible original scalar outside primary coverage in a searched record has a role and scope disposition (`shared`, `single-hypothesis`, `partial-support`, `competing`, `unsupported`) plus alternatives and abstaining candidate IDs. Scope compares the wholly observed token and full original-coordinate grammar ancestry; mapped paths do not establish semantic values. `candidateCount` counts distinct edit ledgers; `distinctVirtualTexts` distinguishes duplicate virtual strings without treating either as independent evidence. Each alternative links to whole supporting candidate ledgers and the edit intersection. All edits are potential dependencies, not proven necessary edits. `restricted-search-only` / `incomplete-search-only` / `no-hypotheses` qualifies the agreement. Gen 1:6: 52 unknown and 100 provisional scalars considered; unknown roles 25 partial, 27 unsupported, zero shared; unknown scopes 19 partial, 33 unsupported, zero shared; provisional roles and scopes 77 shared, 17 partial, 6 unsupported each. All 54 hypotheses are partial and the search truncated. No change to strict or provisional coverage. Keep the report private. See [Build 64](../docs/builds/64.md).

## Build 65 — Alignment review and occurrence comparison

Report v5 adds `alignmentReview` with 93 unresolved lemma targets (46 explicit endpoint reviews, 28 simple implicit reviews, 19 deferred). It records the prior target disposition, full-excerpt occurrence ledgers by ordinary comparison mode, requested ordinal, independently aligned neighbouring anchors, original coordinates and bounded relaxed word windows. There are 46 conflicting ordinal checks and 42 targets with at least one relaxed window. Endpoint/marker and window counts are observations, not resolved targets. No change to ordinary structural or semantic scores. Preserve both original sources; neither a near match nor a variant difference proves a defect. See [Build 65](../docs/builds/65.md).

**Build 66:** report v6 adds `ordinalAlignment`, conditional complete lemma and dependent reading-target hypotheses with original-coordinate markers and contextual bounds. Genesis has no reviewed counting opt-in. The counterfactual is excluded from all ordinary coverage and semantic counts; the prior occurrence-ledger report remains intact.

### Build 67: passage extent and Kopfleiste review

`npm run benchmark:diagnostics` now generates report v7, including `availabilityReview`. `profiles/drafts/genesis-availability.json` holds manually extracted, draft interval assertions and header convention selectors; exact private source snapshot hashes are checked before binding. Report source anchors and original term/notation spans, all applicable facts, header membership/universe candidates and review flags. A reported loss is not a variant omission; later supplementation, fragmentary extent, restricted collation and unsafe silence remain separate. Only explicitly asserted complete passages participate. Counts of assertion-to-record or assertion-to-notation links are not counts of distinct witnesses, independent contradictions or established availability. The ordinary structural and semantic benchmarks exclude this review data. See [Build 67](../docs/builds/67.md).

### Build 68: conditional passage availability

Report v8 adds `availabilityReconciliation`, a separate candidate-relative review of existing header members. Each original candidate is partitioned into conditional exclusion, existing header-unavailable and remaining review indices, with conflicts retained in the latter. Remaining is not available. Exact source-linked extent IDs, identity applicability premises, original header term links, group definition interval applicability, explicit individual mention spans, opaque terms and remainder blockers remain inspectable. No aggregate or complement is expanded. All projections are incomplete and excluded from ordinary tagging/semantic metrics. See [Build 68](../docs/builds/68.md).

### Build 69: consolidated coverage audit

`npm run benchmark:diagnostics` now generates report v9, including `coverageAudit` (contract v1). The Markdown report ends with the ranked structural queue, distinct measured evidence-use channels, scholarly verification priorities and out-of-cohort inventory. The JSON retains all gap and semantic row references, original UTF-16 coordinates and catalogue keys. First-action assignments partition whole fragments, not proven causes or projected gains. A catalogue label search is not an evidence use; extent/header observations are counted independently of ordinary binding use. No observed use is not proof of unused knowledge. All earlier report sections and strict/semantic denominators are retained. The source-dependent integration tests pin the complete audit and the standalone audit unit tests run without private files.

### Build 70: context-aware terminal projection

The existing role map is supplemented by a separately versioned, validated direct-terminal projection (`profiles/drafts/genesis-structural-roles.json`). The primary metric remains original eligible characters; only previously unclassified terminals within uniquely matched fragments are added, and earlier roles are pinned by `build70-additions.json`. Primary 7,620/8,365 (91.09%), provisional 102 and unknown 643; comparable subset 6,016/6,317. Diagnostic report v10 records the projection configuration hash and recomputes role and reconstruction observations without altering candidate syntax or semantic resolutions. Reconstruction and provisional coverage remain separate. See [Build 70](../docs/builds/70.md).


## M03 maintenance

Run `npm run clean:benchmarks` for a dry run, `npm run clean:benchmarks:apply` for known reproducible reports. Preserve historical comparison snapshots unless separately archived (`npm run clean:benchmarks:all` is an explicit opt-in). The active test fixtures, benchmark definitions, baseline hashes and source data are not cleanup targets. See [P07](../docs/milestones/M03-P07.md).

Build 72 (M04-P03): 8,056/8,365 primary (96.31%), +102 provisional; 207 unknown. The paired complete-group proxy is 240/248, comparable coverage 6,153/6,317, and joint-role agreement 4,200/5,162. The Build 72 additive pin preserves all Build 71 roles and semantic observations; these are engineering measures, not independent scholarly validation.
