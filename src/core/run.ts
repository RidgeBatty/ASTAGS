import type { SourceDocument, Token, VersionRef } from './source.js';
import type { Diagnostic, SyntaxNode, VariationUnit } from './interpretation.js';
export interface RunInput { readonly sources: readonly SourceDocument[]; readonly engine: VersionRef; readonly profile: VersionRef; readonly references: readonly VersionRef[] }
export interface RunResult extends RunInput {
  readonly contractVersion: '0.1';
  readonly status: 'complete' | 'partial' | 'failed';
  readonly tokens: readonly Token[];
  readonly syntaxCandidates: readonly SyntaxNode[];
  readonly variationUnits: readonly VariationUnit[];
  readonly diagnostics: readonly Diagnostic[];
}
