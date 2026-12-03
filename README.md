# ASTAGS

**Automated semantic tagging of critical apparatuses.**

ASTAGS aims to turn the densely encoded information in scholarly critical apparatuses into reliable, searchable and computationally usable data. Its starting point is the Göttingen Septuagint (SVTG), but the long-term goal is an edition-independent parsing platform that can be adapted to other textual traditions.

The project takes its name and scientific foundation from Tuukka Kauhanen and Hannu Kalavainen's 2019 SBL presentation, *Automated Semantic Tagging of the Göttingen Septuagint Apparatus*. The new application will build on that research, the associated XS:SVTG schema and lessons from Job Purho's 2020 Python proof of concept.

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

## Project status

**M02-P04 — reference data model and resolution (engineering preview, not a public or scholarly release).** The supplied ASTAGS-27 P03 code passed its full gate; its archived default semantic report was still P02, so P03 was regenerated before implementation. Genesis profile 0.16 (semantic rules 0.11), reference dataset 0.8 and interchange 0.1 remain draft/preview contracts. P04 adds scoped distinct-identity selection, corroborating reference evidence, author-specific bibliographic candidates, reviewed locator mapping support and explicit qualification review status. All 352 Genesis witness/author assertions and 31 new bibliographic assertions remain draft. No availability or group expansion is inferred. All 147/228 P03 lemma targets and operation-target observations are retained. The new reference suite passes 27/27 cases (51/51 observations); these are engineering expectations, not scholarly accuracy. See [M02-P04](docs/milestones/M02-P04.md), [M02-P03](docs/milestones/M02-P03.md), [M02-P02](docs/milestones/M02-P02.md), [M02-P01](docs/milestones/M02-P01.md) and [M01 acceptance and remaining gates](docs/milestones/M01-P07d.md).

Fixed-cohort character coverage is 84.76% (5354/6317), versus 83.47% (5273/6317) for the legacy prototype. Complete-group proxy: 195/248 versus legacy 108/248; agreement on jointly classified characters 3852/4540 (84.85%), 688 disagreements. This meets the numerical target on the fixed Genesis cohort, not scholarly correctness or full-edition coverage. P07a adds the targeted draft disagreement review; P07b adds semantic invariant validation and interchange JSON; P07c-UI adds paired corpus loading. Independent scholarly review, clean dependency installation and rights/license clearance remain outstanding.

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

Runs strict compilation and standard tests, registry synchronization, the full private corpus suite, deterministic benchmark tests, a fresh benchmark/review, M01 structural snapshot regression on the successor, and the M02-P04 semantic, operation-target and reference snapshot/determinism gate. `npm run check:m01` remains the structural regression gate; the exact original M01 candidate metadata is archived in ASTAGS-22. Requires the four original text files, frozen Genesis XML and Python 3 (for the historical XML adapter). Missing or changed inputs fail the command; there is no silent skip or substitute corpus. The normal `npm run check` remains available without private inputs. Reports remain in ignored `benchmark-results/`; the final test prints engineering acceptance and the outstanding scholarly/public-release gates. This command does not install dependencies, run the optional browser harness, or claim scholarly correctness. For browser acceptance and the scope of the snapshot see [P07d](docs/milestones/M01-P07d.md).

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

Interchange 0.1 is a versioned research-data preview with source excerpts, semantic entries, uncertainty and complete fragment ledger. Valid partial results pass the validator; error/invalid/unsupported semantic invocations remain diagnostic-only. See the [interchange contract and structural schema](docs/architecture/INTERCHANGE.md). Validation checks consistency, not scholarly correctness. No additional dependency or external service is required.

### Start the local workbench

```sh
npm start
```

Open **http://127.0.0.1:8765/** in a browser. The server binds to loopback only; stop it with Ctrl+C. `PORT` may be set to change the port. No external service, account or data upload is required. Do not expose this engineering preview to a public network.

1. In **Source documents** (the default), click **Open corpus…**. Select the folder and corpus in the app-owned dialog (Genesis is preselected when available). The dialog shows the main text and apparatus paths; **Load corpus** reads both and selects the first compatible explicit Apparatus I record if available. Then click **Parse apparatus**, or change chapter, verse or apparatus record first. On desktop the dialog is movable by its header and resizable at the bottom-right corner. For subsequent passages, a single eligible apparatus record is selected automatically; multiple records require a choice. The exact excerpts and metadata appear below. Expand **Individual files (advanced)** if your files do not follow the library layout.
2. Alternatively, switch to **Manual excerpt** and paste/load excerpts, or click **Load synthetic example**. Manual and document selections are separate; switching modes invalidates the displayed result without overwriting the other input. The optional locator belongs only to manual input.
3. The app switches to **Results**, opening **Interpretation** first. Use the Syntax, Diagnostics, Tokens and Source tabs for technical inspection. Click **Export interchange JSON** for validated complete or partial semantic research data; use **Export diagnostic JSON** for the complete invocation, including failed and syntax-only runs, with configuration snapshots and both local and original coordinates. Interchange is disabled if validation fails; see Diagnostics for the reason. Return to **Input** to select another passage; changing the input invalidates the previous result. Custom profiles are available under **Edition & advanced settings**; the built-in profile loads the draft reference dataset, while custom profiles currently run without browser-loaded reference datasets.

Framing follows the selected profile automatically; no confirmation checkbox. For Genesis 0.14 (unchanged framing from 0.12), a single top-level `|` flanked by profile whitespace or excerpt edges is a provisional structural boundary; inline/one-sided candidates remain intact and diagnosed. Guarded and double bars are not split. This is not a full contextual interpretation of bars.

Full files up to 8 MiB each are indexed in memory; only the selected record and matching single-verse main text are parsed. Headers, sections and continuation candidates remain in the index. Multi-verse records are not automatically joined. The local library API reads only catalogued paired text files from the configured root; arbitrary repository paths, private reference data, legacy XML and reports remain unserved. Custom profile JSON files have a separate 256 KiB limit; manual excerpt files have a 64 KiB limit; selected/manual text has a 16,000 UTF-16 code unit preview limit. Use UTF-8 file loading for exact bytes and line endings. File previews are read-only until detached. Local inputs are not persisted across reloads. See [P04 acceptance](docs/milestones/M01-P04.md#local-acceptance).

### Local corpus library folder

By default, the library scans `test-input/` and its immediate child corpus folders for matching `<book>.txt` names in `maintext/` and `apparatus/`. The existing Genesis pair is ready to use with no rearrangement. Incomplete pairs are visible but unavailable; Isaiah is listed but cannot be loaded with the built-in Genesis profile. Only paired text files are read, and a failed pair load leaves the current selection unchanged. The actual document layout is checked before a new pair is accepted; matching filenames alone do not prove scholarly identity.

For a different library, stop the server and set its root before restarting. In PowerShell:

```powershell
$env:ASTAGS_CORPUS_ROOT = 'C:\Research\ASTAGS-Corpora'
npm start
```

Remove the environment variable to return to the default (`Remove-Item Env:ASTAGS_CORPUS_ROOT`), or set it to `off` to disable the local library and use individual file selection. Use the exact printed `http://127.0.0.1:PORT/` URL. The dialog does not browse arbitrary drives, parent paths or deeper directories; select the intended root at startup. See [private input layout](test-input/README.md).

The library is a local read-only convenience, not a public file server. No corpus content is uploaded to an external service. Exact original bytes are transferred from the local Node server to the local browser; the parser still runs in the browser. The server rejects unapproved paths, symlinked descendants, cross-origin requests and writes. Keep the library root restricted to trusted local inputs, and never expose the workbench to a public network. The old core smoke page is not exposed by the workbench server.

## Documentation

- [Project description and goals](docs/PROJECT.md) — scientific objectives, architecture, research workflows, requirements, scope and development roadmap.
- [Development and agent instructions](AGENTS.md) — mandatory working principles for contributors and coding agents.
- [Milestone 1 — First working webapp](docs/milestones/M01.md) — proposed v0.1.0 scope, development passes and release criteria.
- [P06 attestation expansion](docs/milestones/M01-P06.md) — registry-backed grammar, linked sigla and updated scores.
- [P06e scoped counter evidence](docs/milestones/M01-P06e.md) — lemma-side and counter evidence, citation extent, notation-only variants, transposition operands.
- [M02-P01 semantic benchmark and alignment](docs/milestones/M02-P01.md) — configurable explicit alignment and state/span evaluation.
- [M02-P02 abbreviations and contextual lemma inference](docs/milestones/M02-P02.md) — marked prefixes, neighbouring anchors and implicit candidates/operations.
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
- Historical prototype: [jobpurho/astags](https://github.com/jobpurho/astags) (a 30 May 2020 snapshot is available in the project source materials).

## Research provenance and licensing

The intended project is open source, in keeping with the 2019 research vision. The successor's license, attribution requirements and permission to redistribute historical code, schemas and apparatus texts must still be clarified. Access to an edition or a digitized text does not establish redistribution rights. Do not publish protected research material or incorporate unlicensed historical code into the successor without authorization.
