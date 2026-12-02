/** Source coordinates are zero-based, half-open UTF-16 code unit offsets. */
export interface EditionId { readonly id: string; readonly version: string }
export interface VersionRef { readonly id: string; readonly version: string }
export interface QualifiedId { readonly edition: EditionId; readonly kind: string; readonly localId: string }
export interface PassageRef { readonly edition: EditionId; readonly work: string; readonly chapter: string; readonly verse: string }
export interface SourceSpan { readonly source: QualifiedId; readonly start: number; readonly end: number }
export interface Provenance { readonly origin: string; readonly locator?: string; readonly rights: 'synthetic' | 'authorized' | 'restricted' | 'unknown' }
export interface FormatRun { readonly start: number; readonly end: number; readonly kind: 'italic' | 'superscript' | 'subscript' | 'other'; readonly value?: string }
export interface SourceDocument {
  readonly id: QualifiedId;
  readonly role: 'main-text' | 'apparatus';
  readonly text: string;
  /** Original document coordinates when this is a contiguous excerpt. */
  readonly parentSpan?: SourceSpan;
  readonly provenance: Provenance;
  readonly formatting: { readonly status: 'not-provided' } | { readonly status: 'provided'; readonly runs: readonly FormatRun[] };
}
export interface ComparisonSegment { readonly text: string; readonly source: SourceSpan }
export interface Token { readonly id: QualifiedId; readonly span: SourceSpan; readonly raw: string; readonly kind: string; readonly comparison?: readonly ComparisonSegment[] }
export function idKey(id: QualifiedId): string {
  return JSON.stringify([id.edition.id, id.edition.version, id.kind, id.localId]);
}
function isBoundary(text: string, n: number): boolean {
  if (!Number.isSafeInteger(n) || n < 0 || n > text.length) return false;
  if (n === 0 || n === text.length) return true;
  const prev = text.charCodeAt(n - 1), next = text.charCodeAt(n);
  return !(prev >= 0xd800 && prev <= 0xdbff && next >= 0xdc00 && next <= 0xdfff);
}
export function makeSpan(document: SourceDocument, start: number, end: number): SourceSpan {
  if (!isBoundary(document.text, start) || !isBoundary(document.text, end) || start > end) throw new RangeError('Invalid source span');
  return { source: document.id, start, end };
}
export function sourceText(document: SourceDocument, span: SourceSpan): string {
  if (idKey(document.id) !== idKey(span.source)) throw new RangeError('Span belongs to another source');
  makeSpan(document, span.start, span.end);
  return document.text.slice(span.start, span.end);
}
