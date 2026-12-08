# 2 Samuel witness specification export (private reference source)

User-supplied 2 Samuel project table; not an operational ASTAGS dataset or a Genesis authority. No source revision number or review status was supplied. Preserve the CSV outside public Git; do not serve the source or import it at runtime.

| Source | Records | SHA-256 |
| --- | ---: | --- |
| `S2S Exported Table specification.csv` | 38 | `404ef73469e7142d6a92682d1af0d751e4a625fc8d6b6756d71400c16667c238` |
| `specifications.json` (converted) | 38 | `688f492c35d9daa4f8db0eb84d2de6a21b2bb6bed72c0468bab254eea552395d` |

## Conversion

The CSV is UTF-8 with BOM, CRLF and semicolon separators. Quoted specification fields contain HTML entities with semicolons; the last column contains literal, sometimes unescaped quotation marks. The offline source-specific converter preserves the final quoted explanation as one field. All 12 column names, row order, IDs, numeric/flag strings, notation (including `&nbsp;` and exact Unicode), short forms and explanations are preserved. The 68 literal `null` placeholders in non-explanation columns become JSON null, matching the existing HeXML source JSON representation; `"0"` remains a distinct string. No flags are interpreted as booleans. The 42 nonzero/non-null exclusion and complement references point to existing unique IDs. An independent reconstruction with the original field quoting, BOM and CRLF reproduced the original CSV bytes exactly. This establishes conversion fidelity, not the truth of each rule.

To regenerate to a new file (the importer refuses to overwrite an existing destination):

```sh
node scripts/import-s2s-specifications.mjs "S2S Exported Table specification.csv" reference-data/sources/s2s/specifications.json
```

This is not a general CSV importer. It expects this exporter layout and rejects unknown headers, malformed fields, duplicate IDs and dangling references. Future export variants require inspection; preserve the original bytes separately. Tests: `node --test tests/s2s-import.test.mjs`.

## Scholarly and architectural findings

- IDs 1–4 describe original hand and correction states. `c1` and `c2` each have two complement references; their explanations give implications and distinguish them from generic `c`. A complement relationship alone is not evidence that a specific manuscript has that state available at a particular locus.
- IDs 5, 6, 15–17, 25, 27, 29–30 and 34 distinguish text, margin, absent counterparts, numbered marginal states, and hand/location combinations. ID 34's prose mentions a complement to `txt et mg` while its complement columns are zero. Do not silently add an edge or assume the columns exhaust the meaning.
- IDs 18–20 explicitly condition the complement of `cat` on apparatus section: `lem` in I, `comm` in II. ID 20 is App II only. Preserve conditional scope rather than generating two unconditional complements.
- IDs 7–10 distinguish standalone versus combined uncertainty and first-hand correction forms. Preserve exact notation and attachment, including parentheses and typography when present.
- IDs 11 and 26 distinguish `S` and `II`; ID 26 is explicitly uncertain (30.11.15). IDs 23–24 distinguish narrow line and double-line signs. Do not equate their codepoints or meanings with the Genesis plain-text `(|)`/`(||)` forms without verification.
- IDs 12–13 distinguish printed-edition text/apparatus from manuscript `txt`; ID 14 is a group-exclusion operator, not a manuscript qualification in isolation. IDs 33 and 38 describe reading-level signs; their operator references are external to this table. Do not treat all 38 records as interchangeable suffixes or assume external operator IDs equal HeXML IDs.
- `Parenthesis` has values 0, 1, 2 and 3. Exact database flag semantics, the use of `SpecShort` and `SpecOrder`, the meaning of zero versus null and the direction/scope of exclusions should be confirmed with the source project's consumers or schema. Do not automatically symmetrize or take the transitive closure of either relation.

## Proposed development use (not implemented)

ASTAGS-37's Genesis profile 0.21 has 29 `qualificationMeanings` records; 16 S2S notations overlap after decoding HTML nonbreaking-space entities to ordinary spaces for comparison only. Its `witnessSets.complements` policy has one draft case scoped to z/120. `resolveQualificationMeaning` maps exact notation through the profile; `partSet` accepts a single qualification for a single witness. These are appropriate conservative boundaries, not a general model of witness states.

Use a separate, versioned qualification concept catalog and edition-specific notation bindings as the future operational layer. Keep stable concept identifiers separate from local numeric source IDs. Model typed aspects (hand/correction, location, certainty, witness kind and reading/sign scope) and conditional relationships, including missing counterparts and multi-state complements. Require applicable edition, apparatus section, witness and passage evidence plus review status before deriving a state set. Keep actual attestation and inferred availability separate. Generate finite profile terminals from reviewed edition bindings at build/maintenance time, analogous to `scripts/sync-genesis-lexicon.mjs`, rather than treating raw source tables as runtime grammar. Validate deterministic generation, conflicting IDs, relationship targets, allowed context and negative examples with synthetic contrasting profiles. Preserve source IDs, dataset fingerprints and provenance. Do not activate any S2S convention in Genesis without separate evidence and review.

Before expanding P06g witness-local alternatives, agree the qualification model and the distinction between explicit witness identity, locally inherited identity, and qualifying state. Inherited identity and multi-state inference must remain unresolved until their attachment and scope are established. Apparatus II remains deferred. No parser, profile, reference assertion, schema, version or benchmark change accompanies this import.
