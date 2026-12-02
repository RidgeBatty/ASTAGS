import type { Candidate, Interpretation, SourceDocument } from '../src/core/index.js';
const candidate: Candidate<string> = { value: 'A', evidence: [{ kind: 'source', description: 'synthetic' }] };
const resolved: Interpretation<string> = { state: 'resolved', selected: candidate };
const unresolved: Interpretation<string> = { state: 'unresolved', candidates: [candidate], reason: 'not enough evidence' };
// @ts-expect-error unresolved interpretations may not select a result
const bad: Interpretation<string> = { state: 'unresolved', candidates: [candidate], reason: '?', selected: candidate };
// @ts-expect-error ambiguity requires at least two candidates
const ambiguous: Interpretation<string> = { state: 'ambiguous', candidates: [candidate], reason: '?' };
// @ts-expect-error evidence is required for a candidate
const unsupported: Candidate<string> = { value: 'A', evidence: [] };
declare const document: SourceDocument;
// @ts-expect-error source text is readonly
document.text = 'changed';
void [resolved, unresolved, bad, ambiguous, unsupported];
