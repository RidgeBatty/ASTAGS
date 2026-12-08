import type { EvidenceCollection, SourceDocumentDeclaration } from './edition-evidence.js';

/** A stable reference within one source edition. Not a notation or semantic identity. */
export interface EvidenceRecordRef {
  readonly file: string;
  readonly recordId: string;
}
export interface EvidenceSourceLink {
  readonly documentId: string;
  readonly paragraphIds: readonly string[];
  readonly printedPages: readonly (number | null)[];
}
/** Common validated fields; heterogeneous evidence payloads remain as originally loaded. */
export interface EvidenceRecord extends Readonly<Record<string, unknown>> {
  readonly id: string;
  readonly source: EvidenceSourceLink;
  readonly notation?: string;
  readonly notations?: readonly string[];
  readonly writtenLabel?: string;
  readonly writtenLabels?: readonly string[];
}
export interface EvidenceParagraph extends Readonly<Record<string, unknown>> {
  readonly id: string;
  readonly printedPage: number | null;
  readonly kind: string;
  readonly text: string;
  readonly runs: readonly { readonly text: string; readonly style: readonly string[] }[];
}
export interface EvidenceDocumentLocation {
  /** Includes source JSON filename, original filename, and original checksum metadata. */
  readonly declaration: SourceDocumentDeclaration;
  readonly archive: string;
  readonly archiveMember: string;
}
export interface EvidenceParagraphLocation {
  readonly editionId: string;
  readonly document: EvidenceDocumentLocation;
  readonly paragraph: EvidenceParagraph;
}
export interface EvidenceRecordLocation {
  readonly editionId: string;
  readonly ref: EvidenceRecordRef;
  readonly record: EvidenceRecord;
  readonly document: EvidenceDocumentLocation;
  /** Exact source paragraphs in the order declared by the record. */
  readonly paragraphs: readonly EvidenceParagraph[];
}
export interface EvidenceRegistry {
  readonly collection: EvidenceCollection;
  readonly editionId: string;
  getRecord(ref: EvidenceRecordRef): EvidenceRecordLocation | undefined;
  getParagraph(documentId: string, paragraphId: string): EvidenceParagraphLocation | undefined;
  /** Exact, case-sensitive written labels only. No ranking, normalization, or semantic selection. */
  findByNotation(notation: string, file?: string): readonly EvidenceRecordLocation[];
}

const empty: readonly EvidenceRecordLocation[] = Object.freeze([]);

/**
 * Build once from the immutable, validated output of loadEditionEvidence.
 * No I/O or edition-specific conventions. Private indexes never escape the closure.
 * This indexes draft source evidence, not the operational witness/semantic registry.
 */
export function createEvidenceRegistry(collection: EvidenceCollection): EvidenceRegistry {
  const editionId = collection.manifest.edition.id;
  const documents = new Map<string, EvidenceDocumentLocation>();
  const paragraphs = new Map<string, Map<string, EvidenceParagraphLocation>>();
  const records = new Map<string, Map<string, EvidenceRecordLocation>>();
  const notations = new Map<string, EvidenceRecordLocation[]>();

  // Common field shapes and referential integrity have already been checked by the loader.
  for (const declaration of collection.manifest.sourceDocuments) {
    const source = collection.files[declaration.file]!;
    const document = Object.freeze({ declaration, archive: source.archive as string, archiveMember: source.archiveMember as string });
    documents.set(declaration.id, document);
    const index = new Map<string, EvidenceParagraphLocation>();
    for (const paragraph of source.paragraphs as readonly EvidenceParagraph[]) {
      index.set(paragraph.id, Object.freeze({ editionId, document, paragraph }));
    }
    paragraphs.set(declaration.id, index);
  }
  for (const declaration of collection.manifest.evidenceFiles) {
    const index = new Map<string, EvidenceRecordLocation>();
    for (const record of collection.files[declaration.file]!.records as readonly EvidenceRecord[]) {
      const document = documents.get(record.source.documentId)!;
      const sourceIndex = paragraphs.get(record.source.documentId)!;
      const ref = Object.freeze({ file: declaration.file, recordId: record.id });
      const location = Object.freeze({ editionId, ref, record, document,
        paragraphs: Object.freeze(record.source.paragraphIds.map(id => sourceIndex.get(id)!.paragraph)) });
      index.set(record.id, location);
      // Do not infer labels from prose, examples, record IDs or typography spans.
      const labels = new Set([record.notation, record.writtenLabel, ...(record.notations ?? []), ...(record.writtenLabels ?? [])]);
      for (const label of labels) {
        if (label === undefined) continue;
        let matches = notations.get(label);
        if (!matches) { matches = []; notations.set(label, matches); }
        matches.push(location);
      }
    }
    records.set(declaration.file, index);
  }
  for (const matches of notations.values()) Object.freeze(matches);

  return Object.freeze({
    collection, editionId,
    getRecord: (ref: EvidenceRecordRef) => records.get(ref.file)?.get(ref.recordId),
    getParagraph: (documentId: string, paragraphId: string) => paragraphs.get(documentId)?.get(paragraphId),
    findByNotation: (notation: string, file?: string) => {
      const matches = notations.get(notation) ?? empty;
      return file === undefined ? matches : Object.freeze(matches.filter(match => match.ref.file === file));
    }
  });
}
