# Genesis introduction: private evidence collection

One-time extraction for ASTAGS development from J. W. Wevers, *Septuaginta: Vetus Testamentum Graecum*, I: *Genesis* (Göttingen, 1974), as electronically transcribed in the three `LXXG-PENT Gen-Einleitung*.rtf` files in `ASTAGS/Input/Data/Introduction/` of the supplied SharePoint ZIP. `manifest.json` identifies the edition, original files, SHA-256 checksums, and catalog counts. This is **draft source evidence**, not a reviewed specification, active runtime configuration, or new universal schema. Public redistribution rights are unverified. Keep these JSONs in private development archives, not public Git or public/static HTTP serving. P06g.1 permits the validated collection only through the restricted loopback edition-evidence API.

## Files

| File | Contents |
| --- | --- |
| `introduction-1.json` | Converted text paragraphs and observed formatting: Greek witnesses, manuscripts, papyri and Greek patristic sources. |
| `introduction-2.json` | Ancient translations, Latin witnesses and works, printed editions. |
| `introduction-3.json` | Text history, manuscript families, apparatus conventions, glossary, bibliography. |
| `specifications.json` | D's 18 definition paragraphs, English draft glosses, contextual distinctions, examples, observed notation forms and limited explicit relationships. |
| `signs-and-operators.json` | Remaining sign definitions in D, including distinct arrow meanings. |
| `abbreviations.json` | D's abbreviation table, original Latin/German expansion strings. |
| `sigla-and-works.json` | D's translations, later Greek translators, editions, works and collections; categories kept distinct. |
| `witness-groups.json` | B.I group formulas, written members, pair/prime formulas and contextual descriptions, plus the independent D summary formulas. |
| `witness-evidence.json` | Manuscript-description indexes, ancient-version sections and selected version-source records. Not a witness registry or passage-availability table. |
| `citation-evidence.json` | Greek and Latin citation-label tables; Latin italic titles have preceding-heading candidates, not confirmed work bindings. |
| `conventions.json` | Selected source-linked rules and methodological cautions (including Kopfleiste, evidence order, translation silence and App. II). |
| `review-notes.json` | Transcription problems, divergent formulas, homographs and open interpretation questions. |

## How to use

Start with the relevant catalog, then look up its `source.documentId` and `source.paragraphIds` in the matching introduction snapshot. `printedPages` is derived from the last explicit `[Vol. I, p. N]` marker in that converted document, with `null` before the first marker; it is not guessed or carried over from a different file. A paragraph ID is the original one-based ordinal in the one-time converted HTML (blank paragraphs included in numbering), not an RTF byte position. IDs are local to this frozen evidence snapshot. For the notation forms in `specifications.json`, `startCodePoint`/`endCodePointExclusive` refer to Unicode code points in the normalized paragraph, not JavaScript UTF-16 offsets. `observedTypography: []` means no selected formatting tag was observed; it is not proof of the required typography in every occurrence.

Text was converted once using LibreOffice 25.2.3.2 HTML (StarWriter), and copied into JSON with whitespace collapsed, blank paragraphs omitted, and observed superscript, subscript, italics, bold and underline runs. Body text was checked against the converted paragraphs. HTML comments (including source annotation comments), layout, fonts, color, original whitespace and non-body metadata are not represented. Spaces between styled words are represented without styling. Greek, Latin, German and unusual Unicode glyphs are otherwise preserved as converted; there is no transliteration, diacritic normalization or silent correction. **This is not a lossless RTF archive or verification against the printed edition.** The original RTF remains the authority for checking conversion and typography. No RTF importer or library is added to the application or repository.

English summaries, categories, extracted notation arrays and record IDs are editorial working data. A record is not a confirmed entity or executable inference. Group members retain written passage restrictions, not parsed verse intervals. Do not reconcile B.I and D group definitions silently. Citation candidates based on italic titles are not confirmed author–work relationships. Some witness-description ranges include footnotes or subordinate descriptions; selected version-source records need further identity and coverage extraction. Do not infer unattested witnesses, correction complements, exclusion sets, aliases or citation locator units merely from these catalogs.

## Development policy

Use these Genesis-specific definitions as the primary source for future changes to `profiles/drafts/genesis.json` and `genesis-references.json`, not the 2 Samuel convention table. S2S remains a useful comparative data-model reference; HeXML is corroborating evidence. For an active rule, select the supporting records and explicit edition context, resolve inconsistencies, update the existing profile/data and test the behavior. No generic catalog compiler, semantic schema, inference framework, profile changes or Apparatus II activation is part of this collection. P06g.1 now loads and validates the collection in the built-in local workbench; `runtimeEnabled: false` still means the records are not operational parsing rules. See [P06g.1](../../../docs/milestones/M02-P06g.1.md).

Validation performed during preparation: source file hashes checked against the supplied archive, JSON parsed, every record ID and paragraph reference checked, formatting runs rejoined to the normalized paragraph text, catalog counts checked, and specification notation spans checked against their definitions. The full M02 baseline passed on ASTAGS-37 with the previous S2S overlay restored. Scholarly review against the printed edition remains outstanding.
