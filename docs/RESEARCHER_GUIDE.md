# ASTAGS — Research beta: researcher guide

Automated Semantic Tagging of the Göttingen Septuagint Apparatus

ASTAGS automatically identifies elements of critical apparatus notation and links them to the associated main text. The present beta uses the Göttingen Genesis edition (John William Wevers, 1974), with a sample of apparatus passages. Apparatus I is interpreted automatically; Apparatus II is available as source text. The available corpus is not the whole edition. Some range or non-uniquely aligned records may not be selectable in the passage navigator.

## Reading a passage

1. Choose **Open corpus**, select Genesis, and open it. Use the chapter/verse selectors, previous/next buttons and apparatus section selector. Source part distinguishes multiple records where applicable.
2. In **Annotated**, select a highlighted apparatus element or linked main-text word. The Interpretation panel shows the role, analysis and supporting reference evidence where available. Hover previews the interpretation; click or tap to retain it. Keyboard users can move between focused annotations with Left/Right and Home/End, and select with Enter/Space.
3. **Readings** groups variation units and their attestations. **Source text** preserves the original notation, including formatting markers in the input; the reading display suppresses main-text paragraph signs only. **Diagnostics** identifies findings to investigate, not proven edition errors. Follow a source link to see its exact location. **Syntax** and **Tokens** expose the technical analysis when needed.
4. **Sources** provides the edition configuration and manual excerpt workflow. Pasted excerpts are analyzed locally in the browser, and do not support persistent reviews. Switch back to Passage to inspect a completed analysis.

The original apparatus remains unchanged. A resolved interpretation is an engine-selected interpretation, not a scholarly verification. Ambiguous or unresolved interpretations may have candidates or evidence; a lack of a tag does not establish a lack of meaning. A provisional structural tag is not necessarily a semantic interpretation. **Recognized sign** (grey-blue, dotted underline) identifies a written sign known to the edition profile even if its grammar or meaning remains unknown. Select it to see its Unicode form, possible profile meanings when documented, and the original source location. This does not count as primary tagging, or establish that a sign is attached to a particular reading or witness. Use original notation and supporting evidence when evaluating results.

## Leaving a review

- For one element, select it in Annotated and choose **Add review note** in Interpretation. Select the corresponding role for overlapping annotations.
- To review a complete variation unit, use **Review variation unit** in Readings. Use **Review passage** for the whole apparatus record.
- For a missing annotation or unknown notation, select characters in Source text and choose **Review selected text**, or follow a diagnostic/syntax/token source link and choose **Review location**.
- Choose an assessment. Correct interpretations are useful too. For other assessments, enter an observation or proposed interpretation (or both). Initials and category are optional. If suggesting a correction, include the scholarly reason or edition reference if available; do not enter confidential information.
- Submit once and keep the returned reference number. If the submission fails, the draft remains open; retry the identical note. Closing the dialog discards the unsaved draft. Submitted reviews are stored privately for the project team and do not change the original source or automatic interpretation.

The review stores the selected source location, the corresponding passage, corpus revision and analysis snapshot together with the assessment, note and optional initials. No ASTAGS account is required. The host may process connection information for operation and security. The operator must supply the applicable privacy/contact/retention notice for the evaluation. Avoid including personal information in notes.

## Exporting and citing

**Export JSON → Structured data (JSON)** exports a valid structured interchange when available. **Analysis details (JSON)** preserves analysis and provenance, including incomplete results. Keep exports private if required by the source's distribution permissions. JSON is research data, not a final critical edition or a verified TEI edition.

Research foundation: Tuukka Kauhanen and Hannu Kalavainen, “Automated Semantic Tagging of the Göttingen Septuagint Apparatus,” paper presented at the SBL Annual Meeting, San Diego, 2019.

When citing the application, record ASTAGS (Research beta), the edition and passage, engine and edition-profile versions, URL and access date. Retain the analysis JSON when reproducibility matters. The current engine checkpoint is Build 76; the milestone is M04-P07. This is not a claim of independent semantic accuracy.

### Review main-text alignment

In the Annotated view, open **Main-text alignment review** when a passage has unresolved lemma targets. Select a variation unit to see written endpoints, occurrence counts, neighbouring lemma anchors, and other possible matches. Conditional ordinal targets are shown on an unchanged separate main-text preview; they are not established links. Use **Locate occurrence** or the corresponding source link for exact source navigation. Catalogue-backed users may submit an alignment review note with the original variation unit and candidate evidence. The note does not change ordinary tagging, the source, or the edition policy.

### Review witnesses and passage availability

In the Annotated view, open **Witness and passage availability review**, then **Review witness evidence**. Select a written header term or open **Reading and lemma witness notation** to inspect identities, qualifications, competing membership formulas and passage-scoped definitions. Where approved reference files and an established complete passage permit, select a header candidate and filter its members for possible exclusions, conflicting evidence, or header exclusions. Open the source evidence to compare the original edition paragraphs. Draft extent restrictions are not established exclusions; retained members are not established available. `rell` blockers explain why the remaining witnesses cannot be inferred. Add a witness review note to preserve the evidence for adjudication. This does not alter source text or ordinary exports.
