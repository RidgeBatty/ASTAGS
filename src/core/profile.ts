import type { EditionId, PassageRef, VersionRef, QualifiedId } from './source.js';
import type { WitnessRef } from './interpretation.js';
export type ReviewStatus = 'draft' | 'reviewed' | 'synthetic';
export type ReferenceScope = { readonly kind: 'edition-wide' } | { readonly kind: 'interval'; readonly from: PassageRef; readonly through: PassageRef } | { readonly kind: 'unknown' };
export interface ReferenceAssertion {
  readonly siglum: string; readonly witness: WitnessRef;
  readonly status: ReviewStatus; readonly source: string; readonly reviewer?: string;
  readonly scope: ReferenceScope;
  /** Physical identity can be shared by notations that cannot be treated as the same attestation. */
  readonly setMember?: {readonly kind:'qualified';readonly qualification:string}|{readonly kind:'identity-only'};
}
/** Edition-specific bibliography, not a witness or evidence of its availability. */
export interface WorkAssertion {
  readonly author: QualifiedId; readonly notation?: string; readonly work: QualifiedId;
  readonly title: string; readonly source: string; readonly status: ReviewStatus; readonly reviewer?: string;
  readonly scope: ReferenceScope;
  readonly rangeUnits?: { readonly first: 'volume'|'page'|'section'|'other'; readonly second: 'volume'|'page'|'section'|'other' };
}
/** One complete (or explicitly incomplete) membership assertion for a passage interval. */
export interface GroupAssertion {
  readonly group: QualifiedId; readonly members: readonly {readonly siglum:string;readonly witness:WitnessRef}[];
  readonly complete: boolean; readonly scope: ReferenceScope;
  readonly status: ReviewStatus; readonly source: string; readonly reviewer?: string;
}
export interface ReferenceDataset extends VersionRef { readonly edition: EditionId; readonly assertions: readonly ReferenceAssertion[]; readonly works?: readonly WorkAssertion[]; readonly groups?: readonly GroupAssertion[] }
export type LexicalMatcher = { readonly kind: 'literal'; readonly value: string } | { readonly kind: 'class'; readonly value: 'greek' | 'latin' | 'decimal' | 'whitespace' | 'combining-mark' };
export interface LexicalRule { readonly id: string; readonly tokenKind: string; readonly match: LexicalMatcher }
export type GrammarSymbol = { readonly kind: 'token'; readonly tokenKind: string; readonly literal?: string; readonly literals?: readonly string[]; readonly ruleId?: string } | { readonly kind: 'rule'; readonly name: string };
export interface GrammarRule { readonly name: string; readonly alternatives: readonly (readonly GrammarSymbol[])[] }
/** Framing is an explicit excerpt convention, not a universal interpretation of a delimiter. */
export interface GrammarFraming {
  readonly boundaryContext?: 'padding-or-edge';
  readonly boundaryRuleId: string;
  readonly guardPairs: readonly { readonly openRuleId: string; readonly closeRuleId: string; readonly allowUnpairedClose?: boolean }[];
  readonly paddingRuleIds: readonly string[];
}
export interface GrammarRecovery { readonly headRule: string; readonly readingRule: string; readonly lemmaDelimiterRuleId: string; readonly readingDelimiterRuleId: string }
export interface GrammarDefinition { readonly start: string; readonly rules: readonly GrammarRule[]; readonly framing?: GrammarFraming; readonly recovery?: GrammarRecovery }
export interface DocumentLayout { readonly format: 'accordance-plain-v1'; readonly work: string; readonly mainPrefix: string; readonly apparatusVolume: string }
export interface EditionProfile extends VersionRef {
  readonly documentLayout?: DocumentLayout;
  readonly edition: EditionId; readonly status: ReviewStatus;
  readonly lexicalRules: readonly LexicalRule[];
  readonly normalization: { readonly unicode: 'none' | 'NFC' | 'NFD' };
  readonly grammar: GrammarDefinition;
  readonly references: readonly VersionRef[];
}
/** Exact candidate lookup only. No scope, review, availability or semantic resolution. */
export function lookupReferenceCandidates(profile: EditionProfile, dataset: ReferenceDataset, siglum: string): readonly ReferenceAssertion[] {
  if (profile.edition.id !== dataset.edition.id || profile.edition.version !== dataset.edition.version || !profile.references.some(ref => ref.id === dataset.id && ref.version === dataset.version)) throw new Error('Reference dataset not declared by this profile');
  return dataset.assertions.filter(assertion => assertion.siglum === siglum);
}
