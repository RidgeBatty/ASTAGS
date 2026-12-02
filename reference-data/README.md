# ASTAGS reference data

This directory separates **private source material** from versioned, operational ASTAGS datasets. The initial focus is regular Göttingen Septuagint apparatuses, not Hexaplaric readings.

- `sources/hexml/`: renamed, byte-identical witness and operator exports from the related HeXML project. See the [source manifest](sources/hexml/README.md). Original project-specific IDs and flags are retained for audit, not interpreted automatically.
- `datasets/`: reserved for edition-independent, normalized datasets when warranted; P04 uses the small edition-specific draft dataset instead of duplicating facts. See [dataset policy](datasets/README.md).
- `../profiles/drafts/`: edition-specific conventions and reference bindings. P06 uses `genesis-references.json` 0.3 (277 draft assertions) and Genesis 0.6. `node scripts/sync-genesis-lexicon.mjs` projects reference-backed exact whole-token terminals into the edition profile; `--check` verifies they are synchronized. No runtime registry substitution into grammar; profile and registry versions must be updated together. Operation/qualification/citation mappings remain edition-specific. HeXML records corroborate selected identities and concepts; the raw exports are never loaded by the parser or served.

Shared witness identities and textual-operation concepts may be reusable; sigla, availability, group membership, positional constraints and notation depend on edition and passage. Verify against the Genesis introduction or another relevant edition's scholarly sources. Do not infer the meaning of foreign keys or flag values from their names. Retain source record IDs, evidence, versions and review status when deriving records. Do not import Hexaplaric attributions as ordinary manuscript witnesses.

The source copies are authorized for this local development workflow; public redistribution rights remain unverified. Keep private source JSON excluded from Git and HTTP serving. Preserve the files in private development archives for reproducibility. No historical parser code is copied.
