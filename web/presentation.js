// Research-facing vocabulary and presentation states. Never used by the engine,
// source partitioning or interchange serialization.
export const copy = Object.freeze({
  edition: 'Göttingen Genesis',
  noCorpus: 'No corpus open',
  chooseCorpus: 'Select a corpus to begin.',
  selectAnnotation: 'Select an annotation or a linked word to view its interpretation and evidence.',
  reference: 'Reference evidence',
  noReference: 'No linked reference evidence was used for this element.',
  annotationNotice: 'Highlighting shows recognized roles and reported gaps. The original apparatus notation is preserved.',
  lexicalNotice: 'Recognized signs have a known written form but no established interpretation here; they do not count as primary tagging.',
  provisionalNotice: 'Double underlining marks tentative syntax; boundaries are unconfirmed and no semantic links or witness calculations are inferred.',
});

// A complete analysis is not the same thing as scholarly verification. A section
// without configured semantics is source-only, not a failed/partial analysis.
export function analysisStatus(semanticStatus, syntaxStatus) {
  if (semanticStatus === 'failed' || syntaxStatus === 'failed') return {label:'Analysis failed', tone:'failed'};
  switch (semanticStatus) {
    case 'complete': return {label:'Interpretation complete', tone:'complete'};
    case 'not-configured': return {label:'Source only', tone:'neutral'};
    case 'partial': return {label:'Partially interpreted', tone:'partial'};
    default: return {label:'Analysis status unavailable', tone:'neutral'};
  }
}

export function interpretationLabel(state) {
  switch (state) {
    case 'resolved': return 'Resolved';
    case 'ambiguous': return 'Ambiguous';
    case 'unresolved': return 'Unresolved';
    case 'invalid': return 'Invalid';
    default: return String(state ?? 'Unknown');
  }
}

// Operational readiness is separate from semantic interpretation. Missing
// optional reference data must not be presented as complete evidence coverage.
export function editionStatus({phase, limited = false, draft = false} = {}) {
  switch (phase) {
    case 'loading': return {label:'Loading edition…', tone:'neutral'};
    case 'choose': return {label:'Choose an edition profile.', tone:'neutral'};
    case 'failed': return {label:'Edition profile could not be loaded. See advanced settings.', tone:'failed'};
    case 'ready': return limited
      ? {label:'Edition ready with limited reference or annotation support. See advanced settings.', tone:'partial'}
      : {label:draft ? 'Edition ready · provisional profile' : 'Edition ready', tone:'neutral'};
    default: return {label:'Edition not loaded', tone:'neutral'};
  }
}

export function displayStatus(node, status) {
  node.textContent = status.label;
  node.dataset.state = status.tone;
}

// Display categories only: code and message stay verbatim, and a category
// does not adjudicate a cause or change the engine's severity.
export const diagnosticGroups = Object.freeze([
  'Lemma and main-text alignment', 'Witnesses and attestation', 'Citations',
  'Readings and operations', 'Syntax and notation', 'Source and transcription',
  'Configuration and reference evidence', 'Export validation', 'Other findings'
]);
export function diagnosticGroup(code) {
  if (/^SEM_LEMMA/.test(code)) return diagnosticGroups[0];
  if (/^SEM_(WITNESS|REMAINDER|HEADER|VERSION_EXCLUSION|COUNTER|AGREEMENT)/.test(code)) return diagnosticGroups[1];
  if (/^SEM_CITATION/.test(code)) return diagnosticGroups[2];
  if (/^SEM_(OPERATION|LOCAL_OPERATION|NESTED_READING|VARIANT|NOTE)/.test(code)) return diagnosticGroups[3];
  if (/^(PARSE_(?!LIMIT_CONFIG)|LEX_UNKNOWN)/.test(code)) return diagnosticGroups[4];
  if (/^(INGEST_|DOCUMENT_)/.test(code)) return diagnosticGroups[5];
  if (/^(GRAMMAR_|LEX_PROFILE_|LEX_EDITION_|PARSE_LIMIT_CONFIG|SEM_(CONFIG|EVIDENCE|REFERENCE|SECTION))/.test(code)) return diagnosticGroups[6];
  if (code === 'INTERCHANGE') return diagnosticGroups[7];
  return diagnosticGroups[8];
}

// Display-only UTF-16 edits for the main-text reading surface. A line-leading
// pilcrow and its horizontal padding are omitted; an internal pilcrow is omitted
// without joining otherwise unseparated words. Other signs and line breaks stay.
export function mainTextDisplayEdits(source) {
  return [...source.matchAll(/^[ \t]*¶+[ \t]*|¶+/gm)].map(match=>{
    const start=match.index,end=start+match[0].length;
    const replacement=start>0&&end<source.length&&!/\s/.test(source[start-1])&&!/\s/.test(source[end])?' ':'';
    return {start,end,replacement};
  });
}

// Project a slice in ORIGINAL coordinates. If an edit crosses partition boundaries,
// emit its replacement exactly once (at the edit's start), never shift an anchor.
export function displaySourceSlice(source,start,end,edits=[]) {
  let cursor=start,result='';
  for(const edit of edits){
    if(edit.end<=start)continue;
    if(edit.start>=end)break;
    if(edit.start>cursor)result+=source.slice(cursor,edit.start);
    if(edit.start>=start)result+=edit.replacement;
    cursor=Math.max(cursor,Math.min(end,edit.end));
  }
  return result+source.slice(cursor,end);
}
