import type { QualificationReferenceUse, ManuscriptReferenceUse, VersionReferenceUse, CitationReferenceUse, OperationReferenceUse, EditorialReferenceUse } from './evidence-provenance.js';
import type { ManuscriptKind } from './evidence-bindings.js';
import type { PassageRef, QualifiedId, SourceSpan, VersionRef } from './source.js';
export interface Evidence { readonly kind: 'source' | 'rule' | 'reference' | 'review'; readonly description: string; readonly span?: SourceSpan; readonly authority?: VersionRef }
export interface Candidate<T> { readonly value: T; readonly evidence: readonly [Evidence, ...Evidence[]] }
export type Interpretation<T> =
  | { readonly state: 'resolved'; readonly selected: Candidate<T>; readonly candidates?: readonly Candidate<T>[] }
  | { readonly state: 'ambiguous'; readonly candidates: readonly [Candidate<T>, Candidate<T>, ...Candidate<T>[]]; readonly reason: string; readonly selected?: never }
  | { readonly state: 'unresolved' | 'invalid'; readonly candidates: readonly Candidate<T>[]; readonly reason: string; readonly selected?: never };
export interface Diagnostic { readonly code: string; readonly severity: 'info' | 'warning' | 'error'; readonly message: string; readonly span?: SourceSpan; readonly evidence?: readonly Evidence[] }
export interface SyntaxNode { readonly rule: string; readonly span: SourceSpan; readonly children: readonly SyntaxItem[] }
export type SyntaxItem = { readonly kind: 'node'; readonly node: SyntaxNode } | { readonly kind: 'token' | 'unknown'; readonly token: QualifiedId; readonly span: SourceSpan };
export type LemmaTarget = { readonly kind: 'segments'; readonly segments: readonly [SourceSpan, ...SourceSpan[]] } | { readonly kind: 'insertion'; readonly anchor: SourceSpan };
export interface EditorialMarker { readonly span:SourceSpan; readonly referenceUse:EditorialReferenceUse }
export interface Lemma { readonly editorialDefinitions?:readonly EditorialMarker[]; readonly notation: 'explicit' | 'implicit'; readonly span: SourceSpan; readonly target: Interpretation<LemmaTarget> }
export type WitnessKind = 'manuscript' | 'group' | 'version' | 'printed-edition' | 'patristic-source';
export interface WitnessRef { readonly id: QualifiedId; readonly kind: WitnessKind }
/** Membership is not attestation or availability. A qualification is a semantic meaning, not a siglum suffix. */
export interface WitnessMember { readonly witness: WitnessRef; readonly qualification?: string }
export interface WitnessSet { readonly members: readonly WitnessMember[]; readonly complete: boolean }
export interface Qualification { readonly span: SourceSpan; readonly meaning: Interpretation<string>; readonly referenceUse?: QualificationReferenceUse }
export interface Attestation {
  readonly span: SourceSpan; readonly basis: 'explicit' | 'inferred';
  readonly witness: Interpretation<WitnessRef>;
  readonly manuscriptClassification?: Interpretation<ManuscriptKind>;
  readonly referenceUse?: ManuscriptReferenceUse;
  readonly versionDefinition?: VersionReferenceUse;
  readonly qualifications: readonly Qualification[];
  readonly exclusions: readonly Attestation[];
  readonly availability: Interpretation<'available' | 'unavailable' | 'fragmentary'>;
  readonly expansion?: Interpretation<readonly WitnessRef[]>;
  readonly witnessSet?: Interpretation<WitnessSet>;
}
export interface Citation { readonly span: SourceSpan; readonly author: Interpretation<WitnessRef>; readonly referenceUses?: readonly CitationReferenceUse[]; readonly work?: Interpretation<QualifiedId>; readonly ranges: readonly { readonly unit: 'volume' | 'page' | 'section' | 'other'; readonly span: SourceSpan; readonly value: string }[] }
export interface Note { readonly span: SourceSpan; readonly reference?: Interpretation<PassageRef> }
export interface Reading { readonly id: QualifiedId; readonly span: SourceSpan; readonly operation: Interpretation<'substitution' | 'addition' | 'omission' | 'transposition' | 'other'>; readonly operationDefinition?: {readonly span:SourceSpan;readonly referenceUse:OperationReferenceUse}; readonly textSpans: readonly SourceSpan[]; readonly target?: Interpretation<LemmaTarget>; readonly attestations: readonly Attestation[]; readonly citations: readonly Citation[]; readonly notes: readonly Note[]; readonly subreadings: readonly Reading[] }
export interface VariationUnit { readonly id: QualifiedId; readonly span: SourceSpan; readonly passage: Interpretation<PassageRef>; readonly lemma: Lemma; readonly readings: readonly Reading[]; readonly notes: readonly Note[] }
