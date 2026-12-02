# HeXML-31 source exports (private; unreviewed for ASTAGS)

HeXML deals with Hexaplaric readings, a related but distinct parsing domain. The user identified the witness and operator records as largely overlapping with regular Göttingen apparatuses. This is reference evidence only; it is not an authoritative Genesis registry or grammar.

| Local name | Original path in `HeXML-31.tar.gz` | Records | SHA-256 |
| --- | --- | ---: | --- |
| `witnesses.json` | `WebApp/data/hex_witness.json` | 93 | `2f5fbbc5773575984ceeb2cea6c6748888a46bbb99c0c71b7daa807e45d3ff48` |
| `operators.json` | `WebApp/data/hex_operator.json` | 38 | `550df45959b77df9a940d81aef5e8e32022d660aaa9fe0f06c8596e9d3b40004` |

Files are renamed only; byte content, line endings, IDs, strings, foreign keys, and all database-specific fields are unchanged. Witness rows contain sigla, codes, library, century, group/subgroup IDs and editorial notes. Operator rows include notation, explanations, shortcuts, order, variant/position/combination/omission flags. No interpretation of these flag values or groups is asserted. `WebApp/js/parser/reading-parser.js` consumes operator strings and contains Hexaplaric attribution boundary rules; `WebApp/js/parser/witness-parser.js` also contains project-specific handling of patristic sources. Review the consumers and source conventions before operationalizing any fields.

`hex_attribution.json` is Hexaplaric-specific and not imported; other source files (special characters, Greek numerals, special names, etc.) remain in the original archive for selective future consultation. No claim is made that the source exports cover all Genesis witnesses or operators.

Use these private files locally only; license/public redistribution permissions have not been established. The local server intentionally does not serve this directory.
