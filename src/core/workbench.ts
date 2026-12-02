import { parseSyntax, type SyntaxParseResult, type ParseLimits } from './parser.js';
import { tokenize, type TokenizationResult } from './tokenizer.js';
import { idKey, type SourceDocument } from './source.js';
import type { Diagnostic } from './interpretation.js';

/** P03 syntax-only result. No semantic variation units or reference assertions are implied. */
export interface WorkbenchResult {
  readonly stage: 'syntax'; readonly status: 'complete' | 'partial' | 'failed';
  readonly mainText: SourceDocument; readonly mainTokens: TokenizationResult;
  readonly apparatus: SyntaxParseResult; readonly diagnostics: readonly Diagnostic[];
}
export function runWorkbench(mainText: SourceDocument, apparatus: SourceDocument, profile: unknown, limits?: Partial<ParseLimits>): WorkbenchResult {
  const mainTokens=tokenize(mainText,profile);
  const parsed=parseSyntax(apparatus,profile,limits);
  const diagnostics: Diagnostic[]=[...mainTokens.diagnostics,...parsed.diagnostics];
  if(mainText.role!=='main-text' || idKey(mainText.id)===idKey(apparatus.id)) diagnostics.push({code:'WORKBENCH_SOURCES',severity:'error',message:'Distinct main-text and apparatus source IDs and roles are required'});
  if (!mainText.text.trim()) diagnostics.push({code:'WORKBENCH_NO_MAIN_TEXT',severity:'warning',message:'Main text is empty; lemma alignment cannot be attempted without main text'});
  return {stage:'syntax',status:mainTokens.status==='failed'||parsed.status==='failed'||diagnostics.some(d=>d.code==='WORKBENCH_SOURCES')?'failed':diagnostics.length||parsed.status==='partial'?'partial':'complete',mainText,mainTokens,apparatus:parsed,diagnostics};
}
