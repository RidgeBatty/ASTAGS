import { makeSpan, type SourceDocument } from './source.js';
import type { Diagnostic } from './interpretation.js';

export type SourceMetadata = Omit<SourceDocument, 'text'>;
export interface IngestionDiagnostic extends Diagnostic {
  /** Offset of the first invalid UTF-8 sequence (no decoded source span exists). */
  readonly byteOffset?: number;
  readonly utf16Offset?: number;
}
export type OriginalInput =
  | { readonly kind: 'utf8'; readonly bytes: Uint8Array }
  | { readonly kind: 'text'; readonly text: string };
export type IngestionResult = { readonly original: OriginalInput; readonly metadata: SourceMetadata; readonly diagnostics: readonly IngestionDiagnostic[] } & (
  | { readonly status: 'complete'; readonly source: SourceDocument }
  | { readonly status: 'failed'; readonly source?: never }
);

/** First unpaired surrogate; JS strings may contain malformed UTF-16. */
export function invalidUtf16Offset(text: string): number | undefined {
  for (let i = 0; i < text.length; i++) {
    const n = text.charCodeAt(i);
    if (n >= 0xd800 && n <= 0xdbff) {
      const next = text.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return i;
      i++;
    } else if (n >= 0xdc00 && n <= 0xdfff) return i;
  }
  return undefined;
}

/** Strict UTF-8, including BOM as U+FEFF. No replacement or partial decoding. */
function decodeUtf8(bytes: Uint8Array): { text: string } | { offset: number } {
  const chunks: string[] = [];
  let chunk = '';
  for (let i = 0; i < bytes.length;) {
    const first = bytes[i]!;
    let size: number, cp: number, minimum: number;
    if (first <= 0x7f) { size = 1; cp = first; minimum = 0; }
    else if (first >= 0xc2 && first <= 0xdf) { size = 2; cp = first & 0x1f; minimum = 0x80; }
    else if (first >= 0xe0 && first <= 0xef) { size = 3; cp = first & 0x0f; minimum = 0x800; }
    else if (first >= 0xf0 && first <= 0xf4) { size = 4; cp = first & 0x07; minimum = 0x10000; }
    else return { offset: i };
    if (i + size > bytes.length) return { offset: i };
    for (let j = 1; j < size; j++) {
      const next = bytes[i + j]!;
      if ((next & 0xc0) !== 0x80) return { offset: i };
      cp = (cp << 6) | (next & 0x3f);
    }
    if (cp < minimum || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return { offset: i };
    chunk += String.fromCodePoint(cp);
    if (chunk.length >= 4096) { chunks.push(chunk); chunk = ''; }
    i += size;
  }
  chunks.push(chunk);
  return { text: chunks.join('') };
}

function snapshotMetadata(metadata: SourceMetadata): SourceMetadata {
  return {
    id: { ...metadata.id, edition: { ...metadata.id.edition } }, role: metadata.role,
    provenance: { ...metadata.provenance },
    ...(metadata.parentSpan?{parentSpan:{...metadata.parentSpan,source:{...metadata.parentSpan.source,edition:{...metadata.parentSpan.source.edition}}}}:{}),
    formatting: metadata.formatting.status === 'provided'
      ? { status: 'provided', runs: metadata.formatting.runs.map(run => ({ ...run })) }
      : { status: 'not-provided' },
  };
}

function finish(metadata: SourceMetadata, original: OriginalInput, text: string): IngestionResult {
  const source: SourceDocument = { ...metadata, text };
  if (source.formatting.status === 'provided') {
    for (const run of source.formatting.runs) {
      try {
        makeSpan(source, run.start, run.end);
        if (run.start === run.end) throw new RangeError('Empty format run');
      } catch {
        return { status: 'failed', original, metadata, diagnostics: [{ code: 'INGEST_FORMAT_SPAN', severity: 'error', message: `Invalid formatting span [${run.start}, ${run.end})` }] };
      }
    }
  }
  return { status: 'complete', original, metadata, source, diagnostics: [] };
}

/** Copy byte input, retain it on both success and failure. Caller assigns revision-qualified ID. */
export function ingestUtf8(bytes: Uint8Array, metadata: SourceMetadata): IngestionResult {
  metadata = snapshotMetadata(metadata);
  const original: OriginalInput = { kind: 'utf8', bytes: new Uint8Array(bytes) };
  const decoded = decodeUtf8(original.bytes);
  if ('offset' in decoded) return { status: 'failed', original, metadata, diagnostics: [{ code: 'INGEST_INVALID_UTF8', severity: 'error', message: 'Invalid UTF-8 sequence; no decoded source produced', byteOffset: decoded.offset }] };
  return finish(metadata, original, decoded.text);
}

/** Pasted text has no claimed original byte encoding. Never manufacture original bytes. */
export function ingestText(text: string, metadata: SourceMetadata): IngestionResult {
  metadata = snapshotMetadata(metadata);
  const original: OriginalInput = { kind: 'text', text };
  const offset = invalidUtf16Offset(text);
  if (offset !== undefined) return { status: 'failed', original, metadata, diagnostics: [{ code: 'INGEST_INVALID_UTF16', severity: 'error', message: 'Unpaired UTF-16 surrogate; no source produced', utf16Offset: offset }] };
  return finish(metadata, original, text);
}
