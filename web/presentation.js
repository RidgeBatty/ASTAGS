// Research-facing vocabulary and presentation states. Never used by the engine,
// source partitioning or interchange serialization.
export const copy = Object.freeze({
  edition: 'Göttingen Genesis',
  noCorpus: 'No corpus open',
  chooseCorpus: 'Select a corpus to begin.',
  selectAnnotation: 'Select an annotation or a linked word to view its interpretation and evidence.',
  reference: 'Reference evidence',
  noReference: 'No linked reference evidence was used for this element.',
  annotationNotice: 'Highlighting shows recognized roles and reported gaps. The original notation is preserved.',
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
