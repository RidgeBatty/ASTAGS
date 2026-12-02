# ASTAGS reference data

This directory separates **private source material** from future versioned, operational ASTAGS datasets. The initial focus is regular Göttingen Septuagint apparatuses, not Hexaplaric readings.

- `sources/hexml/`: renamed, byte-identical witness and operator exports from the related HeXML project. See the [source manifest](sources/hexml/README.md). Original project-specific IDs and flags are retained for audit, not interpreted automatically.
- `datasets/`: reserved for reviewed, normalized ASTAGS datasets. No operational datasets are created in P03c. See [dataset policy](datasets/README.md).
- `../profiles/drafts/`: edition-specific conventions and reference bindings. No HeXML source file is loaded by the current parser or profile.

Shared witness identities and textual-operation concepts may be reusable; sigla, availability, group membership, positional constraints and notation depend on edition and passage. Verify against the Genesis introduction or another relevant edition's scholarly sources. Do not infer the meaning of foreign keys or flag values from their names. Retain source record IDs, evidence, versions and review status when deriving records. Do not import Hexaplaric attributions as ordinary manuscript witnesses.

The source copies are authorized for this local development workflow; public redistribution rights remain unverified. Keep private source JSON excluded from Git and HTTP serving. Preserve the files in private development archives for reproducibility. No historical parser code is copied.
