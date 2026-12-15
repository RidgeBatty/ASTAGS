# ASTAGS — project description and goals

**Status:** initial project charter and technical direction; proposed, not an implementation specification or a description of existing functionality.

## 1. Background and scientific motivation

ASTAGS originates in Tuukka Kauhanen and Hannu Kalavainen's presentation *Automated Semantic Tagging of the Göttingen Septuagint Apparatus* at the 2019 SBL Annual Meeting in San Diego (manuscript version 20 November 2019). ASTAGS stands for Automated Semantic Tagging of the Göttingen Septuagint Apparatus. The project now aims to generalize the approach while preserving the scientific requirements established in that work.

The critical apparatus of a scholarly edition compresses a substantial body of textual evidence into a specialized notation. It describes variation relative to the editorial text, the witnesses that attest readings, the nature of their testimony, editorial observations, and sometimes relevant evidence from translations or quotations. An experienced textual critic can interpret these conventions, but ordinary digital text searches cannot reliably recover their meanings or relationships.

The 2019 paper identifies cases in which existing electronic apparatuses misidentify a manuscript-group abbreviation as a Latin word, a superscript as a different witness, or a page number as a manuscript siglum. It also describes limitations arising from unexpanded witness groups, absent links to the main text and the lack of lexical and grammatical annotation. These examples motivate semantic tagging rather than a merely typographical digital reproduction.

The original proposal describes an automatic, data-driven algorithm informed by an XML schema, an XML skeleton and reference files. It envisages character-level preprocessing, tokenization, contextual classification, backtracking, lemma matching and XML generation, as well as later database import and scholarly analysis. The supplied XS:SVTG schema embodies detailed distinctions for Göttingen apparatus notation. It is intended to capture the content of existing apparatuses, not necessarily to define the optimal database representation. This distinction is important for the successor.

## 2. Mission and scope

The mission is to make the scholarly information encoded in critical apparatuses computationally accessible, without losing the evidence or hiding the uncertainty on which scholarly conclusions depend.

ASTAGS should become both an adaptable parsing platform and a practical web-based research environment. It must be usable by scholars who do not program, while producing sufficiently transparent and interoperable data for technical users, edition projects and downstream research software.

The Göttingen Septuagint is the primary development and validation domain. The initial parser will address a well-defined subset of its notation, then broaden coverage across volumes and apparatus types. The longer-term ambition is to support apparatuses from other textual traditions, including classical and biblical editions, through configurable edition profiles and isolated extension mechanisms.

“Any apparatus” is an aspirational capability, not a promise that arbitrary undocumented notation can be interpreted automatically. An edition may require a new grammar, a registry, scholarly input or previously unsupported semantic constructs. Some information may be irrecoverable from plain text or OCR, even with a correct profile. The software should identify such limits rather than manufacture an interpretation. For M01, plain text is the accepted working corpus format. Interpret ambiguities case by case using existing contextual and edition evidence, without attempting to obtain or reconstruct rich-text corpus versions.

### Source integrity and suspected transcription defects (Build 61)

The supplied apparatus and main text are evidence, not necessarily flawless transcriptions of the printed edition. OCR and transcription can omit, insert or substitute punctuation, sigla or words. ASTAGS must not correct the input or learn defective forms as grammar. Ordinary normalization is a reversible comparison aid, not source repair. Distinguish unsupported grammar, insufficient evidence and suspected source anomalies; none implies the others.

The reconstruction layer proposes bounded virtual alterations after strict parsing fails or yields an anomaly. It will reuse the edition grammar, preserve original coordinates and record candidate edits, justification, provenance and review status. A successful reparse is not proof of a correction. Dependent interpretations remain reconstructed, and conflicting candidates retain their uncertainty; only supported common information can be projected without choosing a candidate. Apparatus/main-text disagreement alone does not establish which source is defective. Initial work will address structural delimiters; textual and identity reconstruction requires stronger evidence. Separate strict and reconstruction-assisted coverage on the original denominator. See [ADR-056](architecture/DECISIONS.md#adr-056--immutable-source-and-explicit-reconstruction-build-61). Build 61 establishes the policy. Build 63 implements the initial guard-delimiter candidate search as a separate review API and diagnostic report. Build 64 compares all retained hypotheses, including abstentions, and records mapped grammatical scope paths and supporting edit ledgers as prerequisites for semantic dependency tracking. It does not derive actual semantic fields from virtual text; model-level dependency propagation, review/UI and other reconstruction operations remain deferred. See ADR-058/059 and [Build 64](builds/64.md). **Build 74:** the explicit reconstruction review panel exposes original/virtual delimiter edits, scoped syntactic support across all retained hypotheses and source-linked client-reported review snapshots. No semantic resolution or reconstruction-assisted primary coverage is activated. See [M04-P05](milestones/M04-P05.md). Build 65 adds original-source alignment diagnostics, independent contextual anchors and separate occurrence ledgers; no textual repairs or new established targets. See ADR-060 and [Build 65](builds/65.md).

**Build 62 update:** A diagnostic-only continuation probe tests exact mapped boundary fragments across records/pages without modifying either source or promoting passage/attestation scope. Guard and lexical observations remain distinct from unsupported grammar and unresolved semantics; main-text lexical leads are reported separately. See [ADR-057](architecture/DECISIONS.md#adr-057--segmented-continuation-probes-and-source-anomaly-observations-build-62) and [Build 62](builds/62.md). No virtual edit engine yet.

## 3. Core project goals

### 3.1 Semantic recognition and structure

Identify the informational roles and hierarchical relationships of apparatus components, including variation units, lemmas, variant readings, operators, attestations, witness groups, witness qualifications, bibliographical citations, notes, subvariants and other edition-specific constructs.

The target is interpretation, not simply labelling fragments of a string. A hyphen may denote a range, a group connector, an exclusion or an abbreviation depending on context. A Roman numeral may be a citation volume or part of a different notation. The parser must use grammatical constraints and reference information to distinguish plausible readings of the notation.

### 3.2 Main-text alignment

Link variation units and individual readings to the appropriate portions of the base text. Support explicit and implicit lemmas, repeated words with ordinal markers, ranges, abbreviated forms, transpositions, omissions, additions and cross-passage references. The model should support insertion anchors, discontiguous spans and unresolved targets where necessary, rather than forcing every variation into a single continuous word range.

**Build 66:** A reviewed, profile-owned ordinal counting policy may be applied only after ordinary alignment to a uniquely matched explicit lemma in an asserted complete passage. A separate counterfactual evaluates complete targets without adopting the convention; the Genesis profile remains unchanged. See [ADR-061](architecture/DECISIONS.md) and [Build 66](builds/66.md).

Distinguish the apparatus lemma (the base-text segment under discussion) from linguistic lemmatization (identification of a dictionary headword). Morphological and lexical annotation can be added separately to base-text and variant words, supporting later linguistic queries.

### 3.3 Witness and attestation resolution

Treat witness sigla as references to scholarly entities and distinguish explicit testimony from inferences based on the notation. Handle manuscript hands and corrections, group membership, exclusions, qualifications, ancient versions, patristic sources and other evidence as appropriate to the edition.

The availability of a witness may vary by passage. General attestation information, including the Göttingen Kopfleiste, is essential for interpreting implicit attestations and expressions such as *rel* or *rell*. A witness that is not available at a passage must not be treated as attesting the editorial text simply because it is absent from the variant list.

Where group expansion is possible, retain both the original group notation and its resolved members, including the rules and reference data used. Keep unresolved or disputed memberships visible.

**Build 67:** A separate source-linked draft passage extent review compares manually extracted manuscript descriptions and header conventions with ordinary parsed candidates. Physical extent, collation history, supplementation and page-level header evidence remain separate from actual availability and reading attestation. No draft observation authorizes filtering a witness set or computing a remainder. See [ADR-062](architecture/DECISIONS.md) and [Build 67](builds/67.md).

**Build 68:** Conditional availability review uses the existing passage-scoped group membership and exact qualified member candidates, withholding conditional exclusions when extent facts or explicit mentions compete. It keeps original page state and group definitions, records draft premises, and leaves remainder and aggregate expansion unresolved. No positive availability follows from a retained candidate. See ADR-063 and [Build 68](builds/68.md).

### 3.4 Reliable, interoperable data

Produce machine-readable data with precise source references, stable identifiers, typed relationships and explicit uncertainty. Support TEI-derived XML (initially including the existing XS:SVTG vocabulary where appropriate), structured JSON and later database or research-specific exports. Validate exported documents against the intended schema version and check semantic constraints separately.

Preserving the supplied scholarly information is more important than reproducing the exact shape of a historical XML output. The existing schema's custom elements must nevertheless be understood and mapped deliberately; they should not disappear merely to simplify implementation.

### 3.5 Usability for researchers

Provide a usable web application for importing, inspecting, correcting, validating, searching and exporting an apparatus. Researchers should be able to examine the connection between an original entry, its interpretation and supporting evidence without having to read XML. Technical users should be able to use the same parsing functionality programmatically.

### 3.6 Extensibility and reproducibility

Make the generic parser independent of the conventions of a single book or edition. Document and version edition profiles, data model contracts, reference resources and exports. Provide repeatable results from the same inputs and versions, and preserve a review trail when human interpretation changes an automatic result.

## 4. Research workflows

The original paper describes searching for forms of a Greek word, identifying variants attested by a manuscript or group, examining agreements between witnesses and recovering continuous witness text. It also proposes using semantic tagging to validate apparatuses in editorial projects and to make compressed apparatus notation more accessible to non-specialists. The following proposed workflows develop those objectives into product requirements.

| Workflow | Intended outcome |
| --- | --- |
| Import and parse | Select an apparatus, main text and edition profile; obtain structured results and a report of unresolved information. |
| Inspect and correct | View the original entry alongside tokens, interpreted components, base-text anchors, witnesses and diagnostics; record a correction without overwriting the source. |
| Witness search | Find readings explicitly or implicitly attested by a witness, group or specified hand, with the basis of each result visible. |
| Witness comparison | Find agreements and disagreements between selected witnesses, filtered by availability, passage, operation and review status. |
| Linguistic research | Search variants by word form, lexical lemma, morphology or operation, when the relevant language annotations exist. |
| Text reconstruction | Recover the attested text of a selected witness or hand to the degree supported by the apparatus, explicitly marking gaps and uncertain segments. |
| Editorial validation | Flag inconsistent lemmas, nonexistent word references, conflicting witness claims or discrepancies with the Kopfleiste for scholarly review. |
| Interoperability | Export validated XML, structured data and attestation tables suitable for external analysis, potentially including genealogical methods such as CBGM-related workflows. |

ASTAGS does not itself establish an original text or decide which variant is oldest. It makes the editorially reported evidence easier to access and investigate. Textual-critical judgement remains with the researcher. Apparatus-based reconstructions must not be represented as full diplomatic transcriptions of manuscripts; they inherit the selectivity and limitations of the critical edition.

## 5. Source material and historical implementation

The historical assets are valuable but have different roles:

- The 2019 paper supplies the research objectives, terminology, example cases and conceptual algorithm.
- The supplied XS:SVTG XSD files (`document.xsd`, `nontei.xsd`, `teibased.xsd`, `xml.xsd`, `dcr.xsd`) describe a TEI-derived representation, including custom elements such as `segRange`, `segImplied`, `segOperator`, `attest`, `witGrp`, `witSpec` and `segExclusion`. Review namespace declarations, schema dependencies and conformance before treating them as production validators.
- Josi Purhonen's Python prototype (30 May 2020 snapshot, commit `8199637c1f55789e230de4eb3cc71acb97ba477d`) contains Genesis and Isaiah input/output examples, contextual heuristics, pointer handling, recursive XML generation, tests and Finnish-language documentation. Its documented requirements and known problems supply useful test cases.

The prototype demonstrates that meaningful partial tagging is achievable. It also illustrates architectural risks. Its parsing rules are distributed among regular expressions, modules and configuration files; pointer information is embedded in intermediate strings; XML-element selection drives much of its interpretation; and first-match recognition can misclassify ambiguous content. Purhonen's own TODO notes discuss replacing the intermediate string structure, incomplete multiword implicit lemma handling, general attestation, testing and validation.

The proposed successor should learn from these experiments but should not assume that the existing code or generated XML is a reliable reference implementation. Preserve historical materials separately. Extract scholarly examples and requirements, validate them with domain experts, and independently implement a coherent parsing pipeline. Review reuse permissions before copying code or distributing any source data.

## 6. Proposed architecture

The following responsibilities are logical boundaries, not prescribed packages or a fixed deployment topology.

```text
 Main text + apparatus + source metadata
                   |
        Ingestion / normalization
                   |
        Lossless lexical analysis
                   |
           Syntactic parser <---- Edition profile
                   |              grammar, lexicons,
           Semantic resolution <-- registries, rules
                   |
     Structured model + diagnostics
                   |
     Validation / review / corrections
                   |
       +-----------+-----------+
       |           |           |
      XML        JSON     Research queries
       |           |           |
       +-----------+-----------+
                   |
        Web application / API / CLI
```

Although the diagram presents a logical sequence, the implementation may use constrained lookahead, backtracking, incremental parsing or semantic feedback to disambiguate a grammatical structure. It should not impose artificial one-way dependencies where real apparatus conventions require context.

### 6.1 Input and source representation

Begin with documented UTF-8 plain-text input conventions for the available Göttingen samples. Preserve the original document and record passage boundaries, source IDs and spans. Introduce adapters for formatted documents or OCR-derived text later, when examples and rights permit. Retain typographic evidence (italic, superscript, subscript and other relevant runs) whenever supplied. Flag its absence where it prevents confident interpretation.

Normalization should produce a separate comparison representation, not rewrite the source. Define normalization rules explicitly: Unicode forms, combining marks, dash variants, abbreviation punctuation and accent handling may be important to different stages. Store a mapping to the original character spans. The original text must remain reconstructable or directly retrievable, with known omissions only when explicitly recorded at ingestion.

### 6.2 Tokenization

Implement one primary, lossless lexical layer. Tokens carry raw text, normalized comparison value where needed, lexical kind or candidate kinds, and source spans. Include whitespace and punctuation or preserve them as explicit trivia. The tokenizer should support configurable separators and multi-character markers, Unicode scripts and meaningful formatting without deciding the final scholarly role of each token.

For example, in `ἐποίησεν] επλασεν 664; εκτισεν Ios I 27`, both `664` and `27` are initially numeric tokens. Distinguishing manuscript attestation from bibliographical pagination is a subsequent interpretation.

### 6.3 Grammar and parsing

A grammar defines permitted arrangements, nesting, delimiters, alternatives and optional or repeated constructs. The parser creates a structured representation of entries, including any ambiguities and unexpected input. The edition profile defines which structures apply; the parser engine provides reusable mechanisms for recognizing them.

The P01 grammar experiment (ADR-003) has been developed into the bounded declarative recursive syntax parser for the limited P03 slice (ADR-007); the long-term formalism remains open. Candidate approaches include recursive descent with explicit grammar rules, parser combinators, or a declarative parser supporting ambiguity and controlled backtracking. Evaluate them against real apparatus examples, including nested witness groups and implicit lemmas. Do not use a first-match regex classifier as the semantic engine. Make rule priority intentional, document ambiguity handling, and bound worst-case search to avoid nonterminating or unresponsive parsing.

A lossless concrete syntax representation (or equivalent source-linked structure) should preserve notation. A semantic representation should express the interpreted information independently of XML. A parser may return multiple candidate structures, not just a single guessed tree.

### 6.4 Semantic resolution

Resolution connects recognized notation to main-text tokens, witness registries, reference works and edition conventions. Lemma alignment should combine explicit anchors, ordinal checks, contextual constraints, candidate word sequences and operation-specific matching. Exact and normalized matches can be distinguished from fuzzy or inferred ones. Keep competing candidates and explanations where appropriate.

Attestation resolution should preserve the original expression as well as expanded witness sets, with qualifications and passage availability. Treat group exclusion as a scoped semantic operation rather than a global text replacement. Bibliographical resolution should use context and source registries, distinguishing an author, cited work, volume and page from manuscript numbers.

The parser must make unsupported evidence visible. An unresolved target is not a sentinel word number; an unknown siglum is not a confirmed witness; an unbalanced expression is not permission to drop its content.

### 6.5 Canonical semantic model

The model should be designed around scholarly concepts, not the UI or a particular XML tree. Its precise types will be specified during the foundation phase. At minimum, investigate these entities and relationships:

| Concept | Required information |
| --- | --- |
| Source document | Stable identifier, edition, text, formatting when available, provenance and rights metadata. |
| Passage and base-text token | Edition-qualified location and stable identifier, source span, raw and comparison forms. |
| Variation unit | Source span, passage association, one or more readings, target relationships and diagnostics. |
| Lemma / target | Explicit or implicit notation, resolved span or anchor, possible alternatives and resolution evidence. |
| Reading | Text or operation, relevant target, attestation expression, notes and nested readings. |
| Witness and group | Registry identifiers, aliases, types, membership rules, hands or other qualifications. |
| Attestation | Explicit or inferred claim, scoped witness expression, expansion, availability and uncertainty. |
| Citation and note | Source reference, content and context; resolved entity when identifiable. |
| Diagnostic / decision | Source span, code, severity, candidates, rule/evidence, review status and relevant versions. |

Maintain an explicit distinction between source facts, parser interpretation, derived conclusions and scholar-approved corrections. A correction should not mutate the immutable input; store it as a reviewable decision that can be applied again when reparsing, or flagged for reassessment when input or profile versions change.

### 6.6 Validation and export

Perform validation at multiple levels: source coverage, grammar/structure, referential integrity, scholarly constraints and export schema validity. For example, verify that an ordinal occurrence exists, a resolved range has sensible endpoints, its pointers refer to the correct edition, and a resolved witness is supported by the applicable reference data. Distinguish errors from incomplete coverage and ambiguous interpretation.

Use proper XML serialization and namespace-aware validation. The existing XS:SVTG vocabulary should inform the export mapping, but a TEI-derived custom schema is not automatically equivalent to standard TEI. Decide and document conformance targets. Other representations should use the same semantic data rather than parse generated XML back into a database.

## 7. Edition profiles and generalization

An edition profile is a versioned bundle of scholarly conventions and parsing rules. The engine is deliberately bounded to critical-apparatus domain concepts and general mechanisms. Edition facts and notation belong in versioned profiles or reference data; isolate justified specialized extension code behind documented interfaces. Do not hardcode a siglum’s meaning (e.g. `A`) in the generic engine. See [ADR-002](architecture/DECISIONS.md#adr-002--domain-bounded-configurability-accepted) for case-by-case criteria. Profiles should be inspectable and editable by appropriately trained users, with validation and test examples. They may inherit common conventions where this does not obscure differences between editions.

A profile should specify input organization, reference syntax, token classes and separators, typography conventions, grammar, operator and abbreviation definitions, witness/source registries, group membership and exclusions, availability rules, normalization, ambiguity constraints, export mapping and applicable validation rules. Not every profile needs all features; the engine must distinguish unsupported features from omitted configuration.

Start with Göttingen Genesis and Isaiah as available sample materials, subject to rights and expert verification. Test a second volume or substantially different convention early enough to expose assumptions in the engine. Generalization beyond Göttingen requires its own profiles and test material. Avoid both hardcoding the first edition and designing an excessively abstract framework without concrete examples.

## 8. Researcher application

The intended web application should combine a parser development workspace with a research-oriented interface. The first useful interface need not be elaborate: selection of source and profile, parsing a passage or document, viewing tokens and interpretation side by side, and navigating diagnostics would already support parser development and scholarly review.

Later workflows should include project management, editable profile definitions, batch parsing, side-by-side apparatus and main-text alignment, correction history, search and filters, witness comparisons, data visualization and exports. A researcher should be able to navigate from a search result to the interpreted reading, its original notation and the evidence behind its witness and lemma resolution. An editor should be able to correct a result without editing XML manually.

Design for scholarly work: support polytonic Greek, Hebrew and other relevant scripts; keyboard navigation; clear differentiation between source text and inferred information; accessible colors and readable layouts. Distinguish manual correction of a particular entry from modification of a general profile rule, which may affect many entries. Preview and test the consequences of rule changes.

Deployment, authentication, collaboration and storage are open decisions. Begin with a minimal workflow that does not require publishing or uploading protected research material to third parties. Plan for local or controlled processing, data portability and retention policies. More complex multi-user features should follow demonstrated needs.

## 9. Technology direction

M01-P01 selects TypeScript 5.8.3 and Node.js 22.16.0 for the initial domain contracts and tooling. M01-P02 implements strict ingestion and configurable lossless lexical recognition; see [P02](milestones/M01-P02.md). M01-P03 adds a bounded syntax parser and framework-free local browser workbench; see [P03](milestones/M01-P03.md) and ADR-007/008. P03b adds a private corpus workflow, contextual excerpt framing and explicit source-document indexing/selection (ADR-009/010; see [P03b](milestones/M01-P03b.md)). P03 browser use was confirmed by the user. P03c simplifies the workbench with separate input modes and automatic profile framing, and prepares isolated HeXML source datasets (ADR-011/012; see [P03c](milestones/M01-P03c.md)). The user subsequently confirmed P03c local document loading and selection. P04 adds profile-mapped semantic projection, bounded hierarchical recovery and diagnostic JSON export, with separate input and result workspaces and focused result tabs (ADR-013/014; see [P04](milestones/M01-P04.md)). Offline browser behavior and HTTP delivery were tested separately; the user subsequently supplied a successful local Genesis 1:1 diagnostic export. Scholarly review remains open. P05 adds a CLI-only comparison against Purhonen’s frozen XML with pinned source and cohort hashes; see [P05](milestones/M01-P05.md) and ADR-015. M01 now prioritizes legacy-level structural coverage through benchmark-guided grammar development, while retaining the clean workbench. P06 expands registry-derived terminal sets, linked attestation expressions and mixed citation syntax; see [P06](milestones/M01-P06.md) and ADR-016. P06b extends contextual lemma forms, ordinal and range alignment, standalone omissions and implicit readings; see [P06b](milestones/M01-P06b.md) and ADR-017. P06c adds contextual omissions, boundary/abbreviation syntax, prepend and agreement, selected citation forms and bounded memoization; see [P06c](milestones/M01-P06c.md) and ADR-018. P06d adds exact composite registry sigla, compound correction notation, contextual citation sequences and explicit named works; see [P06d](milestones/M01-P06d.md) and ADR-019. P06e adds scoped counter-attestations and lemma-side evidence, citation extent, exact Latin codex aliases, unexpanded variant notation and explicit transposition operands; see [P06e](milestones/M01-P06e.md) and ADR-020. P06f adds scoped nested suffix alternatives, repeated work notation, cross-reference/comment notes, elision, exact version-local exclusion and generic FIRST lookahead; see [P06f](milestones/M01-P06f.md) and ADR-021/022. The frozen Genesis numerical coverage target is reached (5354/6317 vs legacy 5273/6317), not scholarly accuracy or full-corpus parity. P07a adds the CLI source-linked draft review queue, exact papyrus 912 aliases and targeted reference/span validation fixes; see [P07a](milestones/M01-P07a.md) and ADR-023. Draft review is not independent scholarly validation. P07b adds runtime-independent semantic validation and versioned interchange JSON (ADR-024). P07c-UI adds an app-owned paired corpus chooser and a constrained read-only loopback library adapter outside the core (ADR-025); the private input paths and benchmark remain fixed. The user confirmed P07c-UI paired loading and successful interchange CLI validation on Windows; P07d establishes a reproducible local engineering release candidate with `npm run check:m01` (ADR-026; see [P07d](milestones/M01-P07d.md)). Independent scholarly review, clean dependency installation and rights/license clearance remain open. M02-P01 extracts explicit lemma alignment into an independent stage with a draft configurable comparison policy and adds a separately versioned semantic evaluation (ADR-027; see [M02-P01](milestones/M02-P01.md)). Contextual implicit lemma inference, witness expansion and independent scholarly validation are still deferred. Full-word reconstruction and morphological enrichment are separate future tasks. A common language across core and web layers reduces integration complexity. The core uses ES modules and no runtime-specific APIs. See [architecture decisions](architecture/DECISIONS.md).

This does not mean a Node.js backend is mandatory, or that the browser must perform all parsing. Keep the core independent of deployment choices, with serializable results and explicit interfaces. Evaluate whether browser-side execution, workers, a server-side Node.js process or a separate service is appropriate for realistic document sizes, validation needs and privacy constraints.

Python or another language can be adopted for specialized tasks or the core if there is a demonstrated advantage, for example in morphological analysis, existing scholarly tooling, or XML validation. Avoid premature polyglot complexity; introduce language boundaries only with a clear reason. No framework, database or production parser library has been selected; evaluate them against concrete requirements.

AI is a potential adjunct, not a substitute for the core. It may help suggest interpretations of unresolved notes, draft profile rules or translate research questions into structured queries. AI-generated suggestions must be traceable, reviewable and distinguishable from deterministic or scholar-approved results. No core function should rely on an external LLM, and protected data must not be transmitted without authorization.

## 10. Development roadmap and acceptance criteria

**Current priority: [M03 — Researcher Beta & Web Readiness](milestones/M03.md).** Pause core expansion at the Build 70 engine checkpoint and prepare researcher evaluation. [M03-P01](milestones/M03-P01.md) establishes the presentation foundation and [M03-P02](milestones/M03-P02.md) adds identity, welcome and citation guidance; [M03-P03](milestones/M03-P03.md) establishes the fixed corpus catalogue and isolates local file discovery. [M03-P04](milestones/M03-P04.md) improves the reading UI, annotation interaction and inspector. [M03-P05](milestones/M03-P05.md) organizes scholarly and technical views with exact source navigation. [M03-P06](milestones/M03-P06.md) adds source-anchored anonymous scholarly reviews, server-validated catalogue revisions, private append-only persistence and maintainer export. The [P06 UI refinement](milestones/M03-P06-ui-refinement.md) stabilizes workspace geometry, standardizes modal dismissal and projects out main-text pilcrows only in the reading display. [M03-P07](milestones/M03-P07.md) adds a separate hosted application mode, approved release-content hashing, review rate/storage limits, maintainer backup and opt-in benchmark cleanup. [M03-P07b](milestones/M03-P07b.md) integrates RBM atomic local releases, single-process PM2 activation, pinned release identity, production source selection and pre-activation checks. [M03-P08](milestones/M03-P08.md) completes local beta implementation and adds the [researcher guide](RESEARCHER_GUIDE.md), final hardening and live deployment acceptance procedure. Next: operator RBM/HTTPS deployment and release gates; resume core development after acceptance. The engine checkpoint, user snapshot sequence and milestone overlay naming are independent. Previous numbered-build delivery instructions below describe historical practice.

The phases are proposed increments, not scheduled commitments. The development corpus and tests grow throughout; early validation and UI inspection should accompany the core rather than being deferred until the end.

| Phase | Deliverables and exit criteria |
| --- | --- |
| 0. Foundation | Agree on a minimal domain model, profile contract and technology direction. Audit the schema, data rights and available scholarly references. Establish a small set of manually verified fixtures and a reproducible test setup. |
| 1. Lossless lexical layer | Import representative plain-text entries and emit source-linked tokens. Exact source reconstruction (or equivalent verified coverage) for every fixture; Unicode, separator and malformed-input tests pass. No character silently disappears. |
| 2. Vertical parsing slice | Parse a small documented set of variation units with explicit lemmas, readings and simple attestations. Return structured results, unknown fragments and diagnostics. Demonstrate multiple entries and nested notation, with deterministic regression tests. Provide an inspection tool, initially CLI or minimal web view. |
| 3. Semantic resolution | Link explicit and selected implicit lemmas to base-text anchors; resolve known witnesses, groups, exclusions and citations against reference data. Test repeated words, ambiguous candidates, availability and invalid references. Establish separate measures for each task. |
| 4. Review and interchange | Provide a researcher workflow for inspection, correction, validation and export. Verify the applicable XSD, semantic invariants and mappings. Persist source provenance and correction history. |
| 5. Research functionality | Add structured queries, witness comparison and evidence-limited text reconstruction. Add lexical/morphological enrichment where supported. Validate query results against expert-reviewed examples. |
| 6. Broader coverage | Extend Göttingen profiles and validate on held-out material from other volumes and traditions. Document supported constructs, unresolved cases and profile portability. |

The first implementation should focus on phases 0–2, including a small end-to-end demonstration rather than attempting every construct at once. The existing XSD and research goals should inform the design from the outset, but should not dictate how the parser internally represents syntax or meaning.

## 11. Quality and scientific evaluation

A successful run is not equivalent to a correct interpretation. A schema-valid document can still contain incorrectly tagged witnesses, false lemma references and invented attestations. A correctness benchmark must use independently reviewed expected results rather than historical XML as ground truth. A separate legacy coverage comparison is useful for engineering progress, provided source alignment, exclusions, uncertainty and role disagreements are explicit.

Track at least:

- Source coverage and preservation: whether all input information is represented or traceably retained.
- Syntactic recognition: correct boundaries, nesting and roles for reviewed examples.
- Lemma alignment: correctness of resolved spans and anchors, separated by explicit and implicit cases.
- Witness resolution: precision and recall of identified witnesses, qualifications and group expansions, with availability considered.
- Uncertainty and diagnostics: unresolved/ambiguous rates, false confident interpretations and usefulness of error messages.
- Research utility: correctness of query results, fidelity of witness reconstructions within reported evidence and the effort required for manual correction.
- Operational quality: deterministic processing, runtime and memory behavior on realistic inputs, and recovery from malformed entries.

Report denominators, coverage and limitations alongside accuracy measurements. Keep an independent evaluation set to distinguish real improvement from tuning rules to known examples. A small number of explicitly unresolved cases may be preferable to a larger number of plausible but incorrect interpretations. No numerical quality threshold is set before a representative baseline and scholarly acceptance criteria exist.

## 12. Open decisions and risks

The following questions require investigation or team decisions before the related functionality is committed:

| Decision or risk | Proposed approach |
| --- | --- |
| Runtime and language | Prototype a small representative slice in JS/TS; evaluate specialized alternatives only against concrete requirements. |
| Grammar formalism | Test ambiguity, nesting, recovery, extensibility and maintainability on reviewed apparatus examples. |
| Semantic model and IDs | Agree on stable edition-qualified identifiers, source span units, target types and uncertainty/provenance contracts. |
| Reference data | Obtain and verify edition-specific witness lists, group membership, abbreviations and availability rules. Establish ownership and versioning. |
| XML schema | Audit the supplied XSD and distinguish historical custom vocabulary, supported export contracts and standard TEI conformance. |
| Data rights and license | Clarify permissions for historical code, schema, examples and commercially distributed apparatus texts before redistribution. Select the successor's license separately. |
| Lost typography and editorial ambiguity | Preserve formatting when present; expose missing evidence and permit explicit scholarly review. |
| Scope and cost | Validate a limited vertical slice first, then expand supported notation and research features incrementally. |
| Storage and deployment | Defer database/framework choices; assess local processing, security, project sizes and collaboration requirements. |

## 13. Guiding principle

Automate interpretations justified by the available evidence, expose those that cannot be justified, and never silently lose scholarly information. The success of ASTAGS should ultimately be measured not by the amount of XML it generates, but by the reliability, accessibility and usefulness of the textual-critical evidence it makes available to researchers.

## Source basis

1. Tuukka Kauhanen and Hannu Kalavainen. “Automated Semantic Tagging of the Göttingen Septuagint Apparatus.” SBL Annual Meeting, San Diego, 2019. Presentation manuscript, version 20 November 2019. Supplied as `Kauhanen_and_Kalavainen_SBL_San_Diego_20.11.2019.docx`. Particularly the sections on SVTG electronic text, the XML schema, use cases and automated tagging.
2. `Schema.zip`: supplied XS:SVTG schema files. Their elements and namespaces inform the proposed semantic requirements; schema validity and reuse rights remain to be confirmed for the new application.
3. Josi Purhonen. ASTAGS Python prototype, archive `astags-master.zip`, snapshot 30 May 2020, commit `8199637c1f55789e230de4eb3cc71acb97ba477d`. See `docs/vaatimusmaarittely.md`, `docs/ongelmat.md`, `docs/todo.md`, and the `astags/domain/` modules.

The architectural decomposition, web application workflows, preferred language direction, roadmap and quality strategy are proposals for the successor, not claims that the historical project already implements them.


**M02-P04 update:** P02 contextual inference and P03 advanced operation targets have been implemented (ADR-028/029). P04 adds a scoped reference resolver and author-qualified bibliographic data with review status (ADR-030; [milestone report](milestones/M02-P04.md)). The reference suite now evaluates identity and locator interpretations independently of lemma coverage. All real Genesis witness, author and work assertions remain draft; group membership, Kopfleiste, availability and complement semantics are P05 work. The P03 lemma and operation target snapshots remain unchanged.

**M02-P05 update:** Scoped recursive witness-set and linked-expression candidates, draft Genesis group definitions, qualified alias handling and explicitly associated Kopfleiste availability are implemented. The engine is data-driven; all Genesis assertions remain draft. Complement calculation is available as a guarded primitive, but automatic `rel`/`rell` interpretation and aggregate header definitions remain deferred. The new synthetic witness-set benchmark and private observation snapshot preserve the previous structural, lemma, operation and reference gates. See [M02-P05](milestones/M02-P05.md) and ADR-031.

**M02-P05b update:** The reading workspace makes the existing semantic interpretation visible via source-linked, lossless inline annotations and a contextual inspector. Passage navigation automatically invokes the same record-scoped workbench. The UI distinguishes apparatus sections, continuation candidates and unsupported ranges without extending semantics or changing export contracts. Technical views and manual input remain available. See [M02-P05b](milestones/M02-P05b.md).

### M02-P06 — grammar and recovery

The first conservative increment is implemented; see [M02-P06](milestones/M02-P06.md). P06b implements opt-in reviewed exclusive-unit complements with synthetic fixtures and source-linked proof; real Genesis rules remain draft and unactivated. A prior explicit-record anchor improves continuation provenance without stitching. See [M02-P06b](milestones/M02-P06b.md). Remainder notation has a distinct semantic evidence type and remains unresolved until complement scope and availability can be established. Apparatus II is deferred to a separate future milestone, not part of this grammar pass.

**M02-P06g.1 update:** Load edition-specific draft source evidence from the existing JSON collection, validate it atomically, retain it in the active browser session, and restrict file delivery to the explicitly configured local collection. Keep the existing operational reference resolver and grammar unchanged. Next steps: stable in-memory record lookup, explicit profile bindings, parser consumption and traceable scholarly tooltips. No RTF importer or broad knowledge framework. See [M02-P06g.1](milestones/M02-P06g.1.md) and ADR-039.

**M02-P06g.2 update:** The validated source collection now has an edition-scoped, immutable in-memory registry with exact record and paragraph lookup and non-selecting written-label candidates. Source document filenames, pages and formatting are accessible through the same records. The browser builds the registry once per activation. Next: explicit operational bindings and consumption, then provenance and tooltips. See [M02-P06g.2](milestones/M02-P06g.2.md) and ADR-040.

**M02-P06g.3 update:** Explicit draft profile bindings connect 44 selected operational qualification, operation, note, remainder, reference and work targets to exact source records. The generic binder validates the links atomically and retains source locations in memory; the parser does not yet consume the bound source fields. Next: operational consumption, actual-use provenance and the tooltip/inspector. See [M02-P06g.3](milestones/M02-P06g.3.md) and ADR-041.

**M02-P06g.4 update:** The semantic resolver consumes eleven explicitly bound Genesis qualification definitions (`meaning` and `appliesTo`) from the loaded JSON. Draft meanings remain candidates; incompatible witness kinds withhold the candidate rather than force a fit. The browser passes the same in-memory index to semantic processing and interchange replay. Profile-only fallback is visible. All prior syntax and resolved corpus observations are retained. Next: structured actual-use provenance and hover tooltips. See [M02-P06g.4](milestones/M02-P06g.4.md) and ADR-042.


**M02-P06g.5 update:** Structured actual-use provenance is attached to consumed witness qualifications, including negative applicability evidence, and exported in interchange 0.5 and diagnostic 0.1. The source-record/paragraph fingerprint distinguishes changed evidence from unchanged meanings; exact invocation replay checks it against the active bindings. The existing inspector displays the structured payload. Support-only bindings are not represented as consumed. Next: speech-bubble hover tooltips. See [M02-P06g.5](milestones/M02-P06g.5.md) and ADR-043.

**M02-P06g.6 update:** The tagged workspace displays a scholarly hover/focus bubble with structured actual-use provenance where present. Other tags show an interpretation preview and explicit absence of consumed-reference provenance. Click inspection and existing semantics/exports remain unchanged. No reference lookup or requests on hover. See [M02-P06g.6](milestones/M02-P06g.6.md) and ADR-044. Next: detailed inspector integration.

**M02-P06g.7 update:** The clicked inspector can now expand the exact source paragraphs attached to consumed evidence, preserving extracted typography and page/paragraph identity. It checks the active registry location and the already computed binding provenance before presenting the excerpt, and reports missing/mismatched evidence instead of guessing. Hover remains compact; core interpretation and exports are unchanged. See [M02-P06g.7](milestones/M02-P06g.7.md) and ADR-045. Next: combined P06g.8 acceptance and regression verification.

**M02-P06g.8 update:** The engineering reference integration slice is closed with a combined acceptance command (`npm run check:p06g`). The real local evidence endpoint is exercised through binding, semantics, source projection and exports; browser tests demonstrate JSON-only changes and restoration through tooltip and inspector, and the 37 selectable App I records must reproduce their bound interchange exports across independent runs. No change to grammar, semantics or scholarly review status. Next: P06h should incrementally consume explicit witness, citation and operation bindings, extending actual-use provenance and the existing UI without introducing a reference-file importer or broad knowledge framework. Compound attestations and specification composition remain part of that subsequent work; multi-span provenance and App II remain deferred. See [M02-P06g.8](milestones/M02-P06g.8.md) and ADR-046.

**M02-P06h first-pass update:** Activate six explicitly bound manuscript catalogue records only for a uniquely matched existing identity candidate. The source record's exact notation and uncial/minuscule classification enrich the attestation as an unresolved draft candidate, independently of identity selection or availability. Actual-use provenance, source excerpts and interchange 0.6 follow that attestation. No change to grammar or operational reference assertions. Citation/operation consumption and compound notation composition are later increments. See [M02-P06h](milestones/M02-P06h.md) and ADR-047.

**M02-P06h second-pass update:** Activate five explicitly bound author and two default-work catalogue descriptions in grammar-scoped citations, without selecting identities or inferring locator units from bibliographic prose. Preserve separate actual-use evidence for the author and default-work targets (even when both refer to the same catalogue record); require a unique existing identity candidate and a unique non-excluded assertion for each. Interchange 0.7, tooltips and source inspector expose the consumed fields; all existing interpretations remain intact. Operation definitions, compound attestation/specification composition and combined P06h closure are next. See [M02-P06h.2](milestones/M02-P06h.2.md) and ADR-048.

**M02-P06h third-pass update:** Activate the nine explicitly bound textual-operation definitions as draft actual-use evidence on uniquely established written operator markers. The exact structured sign/abbreviation description is retained without changing operation meaning, placement, cause, operand, target or reconstructed text. Inferred operations receive no definition. Interchange 0.8 and the workbench preserve the marker-specific evidence; older versions remain readable. Compound attestations and specification composition remain open. See [M02-P06h.3](milestones/M02-P06h.3.md) and ADR-049.

**M02-P06h fourth-pass update:** Three explicit compound sign definitions are consumed after existing linked or version-local relationship interpretation. Only bare, distinct manuscript links with a complete unique set candidate, the exact group exclusion example and the exact version-local example are supported; no newly inferred members, qualifications, group identities, availability or App II semantics. The expression's contiguous span owns the draft source snapshot, separate from the individual sigla. Interchange 0.9 and the workbench retain the provenance. Specification composition and combined P06h closure remain next. See [M02-P06h.4](milestones/M02-P06h.4.md) and ADR-050.

**Build 53 update:** Sequential development build numbers identify the delivered patch and internal checkpoint (Build 55 clarifies that full snapshot filenames are arbitrary); older milestone identifiers remain historical planning references. The explicit contextual reading-uncertainty and hand-state-uncertainty source bindings and the separately enabled qualified manuscript-link binding preserve all previous semantic interpretations. Interchange 0.10 and the inspector retain their distinct provenance. Next: combined reference-consumption acceptance and milestone closure. See [Build 53](builds/53.md).

**Build 54 update:** The engineering reference-consumption slice is closed within the explicitly opted-in scope. All six actual-use categories are exercised in one synthetic invocation, including exact source projection, draft boundaries, selective snapshot invalidation/restoration and both exports. The sequential release marker is checked automatically. No new interpretation or scholarly promotion. Broader contextual composition, support-only targets, continuation scopes and App II remain open; see [Build 54](builds/54.md).

**Build 55 update:** A narrow Philo-local alternative is recognized as a scoped unresolved note with a separately qualified citation, without projecting a global witness or reconstructed reading. See [Build 55](builds/55.md). User archive filenames are independent snapshot labels; only the internal development checkpoint and delivered overlay determine the development build number.

### Build 69 — consolidated coverage and review planning

The comprehensive diagnostic audit closes the Builds 56–69 review roadmap. Report v9 consolidates remaining strict gaps, conditional reconstruction and continuation leads, ordinal alignment decisions, availability evidence and out-of-cohort content without promoting any candidate. The next phase should turn verified decisions into operational profiles and regression fixtures, then establish a separate Apparatus II vertical slice. Keep source integrity and independent measurement of structural recognition, semantic resolution and review status. See ADR-064 and [Build 69](builds/69.md).

**Build 70:** Bound terminal role projections make previously unlabelled matched notation inspectable without adding grammar exceptions or promoting semantic claims. They are separate from interpretation, apply only to uniquely matched whole fragments, retain token and scope spans, and measure provisional and reconstructed syntax separately. See ADR-065 and [Build 70](builds/70.md).
