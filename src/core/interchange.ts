import { matchesLinkedDefinition, matchesVersionDefinition } from './compound-evidence.js';
import type { CompoundDefinition, EvidenceBindings } from './evidence-bindings.js';
import { idKey, makeSpan, sourceText, type SourceDocument, type SourceSpan, type VersionRef } from './source.js';
import { invalidUtf16Offset } from './ingestion.js';
import { ENGINE_VERSION, type DiagnosticContext } from './diagnostic-export.js';
import { validateSyntaxProfile } from './grammar-profile.js';
import { readReferenceDeclarations, readSemanticRules, validateReferenceDataset } from './semantic-profile.js';
import { resolveReferenceIdentity, resolveCitationWork, resolveQualificationMeaning, citationRangeUnits, citationRanges, citationLocalNodes, type ReferenceContext } from './reference-resolution.js';
import type { ReviewStatus } from './profile.js';
import { runSemanticWorkbench, type SemanticEntry, type LinkedAttestation, type VersionExclusion, type RemainderEvidence, type SemanticWorkbenchResult } from './semantic.js';
import type { Diagnostic, SyntaxNode, Lemma, Interpretation, WitnessRef, Qualification } from './interpretation.js';
import { validKopfleisteInput, scopedRemainder } from './witness-sets.js';
import { DEFAULT_PARSE_LIMITS, type SyntaxFragment } from './parser.js';
export const INTERCHANGE_VERSION = '0.12' as const;
export interface InterchangeFragment {
    readonly span: SourceSpan;
    readonly status: SyntaxFragment['status'];
    readonly candidateCount: number;
    readonly recovery?: readonly {
        readonly span: SourceSpan;
        readonly role: 'head' | 'reading' | 'separator';
        readonly candidateCount: number;
    }[];
}
export type InterchangeEntry = Omit<SemanticEntry, 'lemma'> & {
    readonly lemma: Lemma;
};
/** Research-data contract; no parser trees, lexical stream or configuration snapshots. */
export interface InterchangeDocument {
    readonly format: 'astags-interchange';
    readonly version: typeof INTERCHANGE_VERSION;
    readonly coordinateUnit: 'UTF-16 code units; zero-based, half-open';
    readonly engine: VersionRef;
    readonly profile: VersionRef & {
        readonly status: ReviewStatus;
        readonly semanticVersion: string;
    };
    readonly references: readonly VersionRef[];
    readonly context: DiagnosticContext;
    readonly sources: readonly [
        SourceDocument,
        SourceDocument
    ];
    readonly syntaxStatus: 'complete' | 'partial';
    readonly semanticStatus: 'complete' | 'partial';
    readonly fragments: readonly InterchangeFragment[];
    readonly entries: readonly InterchangeEntry[];
    readonly diagnostics: readonly Diagnostic[];
}
export interface ValidationIssue {
    readonly path: string;
    readonly message: string;
}
export type ValidationResult = {
    readonly status: 'valid';
    readonly interpretations: Readonly<Record<'resolved' | 'ambiguous' | 'unresolved', number>>;
} | {
    readonly status: 'invalid';
    readonly issues: readonly ValidationIssue[];
};
export type InterchangeResult = {
    readonly status: 'valid';
    readonly document: InterchangeDocument;
    readonly validation: Extract<ValidationResult, {
        status: 'valid';
    }>;
    readonly json: string;
} | Extract<ValidationResult, {
    status: 'invalid';
}>;
// Runtime JSON boundary: all object fields accessed here are checked before use.
type Obj = Record<string, unknown>;
class Invalid extends Error {
    constructor(readonly path: string, message: string) { super(message); }
}
function need(condition: unknown, path: string, message: string): asserts condition { if (!condition)
    throw new Invalid(path, message); }
function object(v: unknown, p: string): Obj { need(v !== null && typeof v === 'object' && !Array.isArray(v), p, 'Expected object'); return v as Obj; }
function array(v: unknown, p: string): unknown[] { need(Array.isArray(v), p, 'Expected array'); return v; }
function str(v: unknown, p: string, empty = false): string { need(typeof v === 'string' && (empty || v.trim().length > 0), p, 'Expected string'); return v; }
function integer(v: unknown, p: string): number { need(typeof v === 'number' && Number.isSafeInteger(v) && v >= 0, p, 'Expected nonnegative safe integer'); return v; }
function one(v: unknown, values: readonly string[], p: string): string { need(typeof v === 'string' && values.includes(v), p, `Expected one of ${values.join(', ')}`); return v; }
function fields(v: unknown, p: string, required: string, optional = ''): Obj { const o = object(v, p), req = required.split(' ').filter(Boolean), allowed = new Set([...req, ...optional.split(' ').filter(Boolean)]); for (const k of req)
    need(Object.hasOwn(o, k), `${p}.${k}`, 'Missing required field'); for (const k of Object.keys(o))
    need(allowed.has(k), `${p}.${k}`, 'Unknown field'); return o; }
function each(v: unknown, p: string, fn: (v: unknown, p: string) => void): void { array(v, p).forEach((x, i) => fn(x, `${p}[${i}]`)); }
function opt(o: Obj, k: string, p: string, fn: (v: unknown, p: string) => void): void { if (Object.hasOwn(o, k))
    fn(o[k], `${p}.${k}`); }
function version(v: unknown, p: string): VersionRef { const o = fields(v, p, 'id version'); return { id: str(o.id, p + '.id'), version: str(o.version, p + '.version') }; }
function sameVersion(a: VersionRef, b: VersionRef): boolean { return a.id === b.id && a.version === b.version; }
function qualified(v: unknown, p: string) { const o = fields(v, p, 'edition kind localId'); return { edition: version(o.edition, p + '.edition'), kind: str(o.kind, p + '.kind'), localId: str(o.localId, p + '.localId') }; }
function rawSpan(v: unknown, p: string): SourceSpan { const o = fields(v, p, 'source start end'), start = integer(o.start, p + '.start'), end = integer(o.end, p + '.end'); need(start <= end, p, 'Reversed span'); return { source: qualified(o.source, p + '.source'), start, end }; }
const sameSpan = (a: SourceSpan, b: SourceSpan) => idKey(a.source) === idKey(b.source) && a.start === b.start && a.end === b.end;
const inside = (a: SourceSpan, b: SourceSpan) => idKey(a.source) === idKey(b.source) && a.start >= b.start && a.end <= b.end;
const overlap = (a: SourceSpan, b: SourceSpan) => idKey(a.source) === idKey(b.source) && a.start < b.end && b.start < a.end;
function rejected(e: unknown): Extract<ValidationResult, {
    status: 'invalid';
}> { return { status: 'invalid', issues: [{ path: e instanceof Invalid ? e.path : '$', message: e instanceof Error ? e.message : String(e) }] }; }
/** Validate a parsed interchange object, not just its JSON shape. Stops at first invalid invariant. */
export function validateInterchange(value: unknown): ValidationResult {
    try {
        return validate(value);
    }
    catch (e) {
        return rejected(e);
    }
}
function validate(value: unknown): Extract<ValidationResult, {
    status: 'valid';
}> {
    const d = fields(value, '$', 'format version coordinateUnit engine profile references context sources syntaxStatus semanticStatus fragments entries diagnostics');
    need(d.format === 'astags-interchange' && ((((d.version === INTERCHANGE_VERSION||d.version==='0.11') || d.version === '0.10') || d.version === '0.9' || d.version === '0.8') || d.version === '0.7' || d.version === '0.6' || d.version === '0.5' || d.version === '0.4' || d.version === '0.3' || d.version === '0.2' || d.version === '0.1'), '$', 'Unsupported interchange format/version');
    need(d.coordinateUnit === 'UTF-16 code units; zero-based, half-open', '$.coordinateUnit', 'Unsupported coordinate system');
    const extended=d.version!=='0.1',remainderVersion=d.version==='0.3'||d.version==='0.4'||d.version==='0.5'||d.version==='0.6'||d.version==='0.7'||(((d.version===INTERCHANGE_VERSION||d.version==='0.11')||d.version==='0.10')||d.version==='0.9'||d.version==='0.8'),resolvedRemainderVersion=d.version==='0.4'||d.version==='0.5'||d.version==='0.6'||d.version==='0.7'||(((d.version===INTERCHANGE_VERSION||d.version==='0.11')||d.version==='0.10')||d.version==='0.9'||d.version==='0.8');
    version(d.engine, '$.engine');
    const profile = fields(d.profile, '$.profile', 'id version status semanticVersion');
    str(profile.id, '$.profile.id');
    str(profile.version, '$.profile.version');
    str(profile.semanticVersion, '$.profile.semanticVersion');
    one(profile.status, ['draft', 'reviewed', 'synthetic'], '$.profile.status');
    const refs = array(d.references, '$.references').map((x, i) => version(x, `$.references[${i}]`));
    need(new Set(refs.map(r => r.id)).size === refs.length, '$.references', 'Duplicate reference dataset');
    const docs = array(d.sources, '$.sources');
    need(docs.length === 2, '$.sources', 'Expected exactly two excerpt sources');
    const sources = docs.map((v, i) => {
        const p = `$.sources[${i}]`, o = fields(v, p, 'id role text provenance formatting', 'parentSpan'), id = qualified(o.id, p + '.id'), role = one(o.role, [i === 0 ? 'main-text' : 'apparatus'], p + '.role'), text = str(o.text, p + '.text', true);
        need(id.kind === 'source', p + '.id', 'Expected source ID');
        need(invalidUtf16Offset(text) === undefined, p + '.text', 'Invalid UTF-16');
        const prov = fields(o.provenance, p + '.provenance', 'origin rights', 'locator');
        str(prov.origin, p + '.provenance.origin');
        one(prov.rights, ['synthetic', 'authorized', 'restricted', 'unknown'], p + '.provenance.rights');
        opt(prov, 'locator', p, (v, p) => { str(v, p, true); });
        const doc = { id, role, text } as SourceDocument;
        if (Object.hasOwn(o, 'parentSpan')) {
            const s = rawSpan(o.parentSpan, p + '.parentSpan');
            need(s.source.kind === 'source' && sameVersion(s.source.edition, id.edition) && idKey(s.source) !== idKey(id) && s.end - s.start === text.length, p + '.parentSpan', 'Inconsistent original-document span');
        }
        const fmt = object(o.formatting, p + '.formatting');
        if (fmt.status === 'provided') {
            fields(fmt, p + '.formatting', 'status runs');
            each(fmt.runs, p + '.formatting.runs', (v, p) => { const r = fields(v, p, 'start end kind', 'value'); makeSpan(doc, integer(r.start, p + '.start'), integer(r.end, p + '.end')); one(r.kind, ['italic', 'superscript', 'subscript', 'other'], p + '.kind'); opt(r, 'value', p, (v, p) => { str(v, p, true); }); });
        }
        else {
            fields(fmt, p + '.formatting', 'status');
            need(fmt.status === 'not-provided', p + '.formatting.status', 'Invalid formatting state');
        }
        return o as unknown as SourceDocument;
    });
    const main = sources[0]!, app = sources[1]!, edition = app.id.edition;
    need(idKey(main.id) !== idKey(app.id) && sameVersion(main.id.edition, edition), '$.sources', 'Sources must be distinct and from same edition');
    const docFor = (s: SourceSpan) => sources.find(x => idKey(x.id) === idKey(s.source));
    function span(v: unknown, p: string, outer?: SourceSpan): SourceSpan { const s = rawSpan(v, p), doc = docFor(s); need(doc, p, 'Unknown excerpt source'); try {
        makeSpan(doc, s.start, s.end);
    }
    catch {
        throw new Invalid(p, 'Out of bounds or non-Unicode-boundary span');
    } if (outer)
        need(inside(s, outer), p, 'Span escapes its evidence scope'); return s; }
    const whole = makeSpan(app, 0, app.text.length);
    function passage(v: unknown, p: string) { const o = fields(v, p, 'edition work chapter verse'); need(sameVersion(version(o.edition, p + '.edition'), edition), p, 'Foreign edition'); str(o.work, p + '.work'); for (const k of ['chapter', 'verse'])
        need(/^\d+$/.test(str(o[k], p + '.' + k)) && Number.isSafeInteger(Number(o[k])) && Number(o[k]) > 0, p + '.' + k, 'Invalid passage coordinate'); }
    let headerSpan:SourceSpan|undefined,headerText:string|undefined;
    const ctx = fields(d.context, '$.context', 'mode', 'locator passage page section association kopfleiste'+(resolvedRemainderVersion?' apparatusScope':''));
    one(ctx.mode, ['documents', 'manual', 'api'], '$.context.mode');
    for (const k of ['locator', 'page', 'association'])
        opt(ctx, k, '$.context', (v, p) => { str(v, p, true); });
    opt(ctx, 'passage', '$.context', passage);
    if (ctx.mode === 'documents') {
        need(ctx.passage !== undefined && ctx.section !== undefined, '$.context', 'Document selection requires passage and section');
        one(ctx.association, ['explicit', 'inherited'], '$.context.association');
    }
    opt(ctx, 'section', '$.context', (v, p) => { integer(v, p); });
    opt(ctx,'apparatusScope','$.context',(v,p)=>{one(v,['complete-units'],p);need(ctx.passage!==undefined&&ctx.section!==undefined&&(ctx.mode==='api'&&ctx.association!=='inherited'||ctx.mode==='documents'&&ctx.association==='explicit'),p,'Complete apparatus scope needs explicit passage and section');});
    opt(ctx, 'kopfleiste', '$.context', (v, p) => { const o = fields(v, p, 'span text'), s = rawSpan(o.span, p + '.span'), t = str(o.text, p + '.text', true); need(app.parentSpan && idKey(s.source) === idKey(app.parentSpan.source) && (!extended || s.end <= app.parentSpan.start) && s.end - s.start === t.length && invalidUtf16Offset(t) === undefined, p, 'Kopfleiste must reference original apparatus and preserve text length'); headerSpan=s;headerText=t; });
    const counts = { resolved: 0, ambiguous: 0, unresolved: 0 };
    function ev(v: unknown, p: string) { const o = fields(v, p, 'kind description', 'span authority'); one(o.kind, ['source', 'rule', 'reference', 'review'], p + '.kind'); str(o.description, p + '.description'); opt(o, 'span', p, (v, p) => { const s=rawSpan(v,p);if(extended&&(p.includes('.availability.')||resolvedRemainderVersion&&p.includes('.remainders[')&&p.includes('.witnessSet.selected.evidence['))&&headerSpan&&headerText!==undefined&&inside(s,headerSpan)){const relative={...s,start:s.start-headerSpan.start,end:s.end-headerSpan.start};makeSpan({id:s.source,text:headerText} as SourceDocument,relative.start,relative.end);}else span(v,p); }); if (o.kind === 'reference')
        need(Object.hasOwn(o, 'authority'), p, 'Reference evidence requires dataset authority'); opt(o, 'authority', p, (v, p) => { const ref = version(v, p); if (o.kind === 'reference')
        need(refs.some(r => sameVersion(r, ref)), p, 'Undeclared reference authority'); }); }
    function interpretation(v: unknown, p: string, check: (v: unknown, p: string) => void, referenceScope?: SourceSpan) {
        const o = object(v, p), state = one(o.state, ['resolved', 'ambiguous', 'unresolved', 'invalid'], p + '.state');
        need(state !== 'invalid', p, 'Invalid interpretation is not exportable');
        const candidate = (v: unknown, p: string) => { const c = fields(v, p, 'value evidence'); check(c.value, p + '.value'); need(array(c.evidence, p + '.evidence').length > 0, p, 'Candidate has no evidence'); if (referenceScope)
            need(array(c.evidence, p + '.evidence').some(e => object(e, p).kind === 'reference'), p, 'Identity candidate needs reference evidence'); each(c.evidence, p + '.evidence', (v, p) => { ev(v, p); const e = object(v, p); if (referenceScope && e.kind === 'reference') {
            need(Object.hasOwn(e, 'span'), p, 'Reference identity evidence needs source notation');
            span(e.span, p + '.span', referenceScope);
        } }); };
        if (state === 'resolved') {
            fields(o, p, 'state selected', 'candidates');
            candidate(o.selected, p + '.selected');
            opt(o, 'candidates', p, (v, p) => each(v, p, candidate));
            counts.resolved++;
        }
        else {
            fields(o, p, 'state candidates reason');
            str(o.reason, p + '.reason');
            need(array(o.candidates, p + '.candidates').length >= (state === 'ambiguous' ? 2 : 0), p, 'Ambiguity needs at least two candidates');
            each(o.candidates, p + '.candidates', candidate);
            if (state === 'ambiguous')
                counts.ambiguous++;
            else
                counts.unresolved++;
        }
    }
    const meaning = (o: Obj, k: string, p: string, allowed?: readonly string[]) => interpretation(o[k], p + '.' + k, (v, p) => { if (allowed)
        one(v, allowed, p);
    else
        str(v, p); });
    function witness(v: unknown, p: string, author?: boolean) { const o = fields(v, p, 'id kind'), id = qualified(o.id, p + '.id'), kind = one(o.kind, ['manuscript', 'group', 'version', 'printed-edition', 'patristic-source'], p + '.kind'); need(id.kind === kind && sameVersion(id.edition, edition), p, 'Inconsistent witness identity'); if (author !== undefined)
        need((kind === 'patristic-source') === author, p, 'Witness/author role mismatch'); }
    function target(v: unknown, p: string) { const o = object(v, p), m = makeSpan(main, 0, main.text.length); if (o.kind === 'segments') {
        fields(o, p, 'kind segments');
        let end = -1;
        need(array(o.segments, p + '.segments').length > 0, p, 'Empty lemma target');
        each(o.segments, p + '.segments', (v, p) => { const s = span(v, p, m); need(s.start >= end && s.start < s.end, p, 'Empty, overlapping or unordered target segments'); end = s.end; });
    }
    else {
        fields(o, p, 'kind anchor');
        need(o.kind === 'insertion', p, 'Unknown lemma target');
        const s = span(o.anchor, p + '.anchor', m);
        need(s.start === s.end, p, 'Insertion anchor must be empty');
    } }
    const listSpans = (v: unknown, p: string, outer: SourceSpan) => { const result: SourceSpan[] = []; each(v, p, (v, p) => result.push(span(v, p, outer))); return result; };
    function referenceAddress(r:Record<string,unknown>,p:string){
            for(const k of ['sourceEditionId','recordId','documentId','originalFile'])str(r[k],p+'.'+k);
            for(const k of ['catalogFile','sourceFile'])need(/^[a-z0-9][a-z0-9-]{0,80}\.json$/.test(str(r[k],p+'.'+k))&&r[k]!=='manifest.json',p+'.'+k,'Invalid evidence filename');
            for(const k of ['originalSha256','evidenceSha256'])need(/^[a-f0-9]{64}$/.test(str(r[k],p+'.'+k)),p+'.'+k,'Invalid SHA-256');
            const ids=array(r.paragraphIds,p+'.paragraphIds');need(ids.length>0&&new Set(ids).size===ids.length,p,'Missing or duplicate paragraph IDs');ids.forEach(x=>str(x,p+'.paragraphIds'));
            const pages=array(r.printedPages,p+'.printedPages');need(pages.length>0&&new Set(pages).size===pages.length,p,'Missing or duplicate printed pages');pages.forEach(x=>need(x===null||integer(x,p+'.printedPages')>0,p,'Invalid printed page'));
    }
    function qualification(v: unknown, p: string, outer: SourceSpan, witnessContext?: unknown) {
        const o = fields(v, p, 'span meaning', ((((d.version===INTERCHANGE_VERSION||d.version==='0.11')||d.version==='0.10')||d.version==='0.9'||d.version==='0.8')||d.version==='0.7'||d.version==='0.6'||d.version==='0.5') && witnessContext!==undefined?'referenceUse':'');
        span(o.span, p + '.span', outer); meaning(o, 'meaning', p);
        opt(o,'referenceUse',p,(v,p)=>{
            const r=fields(v,p,'kind sourceEditionId catalogFile recordId documentId sourceFile originalFile originalSha256 paragraphIds printedPages definition status outcome evidenceSha256');
            one(r.kind,['qualification-definition'],p+'.kind');one(r.status,['draft'],p+'.status');
            referenceAddress(r,p);
            const def=fields(r.definition,p+'.definition','meaning appliesTo',((d.version===INTERCHANGE_VERSION||d.version==='0.11')||d.version==='0.10')?'context':'');str(def.meaning,p+'.definition.meaning');
            const kinds=array(def.appliesTo,p+'.definition.appliesTo');need(kinds.length>0&&new Set(kinds).size===kinds.length,p,'Missing or duplicate applicable witness kinds');kinds.forEach(x=>one(x,['manuscript','group','version','printed-edition','patristic-source'],p+'.definition.appliesTo'));
            const outcome=one(r.outcome,['candidate-retained','candidate-withheld'],p+'.outcome');
            const q=object(o.meaning,p),w=object(witnessContext,p),possible=w.state==='resolved'?[w.selected]:array(w.candidates,p);
            const incompatible=possible.length>0&&possible.every(c=>!kinds.includes(object(object(c,p).value,p).kind));
            need(q.state==='unresolved',p,'Draft consumed definition cannot resolve a qualification');
            need(outcome===(incompatible?'candidate-withheld':'candidate-retained')&&array(q.candidates,p).length===(incompatible?0:1),p,'Reference use outcome differs from witness applicability');
            opt(def,'context',p,(v,p)=>{
                const c=fields(v,p,'notation sourceNotation example uncertaintyScope meaning'),notation=str(c.notation,p),sourceNotation=str(c.sourceNotation,p),example=str(c.example,p);str(c.uncertaintyScope,p);
                const anchor=rawSpan(o.span,p);need(notation===sourceText(app,anchor)&&notation!==sourceNotation&&notation.includes(sourceNotation)&&example.endsWith(notation)&&example.length>notation.length&&anchor.start>outer.start&&anchor.start<anchor.end&&anchor.end===outer.end,p,'Contextual specification notation or scope mismatch');
                need(kinds.length===1&&kinds[0]==='manuscript'&&(w.state==='resolved'||w.state==='unresolved')&&possible.length===1&&object(object(possible[0],p).value,p).kind==='manuscript'&&outcome==='candidate-retained'&&object(array(q.candidates,p)[0],p).value===str(c.meaning,p),p,'Contextual specification requires a unique manuscript and mapped draft meaning');
            });
        });
    }
    function witnessSet(v:unknown,p:string){
        interpretation(v,p,(v,p)=>{const o=fields(v,p,'members complete');need(typeof o.complete==='boolean',p,'Invalid membership completeness');const ids=new Set<string>();each(o.members,p+'.members',(v,p)=>{const m=fields(v,p,'witness','qualification');witness(m.witness,p+'.witness',false);const w=object(m.witness,p);need(w.kind!=='group',p,'Expanded member must be a leaf witness');const id=idKey(qualified(w.id,p));need(!ids.has(id),p,'Duplicate or conflicting membership identity');ids.add(id);opt(m,'qualification',p,(v,p)=>{str(v,p);});});});
        const o=object(v,p);if(o.state==='resolved')need(object(object(o.selected,p).value,p).complete===true,p,'Resolved membership must be complete');
    }
    function manuscriptUse(o:Record<string,unknown>,p:string,s:SourceSpan){
        need((o.referenceUse===undefined)===(o.manuscriptClassification===undefined),p,'Manuscript classification and actual use must occur together');
        if(o.referenceUse===undefined)return;
        need(o.basis==='explicit',p,'Manuscript definition requires explicit notation');
        const r=fields(o.referenceUse,p+'.referenceUse','kind sourceEditionId catalogFile recordId documentId sourceFile originalFile originalSha256 paragraphIds printedPages definition dataset localId status outcome evidenceSha256');
        one(r.kind,['manuscript-definition'],p);one(r.status,['draft'],p);one(r.outcome,['candidate-retained'],p);referenceAddress(r,p);
        const def=fields(r.definition,p+'.referenceUse.definition','notation manuscriptKind');
        const kind=one(def.manuscriptKind,['uncial','minuscule'],p),notation=str(def.notation,p),dataset=version(r.dataset,p),localId=str(r.localId,p);
        need(refs.some(ref=>sameVersion(ref,dataset)),p,'Undeclared manuscript definition dataset');
        const qs=array(o.qualifications,p),sig=makeSpan(app,s.start,qs.length?rawSpan(object(qs[0],p).span,p).start:s.end);
        need(sourceText(app,sig)===notation,p,'Manuscript definition notation differs from source');
        const w=object(o.witness,p),possible=w.state==='resolved'?[w.selected]:w.state==='unresolved'?array(w.candidates,p):[];
        need(possible.length===1,p,'Manuscript definition requires one identity candidate');
        const identity=object(object(possible[0],p).value,p);
        need(identity.kind==='manuscript'&&qualified(identity.id,p).localId===localId,p,'Manuscript definition identity mismatch');
        const supports=(candidate:unknown)=>array(object(candidate,p).evidence,p).some(e=>{const proof=object(e,p);return proof.kind==='reference'&&proof.authority!==undefined&&sameVersion(version(proof.authority,p),dataset)&&proof.span!==undefined&&sameSpan(rawSpan(proof.span,p),sig);});
        need(supports(possible[0]),p,'Manuscript definition lacks matching identity authority and span');
        const classification=object(o.manuscriptClassification,p);
        interpretation(classification,p+'.manuscriptClassification',(v,p)=>{one(v,['uncial','minuscule'],p);},sig);
        const candidates=array(classification.candidates,p);need(classification.state==='unresolved'&&candidates.length===1&&object(candidates[0],p).value===kind&&supports(candidates[0]),p,'Draft manuscript classification must retain one matching candidate');
    }
    function versionUse(o:Obj,p:string,s:SourceSpan){
        opt(o,'versionDefinition',p,(v,p)=>{
            need(o.basis==='explicit',p,'Version definition requires explicit notation');
            const r=fields(v,p,'kind sourceEditionId catalogFile recordId documentId sourceFile originalFile originalSha256 paragraphIds printedPages definition dataset localId status outcome evidenceSha256');
            one(r.kind,['version-definition'],p);one(r.status,['draft'],p);one(r.outcome,['candidate-retained'],p);referenceAddress(r,p);
            const def=fields(r.definition,p+'.definition','notation description recordKind');
            one(def.recordKind,['translation','version-source'],p);const notation=str(def.notation,p),description=str(def.description,p);need(description.length<=2048,p,'Invalid catalogue description');
            const dataset=version(r.dataset,p),localId=str(r.localId,p);need(refs.some(ref=>sameVersion(ref,dataset)),p,'Undeclared version definition dataset');
            const qs=array(o.qualifications,p),sig=makeSpan(app,s.start,qs.length?rawSpan(object(qs[0],p).span,p).start:s.end);
            need(sourceText(app,sig)===notation,p,'Version definition notation differs from source');
            const w=object(o.witness,p),possible=w.state==='resolved'?[w.selected]:w.state==='unresolved'?array(w.candidates,p):[];
            need(possible.length===1,p,'Version definition requires one identity candidate');
            const identity=object(object(possible[0],p).value,p);
            need(identity.kind==='version'&&qualified(identity.id,p).localId===localId,p,'Version definition identity mismatch');
            need(array(object(possible[0],p).evidence,p).some(e=>{const proof=object(e,p);return proof.kind==='reference'&&proof.authority!==undefined&&sameVersion(version(proof.authority,p),dataset)&&proof.span!==undefined&&sameSpan(rawSpan(proof.span,p),sig);}),p,'Version definition lacks matching identity authority and span');
        });
    }
    function attestation(v: unknown, p: string, outer: SourceSpan): SourceSpan { const o = fields(v, p, 'span basis witness qualifications exclusions availability', 'expansion'+(extended?' witnessSet':'')+((((d.version===INTERCHANGE_VERSION||d.version==='0.11')||d.version==='0.10')||d.version==='0.9'||d.version==='0.8')||d.version==='0.7'||d.version==='0.6'?' manuscriptClassification referenceUse':'')+((d.version===INTERCHANGE_VERSION||d.version==='0.11')?' versionDefinition':'')), s = span(o.span, p + '.span', outer); one(o.basis, ['explicit', 'inferred'], p + '.basis'); interpretation(o.witness, p + '.witness', (v, p) => witness(v, p, false), s); each(o.qualifications, p + '.qualifications', (v, p) => {qualification(v, p, s,o.witness);const use=object(v,p).referenceUse;if(use!==undefined&&object(object(use,p).definition,p).context!==undefined)need(array(o.qualifications,p).length===1&&o.basis==='explicit',p,'Contextual specification requires one explicit qualification');}); each(o.exclusions, p + '.exclusions', (v, p) => attestation(v, p, s)); meaning(o, 'availability', p, ['available', 'unavailable', 'fragmentary']); opt(o, 'expansion', p, (v, p) => interpretation(v, p, (v, p) => each(v, p, (v, p) => witness(v, p, false)))); opt(o,'witnessSet',p,witnessSet); manuscriptUse(o,p,s); versionUse(o,p,s); return s; }
    function ranges(v: unknown, p: string, outer: SourceSpan) { let end = -1; each(v, p, (v, p) => { const o = fields(v, p, 'unit span value'), s = span(o.span, p + '.span', outer); one(o.unit, ['volume', 'page', 'section', 'other'], p + '.unit'); need(s.start >= end && s.start < s.end, p, 'Overlapping, empty or unordered locator'); end = s.end; need(str(o.value, p + '.value') === sourceText(app, s), p + '.value', 'Locator value differs from source'); }); }
    function editorialUses(o:Obj,p:string,outer:SourceSpan,scope:string){
        opt(o,'editorialDefinitions',p,(v,p)=>{
            const items=array(v,p);need(items.length>0,p,'Empty editorial definitions');let end=outer.start;
            each(items,p,(v,p)=>{
                const item=fields(v,p,'span referenceUse'),marker=span(item.span,p+'.span',outer);
                need(marker.start>=end&&marker.start<marker.end,p,'Overlapping or empty editorial markers');end=marker.end;
                const r=fields(item.referenceUse,p+'.referenceUse','kind sourceEditionId catalogFile recordId documentId sourceFile originalFile originalSha256 paragraphIds printedPages definition status outcome evidenceSha256');
                one(r.kind,['editorial-definition'],p);one(r.status,['draft'],p);one(r.outcome,['candidate-retained'],p);referenceAddress(r,p);
                const def=fields(r.definition,p+'.definition','scope rule notation description recordKind');one(def.scope,[scope],p);str(def.rule,p);one(def.recordKind,['abbreviation'],p);
                need(str(def.notation,p)===sourceText(app,marker),p,'Editorial marker differs from written notation');const description=str(def.description,p);need(description.trim().length>0&&description.length<=2048,p,'Invalid editorial definition');
            });
        });
    }
    function citationUses(o:Obj,p:string,s:SourceSpan){
        opt(o,'referenceUses',p,(v,p)=>{
            const uses=array(v,p);need(uses.length>=1&&uses.length<=2,p,'Expected one or two citation definitions');
            const seen=new Set<string>();
            const unique=(v:unknown)=>{const x=object(v,p),possible=x.state==='resolved'?[x.selected]:x.state==='unresolved'?array(x.candidates,p):[];need(possible.length===1,p,'Citation definition requires a unique identity candidate');return object(possible[0],p);};
            const author=unique(o.author),authorId=qualified(object(author.value,p).id,p);
            let authorAnchor:SourceSpan|undefined,authorDataset:VersionRef|undefined;
            each(uses,p,(v,p)=>{
                const k=one(object(v,p).kind,['author-definition','work-definition',...(d.version===INTERCHANGE_VERSION?['named-work-definition']:[])],p);
                need(!seen.has(k)&&!(k==='author-definition'&&(seen.has('work-definition')||seen.has('named-work-definition')))&&!(k!=='author-definition'&&(seen.has('work-definition')||seen.has('named-work-definition'))),p,'Duplicate or unordered citation definition');seen.add(k);
                const r=fields(v,p,'kind sourceEditionId catalogFile recordId documentId sourceFile originalFile originalSha256 paragraphIds printedPages definition dataset authorId status outcome evidenceSha256'+(k!=='author-definition'?' workId':''));
                one(r.status,['draft'],p);one(r.outcome,['candidate-retained'],p);referenceAddress(r,p);
                const named=k==='named-work-definition';
                const def=fields(r.definition,p+'.definition','notation description recordKind'+(named?' authorNotation sourceLabel authorSourceLabel authorHeadingId':'')),notation=str(def.notation,p),description=str(def.description,p);
                one(def.recordKind,[named?'latin-work-label':'greek-author-or-work'],p);
                const authorNotation=named?str(def.authorNotation,p):notation;
                if(named){const label=str(def.sourceLabel,p),heading=str(def.authorSourceLabel,p);str(def.authorHeadingId,p);need(label===notation||label.startsWith(notation+' ('),p,'Named work source label mismatch');need(heading===authorNotation||heading.startsWith(authorNotation+' ('),p,'Named work author heading mismatch');}need(description.trim().length>0&&description.length<=2048,p,'Invalid catalogue description');
                const dataset=version(r.dataset,p);need(refs.some(ref=>sameVersion(ref,dataset)),p,'Undeclared citation definition dataset');
                need(!authorDataset||sameVersion(authorDataset,dataset),p,'Citation definitions disagree on operational dataset');authorDataset=dataset;
                need(str(r.authorId,p)===authorId.localId,p,'Citation definition author mismatch');
                const anchors=(candidate:Obj,written=authorNotation)=>array(candidate.evidence,p).flatMap(e=>{const proof=object(e,p);if(proof.kind!=='reference'||!proof.authority||!proof.span||!sameVersion(version(proof.authority,p),dataset))return [];const a=span(proof.span,p,s);return sourceText(app,a)===written?[a]:[];});
                const sourceAnchors=anchors(author);need(sourceAnchors.length>0&&sourceAnchors.every(a=>sameSpan(a,sourceAnchors[0]!)),p,'Citation definition lacks matching author notation and authority');
                const anchor=sourceAnchors[0]!;
                need(!authorAnchor||sameSpan(authorAnchor,anchor),p,'Citation definitions disagree on author source span');authorAnchor=anchor;
                for(const locator of array(o.ranges,p))need(!overlap(anchor,rawSpan(object(locator,p).span,p)),p,'Citation definition cannot target a locator');
                for(const continuation of array(o.workContinuations??[],p))need(!overlap(anchor,rawSpan(object(continuation,p).span,p)),p,'Citation definition cannot target a continuation');
                if(named){
                    const written=array(o.workNotation??[],p);need(o.work!==undefined&&written.length===1,p,'Named work definition requires one explicit work notation');
                    const workSpan=span(written[0],p,s),work=unique(o.work),workId=qualified(work.value,p);
                    need(anchor.end<=workSpan.start&&sourceText(app,workSpan)===notation&&workId.kind==='bibliographic-work'&&workId.localId===str(r.workId,p)&&anchors(work,notation).some(a=>sameSpan(a,workSpan)),p,'Named work definition identity, notation or authority mismatch');
                    for(const locator of array(o.ranges,p))need(!overlap(workSpan,rawSpan(object(locator,p).span,p)),p,'Named work definition cannot target a locator');
                    for(const continuation of array(o.workContinuations??[],p))need(!overlap(workSpan,rawSpan(object(continuation,p).span,p)),p,'Named work definition cannot target a continuation');
                }else if(k==='work-definition'){
                    need(o.work!==undefined&&array(o.workNotation??[],p).length===0,p,'Work definition requires default citation context');
                    const work=unique(o.work),workId=qualified(work.value,p);
                    need(workId.kind==='bibliographic-work'&&workId.localId===str(r.workId,p)&&anchors(work).some(a=>sameSpan(a,anchor)),p,'Citation definition work identity or authority mismatch');
                }
            });
        });
    }
    function citation(v: unknown, p: string, outer: SourceSpan): SourceSpan {
        const o = fields(v, p, 'span author ranges', 'work workContinuations rangeEvidence workNotation qualifications extentNotation'+((((d.version===INTERCHANGE_VERSION||d.version==='0.11')||d.version==='0.10')||d.version==='0.9'||d.version==='0.8')||d.version==='0.7'?' referenceUses':'')), s = span(o.span, p + '.span', outer);
        interpretation(o.author, p + '.author', (v, p) => witness(v, p, true), s);
        opt(o, 'work', p, (v, p) => interpretation(v, p, (v, p) => { need(sameVersion(qualified(v, p).edition, edition), p, 'Foreign work identity'); }, s));
        ranges(o.ranges, p + '.ranges', s);
        opt(o, 'rangeEvidence', p, (v, p) => { str(v, p); });
        opt(o, 'workNotation', p, (v, p) => { listSpans(v, p, s); });
        opt(o, 'extentNotation', p, (v, p) => { span(v, p, s); });
        opt(o, 'qualifications', p, (v, p) => each(v, p, (v, p) => qualification(v, p, s)));
        opt(o, 'workContinuations', p, (v, p) => { const seen: SourceSpan[] = []; each(v, p, (v, p) => { const x = fields(v, p, 'span workNotation ranges qualifications authorScope'), c = span(x.span, p + '.span', s); need(!seen.some(z => overlap(z, c)), p, 'Overlapping work continuations'); seen.push(c); listSpans(x.workNotation, p + '.workNotation', c); ranges(x.ranges, p + '.ranges', c); each(x.qualifications, p + '.qualifications', (v, p) => qualification(v, p, c)); interpretation(x.authorScope, p + '.authorScope', (v, p) => witness(v, p, true), s); for (const q of array(o.ranges, p))
            need(!overlap(span(object(q, p).span, p, s), c), p, 'Continuation locator leaks into parent citation'); for (const q of array(o.workNotation ?? [], p))
            need(!overlap(span(q, p, s), c), p, 'Continuation work leaks into parent citation'); }); });
        citationUses(o,p,s);
        return s;
    }
    function compoundUse(x:Obj,p:string,versionLocal:boolean):void {
        opt(x,'compoundDefinition',p,(v,p)=>{
            const r=fields(v,p,'kind sourceEditionId catalogFile recordId documentId sourceFile originalFile originalSha256 paragraphIds printedPages definition status outcome evidenceSha256');
            one(r.kind,['compound-definition'],p);one(r.status,['draft'],p);one(r.outcome,['candidate-retained'],p);referenceAddress(r,p);
            const def=fields(r.definition,p+'.definition','notation rule meaning description recordKind',((d.version===INTERCHANGE_VERSION||d.version==='0.11')||d.version==='0.10')?'qualifiedParts':'');
            if(def.qualifiedParts!==undefined)need(def.qualifiedParts===true&&def.meaning==='conjunction'&&!versionLocal,p,'Invalid qualified compound scope');
            const notation=str(def.notation,p),description=str(def.description,p);str(def.rule,p);one(def.recordKind,['sign'],p);one(def.meaning,['conjunction','exclusion','version-exclusion'],p);
            need(notation.trim().length>0&&notation.length<=256&&description.trim().length>0&&description.length<=2048,p,'Invalid compound definition');
            need(versionLocal?matchesVersionDefinition(x as unknown as VersionExclusion,def as unknown as CompoundDefinition,app):matchesLinkedDefinition(x as unknown as LinkedAttestation,def as unknown as CompoundDefinition,app),p,'Compound definition lacks matching local relationship, identities or notation');
        });
    }
    const resolvedRemainders:RemainderEvidence[]=[];
    function evidence(o: Obj, p: string, outer: SourceSpan): SourceSpan[] { const found: SourceSpan[] = [];
        opt(o,'remainders',p,(v,p)=>each(v,p,(v,p)=>{
            const x=fields(v,p,'span meaning witnessSet',resolvedRemainderVersion?'scope':''),s=span(x.span,p+'.span',outer);need(s.start<s.end,p,'Empty remainder notation');meaning(x,'meaning',p,['remainder']);witnessSet(x.witnessSet,p+'.witnessSet');const set=object(x.witnessSet,p);
            if(set.state==='resolved'&&resolvedRemainderVersion){
                need(set.candidates===undefined,p,'Resolved remainder must not assert alternative complement sets');
                need(ctx.apparatusScope==='complete-units'&&profile.status!=='draft'&&ctx.passage!==undefined&&ctx.section!==undefined&&(ctx.mode==='api'&&ctx.association!=='inherited'||ctx.mode==='documents'&&ctx.association==='explicit')&&headerSpan,p,'Resolved remainder needs explicit passage/header context and non-draft profile');
                const proof=fields(x.scope,p+'.scope','kind entry header available excluded');one(proof.kind,['exclusive-substitution-unit'],p+'.scope.kind');span(proof.entry,p+'.scope.entry');need(sameSpan(rawSpan(proof.header,p+'.scope.header'),headerSpan),p,'Remainder header differs from context');
                const ids=(v:unknown,p:string)=>{const keys:string[]=[];each(v,p,(v,p)=>{witness(v,p,false);const w=object(v,p);need(w.kind!=='group',p,'Remainder sets require expanded physical identities');keys.push(idKey(qualified(w.id,p)));});need(keys.length>0&&new Set(keys).size===keys.length,p,'Empty or duplicate remainder proof set');return keys;};
                const available=ids(proof.available,p+'.scope.available'),excluded=ids(proof.excluded,p+'.scope.excluded');need(excluded.every(id=>available.includes(id)),p,'Excluded witness outside available set');
                const selected=object(set.selected,p+'.witnessSet.selected'),value=object(selected.value,p),remaining=array(value.members,p).map(m=>{const member=object(m,p);need(member.qualification===undefined,p,'Qualified remainder member');return member.witness;});
                const result=ids(remaining,p+'.witnessSet.selected.value.members');need(JSON.stringify(result)===JSON.stringify(available.filter(id=>!excluded.includes(id))),p,'Remainder differs from declared complement');
                const evs=array(selected.evidence,p).map(e=>object(e,p));need([proof.entry,proof.header,x.span].every(a=>evs.some(e=>e.kind==='rule'&&e.span&&sameSpan(rawSpan(e.span,p),rawSpan(a,p)))),p,'Missing remainder scope/header rule evidence');
                need(object(x.meaning,p).state==='resolved',p,'Unresolved remainder meaning');resolvedRemainders.push(x as unknown as RemainderEvidence);
            }else need(set.state==='unresolved'&&array(set.candidates,p).length===0&&x.scope===undefined,p,'Unresolved remainder must have no asserted members or scope');
            found.push(s);
        }));
         each(o.attestations, p + '.attestations', (v, p) => found.push(attestation(v, p, outer))); each(o.citations, p + '.citations', (v, p) => found.push(citation(v, p, outer))); opt(o, 'linkedAttestations', p, (v, p) => each(v, p, (v, p) => { const x = fields(v, p, 'span parts relation',(extended?'witnessSet':'')+((((d.version===INTERCHANGE_VERSION||d.version==='0.11')||d.version==='0.10')||d.version==='0.9')?' compoundDefinition':'')), s = span(x.span, p + '.span', outer); need(array(x.parts, p + '.parts').length >= 2, p, 'Linked expression requires multiple parts'); each(x.parts, p + '.parts', (v, p) => attestation(v, p, s)); meaning(x, 'relation', p); opt(x,'witnessSet',p,witnessSet); compoundUse(x,p,false); found.push(s); })); opt(o, 'versionExclusions', p, (v, p) => each(v, p, (v, p) => { const x = fields(v, p, 'span version member meaning memberIdentity',(((d.version===INTERCHANGE_VERSION||d.version==='0.11')||d.version==='0.10')||d.version==='0.9')?'compoundDefinition':''), s = span(x.span, p + '.span', outer), base = attestation(x.version, p + '.version', s), member = span(x.member, p + '.member', s); need(base.end <= member.start, p, 'Version and excluded member overlap or reversed'); meaning(x, 'meaning', p, ['exclusion']); interpretation(x.memberIdentity, p + '.memberIdentity', (v, p) => witness(v, p)); compoundUse(x,p,true); found.push(s); })); for (let i = 0; i < found.length; i++)
        for (let j = 0; j < i; j++)
            need(!overlap(found[i]!, found[j]!), p, 'Overlapping positive evidence or duplicate scope'); return found; }
    const readingIds = new Set<string>();
    function reading(v: unknown, p: string, outer: SourceSpan): SourceSpan {
        const o = fields(v, p, 'id span operation textSpans attestations citations notes contextualNotes subreadings', 'target versionExclusions nestedScope counterEvidence variantNotation transpositionOperands placement omissionCause agreements linkedAttestations'+(remainderVersion?' remainders':'')+((((d.version===INTERCHANGE_VERSION||d.version==='0.11')||d.version==='0.10')||d.version==='0.9'||d.version==='0.8')?' operationDefinition':'')), s = span(o.span, p + '.span', outer), id = qualified(o.id, p + '.id');
        need(id.kind === 'reading' && sameVersion(id.edition, edition) && !readingIds.has(idKey(id)), p + '.id', 'Invalid or duplicate reading identity');
        readingIds.add(idKey(id));
        meaning(o, 'operation', p, ['substitution', 'addition', 'omission', 'transposition', 'other']);
        const textSpans = listSpans(o.textSpans, p + '.textSpans', s);
        opt(o,'operationDefinition',p,(v,p)=>{
            const item=fields(v,p,'span referenceUse'),marker=span(item.span,p+'.span',s);
            const r=fields(item.referenceUse,p+'.referenceUse','kind sourceEditionId catalogFile recordId documentId sourceFile originalFile originalSha256 paragraphIds printedPages definition status outcome evidenceSha256');
            one(r.kind,['operation-definition'],p);one(r.status,['draft'],p);one(r.outcome,['candidate-retained'],p);referenceAddress(r,p);
            const def=fields(r.definition,p+'.definition','notation rule meaning description recordKind');
            const notation=str(def.notation,p),description=str(def.description,p);str(def.rule,p);one(def.recordKind,['sign','abbreviation'],p);
            need(description.trim().length>0&&description.length<=2048,p,'Invalid operation definition description');
            need(marker.start<marker.end&&sourceText(app,marker)===notation&&!textSpans.some(t=>overlap(t,marker)),p,'Operation definition requires exact non-variant marker');
            const op=object(o.operation,p);need(op.state==='resolved',p,'Operation definition requires established written operation');
            const selected=object(op.selected,p);need(def.meaning===selected.value,p,'Operation definition meaning mismatch');
            const first=object(array(selected.evidence,p)[0],p),anchor=span(first.span,p,s);
            need(first.kind==='rule'&&anchor.start===marker.start&&anchor.end>=marker.end,p,'Operation definition lacks written rule anchor');
        });
        let textEnd = s.start;
        for (const t of textSpans) {
            need(t.start >= textEnd && t.start < t.end, p + '.textSpans', 'Empty, overlapping or unordered variant notation');
            textEnd = t.end;
        }
        opt(o, 'target', p, (v, p) => interpretation(v, p, target));
        for (const [k, allowed] of [['nestedScope', undefined], ['placement', ['before', 'after']], ['omissionCause', ['homoioteleuton']]] as const)
            if (Object.hasOwn(o, k))
                meaning(o, k, p, allowed);
        opt(o, 'variantNotation', p, (v, p) => { const x = fields(v, p, 'spans expansion'); listSpans(x.spans, p + '.spans', s); meaning(x, 'expansion', p); });
        opt(o, 'transpositionOperands', p, (v, p) => { listSpans(v, p, s); });
        const positive = evidence(o, p, s), isolated: SourceSpan[] = [];
        need(!textSpans.some(t => positive.some(q => overlap(q, t))), p, 'Variant notation overlaps positive evidence');
        each(o.subreadings, p + '.subreadings', (v, p) => { const c = reading(v, p, s); need(!sameSpan(c, s), p, 'Nested reading must occupy a proper subspan'); isolated.push(c); });
        opt(o, 'counterEvidence', p, (v, p) => each(v, p, (v, p) => { const x = fields(v, p, 'span preceding meaning relation locatorNotation attestations citations', 'linkedAttestations versionExclusions'+(remainderVersion?' remainders':'')+(d.version===INTERCHANGE_VERSION?' editorialDefinitions':'')), c = span(x.span, p + '.span', s), prev = span(x.preceding, p + '.preceding', s); need(prev.end <= c.start && positive.some(q => sameSpan(q, prev)), p, 'Counter-evidence has no preceding local positive evidence'); meaning(x, 'meaning', p, ['lemma-support']); meaning(x, 'relation', p); listSpans(x.locatorNotation, p + '.locatorNotation', c); editorialUses(x,p,c,'counter'); evidence(x, p, c); isolated.push(c); }));
        for (let i = 0; i < isolated.length; i++) {
            need(!textSpans.some(t => overlap(t, isolated[i]!)), p, 'Variant notation overlaps nested/counter evidence');
            for (const q of positive)
                need(!overlap(isolated[i]!, q), p, 'Nested/counter-evidence leaks into positive evidence');
            for (let j = 0; j < i; j++)
                need(!overlap(isolated[i]!, isolated[j]!), p, 'Overlapping nested/counter scopes');
        }
        opt(o, 'agreements', p, (v, p) => each(v, p, (v, p) => { const x = fields(v, p, 'span targets meaning scope'), a = span(x.span, p + '.span', s); listSpans(x.targets, p + '.targets', a); meaning(x, 'meaning', p, ['agreement']); meaning(x, 'scope', p); need(!positive.some(q => overlap(q, a)), p, 'Agreement leaks into positive evidence'); }));
        each(o.notes, p + '.notes', (v, p) => { const n = fields(v, p, 'span', 'reference'); span(n.span, p + '.span', s); opt(n, 'reference', p, (v, p) => interpretation(v, p, passage)); });
        each(o.contextualNotes, p + '.contextualNotes', (v, p) => { const n = fields(v, p, 'span meaning', 'targetNotation reference'+(d.version===INTERCHANGE_VERSION?' editorialDefinitions':'')), a = span(n.span, p + '.span', s); meaning(n, 'meaning', p); editorialUses(n,p,a,'note'); opt(n, 'targetNotation', p, (v, p) => { span(v, p, a); }); opt(n, 'reference', p, (v, p) => interpretation(v, p, passage)); });
        return s;
    }
    const syntaxStatus = one(d.syntaxStatus, ['complete', 'partial'], '$.syntaxStatus'), semanticStatus = one(d.semanticStatus, ['complete', 'partial'], '$.semanticStatus');
    let end = 0;
    const ledger: {
        span: SourceSpan;
        status: string;
        recovery?: {
            span: SourceSpan;
            role: string;
            count: number;
        }[];
    }[] = [];
    each(d.fragments, '$.fragments', (v, p) => { const o = fields(v, p, 'span status candidateCount', 'recovery'), s = span(o.span, p + '.span', whole), status = one(o.status, ['matched', 'ambiguous', 'unmatched', 'incomplete', 'boundary', 'padding'], p + '.status'), count = integer(o.candidateCount, p + '.candidateCount'); need(s.start === end && s.end > s.start, p, 'Fragment ledger has a gap, overlap or empty fragment'); end = s.end; need(status === 'matched' ? count === 1 : status === 'ambiguous' ? count >= 2 : count === 0, p, 'Candidate count contradicts fragment status'); const f: {
        span: SourceSpan;
        status: string;
        recovery?: {
            span: SourceSpan;
            role: string;
            count: number;
        }[];
    } = { span: s, status }; opt(o, 'recovery', p, (v, p) => { need(status === 'unmatched', p, 'Only unmatched fragments permit recovery'); let end = s.start; const parts: NonNullable<typeof f.recovery> = []; each(v, p, (v, p) => { const x = fields(v, p, 'span role candidateCount'), a = span(x.span, p + '.span', s), role = one(x.role, ['head', 'reading', 'separator'], p + '.role'), count = integer(x.candidateCount, p + '.candidateCount'); need(a.start === end && a.end >= a.start, p, 'Recovery has a gap or overlap'); end = a.end; need(role !== 'separator' || count === 0, p, 'Separator cannot have candidates'); parts.push({ span: a, role, count }); }); need(end === s.end && parts.length >= 2 && parts[0]?.role === 'head' && parts.slice(1).every((x, i) => x.role === (i % 2 === 0 ? 'reading' : 'separator')) && parts.at(-1)?.role === 'reading', p, 'Invalid recovery partition'); f.recovery = parts; }); ledger.push(f); });
    need(end === app.text.length, '$.fragments', 'Ledger does not cover apparatus source');
    if (syntaxStatus === 'complete')
        need(ledger.every(f => ['matched', 'boundary', 'padding'].includes(f.status)), '$.syntaxStatus', 'Complete syntax includes unsupported fragments');
    const entrySpans: SourceSpan[] = [];
    each(d.entries, '$.entries', (v, p) => { const remainderStart=resolvedRemainders.length;const o = fields(v, p, 'span syntax readings unsupported lemma', 'lemmaEvidence'), s = span(o.span, p + '.span', whole), f = ledger.find(f => sameSpan(f.span, s)), status = one(o.syntax, ['matched', 'partial'], p + '.syntax'); need(f && (status === 'matched' ? f.status === 'matched' : f.status === 'unmatched' && f.recovery?.[0]?.count === 1), p, 'Entry not backed by unique matched syntax or recovered head'); need(!entrySpans.some(x => overlap(x, s)), p, 'Duplicate or overlapping entry'); entrySpans.push(s); opt(o, 'lemma', p, (v, p) => { const l = fields(v, p, 'notation span target',d.version===INTERCHANGE_VERSION?'editorialDefinitions':''); one(l.notation, ['explicit', 'implicit'], p + '.notation'); const notation = span(l.span, p + '.span', s); need(l.notation === 'implicit' ? notation.start === notation.end : notation.start < notation.end, p, 'Lemma notation contradicts its span'); interpretation(l.target, p + '.target', target); editorialUses(l,p,notation,'lemma-occurrence'); }); let lemmaEv: SourceSpan | undefined; opt(o, 'lemmaEvidence', p, (v, p) => { const x = fields(v, p, 'span attestations citations', 'linkedAttestations versionExclusions'+(remainderVersion?' remainders':'')); lemmaEv = span(x.span, p + '.span', s); evidence(x, p, lemmaEv); }); const rs: SourceSpan[] = []; each(o.readings, p + '.readings', (v, p) => { const r = reading(v, p, s); need(!rs.some(x => overlap(x, r)) && (!lemmaEv || !overlap(lemmaEv, r)), p, 'Reading overlaps another reading or lemma-side evidence'); rs.push(r); if (status === 'partial')
        need(f.recovery?.some(x => x.role === 'reading' && x.count === 1 && inside(r, x.span)), p, 'Recovered reading has no unique recovery part'); }); if (status === 'partial') {
        const recovered = f.recovery!.filter(x => x.role === 'reading' && x.count === 1);
        need(rs.length === recovered.length && recovered.every(x => rs.filter(r => inside(r, x.span)).length === 1), p, 'Recovered reading missing or duplicated');
    }
    else
        need(rs.length > 0, p, 'Matched entry contains no readings'); const unsupported = listSpans(o.unsupported, p + '.unsupported', s); const expected = f.recovery?.filter(x => x.role === 'reading' && x.count !== 1).map(x => x.span) ?? []; need(unsupported.length === expected.length && unsupported.every((x, i) => sameSpan(x, expected[i]!)), p, 'Unsupported spans disagree with recovery ledger');
        const resolved=resolvedRemainders.slice(remainderStart);if(resolved.length){
            const eligible=scopedRemainder(o as unknown as SemanticEntry,app);need(resolved.length===1&&eligible&&eligible.reading.remainders?.[0]===resolved[0]&&sameSpan(resolved[0]!.scope!.entry,s),p,'Resolved remainder outside its exclusive variation unit');
            const claimed=new Set(resolved[0]!.scope!.excluded.map(w=>idKey(w.id))),prior=new Set<string>();
            for(const e of eligible.explicit){const local=new Set<string>();for(const a of e.attestations){need(a.witness.state==='resolved',p,'Unresolved explicit identity in remainder scope');if(a.witness.selected.value.kind==='group'){need(a.witnessSet?.state==='resolved',p,'Unresolved explicit group in remainder scope');for(const m of a.witnessSet.selected.value.members){need(m.qualification===undefined,p,'Qualified group member in remainder scope');local.add(idKey(m.witness.id));}}else local.add(idKey(a.witness.selected.value.id));}
                for(const l of e.linkedAttestations??[]){need(l.witnessSet?.state==='resolved'&&l.relation.state==='resolved',p,'Unresolved linked set in remainder scope');for(const m of l.witnessSet.selected.value.members){need(m.qualification===undefined,p,'Qualified linked member in remainder scope');local.add(idKey(m.witness.id));}}
                need(local.size>0&&[...local].every(id=>!prior.has(id)&&claimed.has(id)),p,'Conflicting or missing explicit remainder evidence');for(const id of local)prior.add(id);
            }need(prior.size===claimed.size,p,'Subtracted set differs from explicit evidence');
        }
    });
    each(d.diagnostics, '$.diagnostics', (v, p) => { const o = fields(v, p, 'code severity message', 'span evidence byteOffset utf16Offset'); str(o.code, p + '.code'); need(one(o.severity, ['info', 'warning', 'error'], p + '.severity') !== 'error', p, 'Error diagnostic blocks interchange'); str(o.message, p + '.message'); opt(o, 'span', p, (v, p) => { span(v, p); }); opt(o, 'evidence', p, (v, p) => each(v, p, ev)); for (const k of ['byteOffset', 'utf16Offset'])
        opt(o, k, p, (v, p) => { integer(v, p); }); });
    if (semanticStatus === 'complete')
        need(syntaxStatus === 'complete' && counts.unresolved === 0 && counts.ambiguous === 0 && array(d.diagnostics, '$.diagnostics').length === 0 && entrySpans.length > 0 && ledger.filter(f => f.status === 'matched').length === entrySpans.length, '$.semanticStatus', 'Complete interpretation has unresolved or unprojected content');
    return { status: 'valid', interpretations: counts };
}
/** Validate the actual run before projecting it. Reference snapshots remain in diagnostic export. */
export function createInterchange(run: SemanticWorkbenchResult, inputProfile: unknown, datasets: readonly unknown[], context: DiagnosticContext, evidenceBindings?: EvidenceBindings): InterchangeResult {
    try {
        need(run.syntax.status !== 'failed' && run.syntax.apparatus.status !== 'failed' && run.syntax.mainTokens.status !== 'failed', '$.run.syntax', 'Failed syntax run is diagnostic-only');
        need(run.semantics.status === 'complete' || run.semantics.status === 'partial', '$.run.semantics', 'Failed or unconfigured semantics are diagnostic-only');
        const checked = validateSyntaxProfile(inputProfile);
        need(checked.status === 'complete', '$.profile', 'Invalid syntax profile');
        const p = checked.profile, c = readSemanticRules(p.semantics, p);
        need(c && c.version === run.semantics.ruleVersion, '$.profile', 'Semantic profile version mismatch');
        need(context.section === undefined || c.sections.includes(context.section), '$.context.section', 'Semantic rules do not cover the claimed section');
        const completePassage=run.semantics.completeMainTextPassage;
        if(completePassage)need(context.passage&&sameVersion(context.passage.edition,completePassage.edition)&&context.passage.work===completePassage.work&&context.passage.chapter===completePassage.chapter&&context.passage.verse===completePassage.verse&&(context.mode!=='documents'||context.association==='explicit'),'$.context.passage','Complete main-text passage scope disagrees with export context');
        need((run.semantics.completeApparatusUnits===true)===(context.apparatusScope==='complete-units'),'$.context.apparatusScope','Apparatus scope differs from original invocation');
        need(sameVersion(p, run.syntax.mainTokens.profile) && run.syntax.apparatus.profile && sameVersion(p, run.syntax.apparatus.profile), '$.profile', 'Syntax profile version mismatch');
        need(JSON.stringify(run.diagnostics) === JSON.stringify([...run.syntax.diagnostics, ...run.semantics.diagnostics]), '$.run.diagnostics', 'Run diagnostics disagree with stage diagnostics');
        const main = run.syntax.mainText, app = run.syntax.apparatus.source;
        need(sameVersion(p.edition, main.id.edition) && sameVersion(p.edition, app.id.edition), '$.sources', 'Profile edition mismatch');
        const declarations = readReferenceDeclarations(p.references ?? []), refs = datasets.map(d => validateReferenceDataset(d, p.edition, declarations));
        need(refs.length === run.semantics.references.length && refs.every((r, i) => sameVersion(r, run.semantics.references[i]!)), '$.references', 'Run/reference snapshots disagree');
        for (const [doc, tokens] of [[main, run.syntax.mainTokens.tokens], [app, run.syntax.apparatus.tokens]] as const) {
            let end = 0;
            const ids = new Set<string>();
            for (const t of tokens) {
                need(t.span.start === end && t.span.end > t.span.start && sourceText(doc, t.span) === t.raw, '$.run.tokens', 'Token stream is not a lossless source partition');
                need(!ids.has(idKey(t.id)) && t.id.kind === 'token' && sameVersion(t.id.edition, doc.id.edition), '$.run.tokens', 'Invalid or duplicate token identity');
                ids.add(idKey(t.id));
                end = t.span.end;
            }
            need(end === doc.text.length, '$.run.tokens', 'Token stream does not cover source');
        }
        const ts = run.syntax.apparatus.tokens, tokenMap = new Map(ts.map(t => [idKey(t.id), t])), ruleMap = new Map(p.grammar.rules.map(r => [r.name, r.alternatives]));
        let inspected = 0;
        function tree(node: SyntaxNode, expectedRule: string, outer: SourceSpan, depth = 0): void {
            need(++inspected <= DEFAULT_PARSE_LIMITS.maxSteps && depth <= DEFAULT_PARSE_LIMITS.maxDepth, '$.run.fragments', 'Syntax validation exceeds supported tree bounds');
            need(node.rule === expectedRule && inside(node.span, outer), '$.run.fragments', 'Syntax node rule or span mismatch');
            sourceText(app, node.span);
            const alternatives = ruleMap.get(node.rule);
            need(alternatives && alternatives.some(alt => alt.length === node.children.length && alt.every((sym, i) => { const item = node.children[i]!; if (sym.kind === 'rule')
                return item.kind === 'node' && item.node.rule === sym.name; if (item.kind !== 'token')
                return false; const t = tokenMap.get(idKey(item.token)); return !!t && sameSpan(t.span, item.span) && t.kind === sym.tokenKind && (sym.ruleId === undefined || sym.ruleId === t.ruleId) && (sym.literal === undefined || sym.literal === t.raw) && (sym.literals === undefined || sym.literals.includes(t.raw)); })), '$.run.fragments', 'Syntax tree is not a configured grammar production');
            let position = node.span.start;
            for (const item of node.children) {
                const s = item.kind === 'node' ? item.node.span : item.span;
                need(s.start === position && inside(s, node.span), '$.run.fragments', 'Syntax child spans do not partition node');
                if (item.kind === 'node')
                    tree(item.node, item.node.rule, node.span, depth + 1);
                position = s.end;
            }
            need(position === node.span.end, '$.run.fragments', 'Syntax children omit source');
        }
        let next = 0;
        for (const f of run.syntax.apparatus.fragments) {
            need(f.tokenStart === next && Number.isSafeInteger(f.tokenEnd) && f.tokenEnd > next && f.tokenEnd <= ts.length && sameSpan(f.span, makeSpan(app, ts[next]!.span.start, ts[f.tokenEnd - 1]!.span.end)), '$.run.fragments', 'Fragment/token coordinates disagree');
            next = f.tokenEnd;
            for (const root of f.candidates) {
                need(sameSpan(root.span, f.span), '$.run.fragments', 'Candidate does not span fragment');
                tree(root, p.grammar.start, f.span);
            }
            for (const part of f.recovery ?? [])
                for (const root of part.candidates) {
                    const rule = part.role === 'head' ? p.grammar.recovery?.headRule : part.role === 'reading' ? p.grammar.recovery?.readingRule : undefined;
                    need(rule, '$.run.fragments', 'Recovery candidate without configured role');
                    tree(root, rule, part.span);
                }
        }
        need(next === ts.length, '$.run.fragments', 'Fragment ledger misses tokens');
        // Verify that semantic reading spans correspond to actual unique syntax nodes,
        // rather than merely falling somewhere inside the excerpt.
        const nodes = (n: SyntaxNode, rule: string, stop: ReadonlySet<string> = new Set()): SyntaxNode[] => n.rule === rule ? [n] : n.children.flatMap(x => x.kind === 'node' && !stop.has(x.node.rule) ? nodes(x.node, rule, stop) : []);
        function matchReadings(readings: readonly SemanticEntry['readings'][number][], expected: readonly SyntaxNode[]): void {
            need(readings.length === expected.length && readings.every((r, i) => sameSpan(r.span, expected[i]!.span)), '$.entries', 'Semantic reading spans do not match unique syntax nodes');
            for (const [i, r] of readings.entries()) {
                const n = expected[i]!;
                const cfg = c!.nestedReading;
                const nested = cfg ? nodes(n, cfg.blockRule, new Set([...(c!.counterEvidence?.clauses ?? []), ...(c!.scopedNoteRules ?? [])])).flatMap(b => nodes(b, cfg.readingRule, new Set([cfg.blockRule, ...(c!.counterEvidence?.clauses ?? []), ...(c!.scopedNoteRules ?? [])]))) : [];
                matchReadings(r.subreadings, nested);
            }
        }
        for (const e of run.semantics.entries) {
            const f = run.syntax.apparatus.fragments.find(f => sameSpan(f.span, e.span));
            need(f, '$.entries', 'Semantic entry lacks source fragment');
            const head = f.status === 'matched' && f.candidates.length === 1 ? f.candidates[0] : f.recovery?.find(r => r.role === 'head' && r.candidates.length === 1)?.candidates[0];
            need(head, '$.entries', 'Semantic entry lacks unique syntax');
            const implicit = c.lemmaForms && f.status === 'matched' ? nodes(head, c.lemmaForms.implicitReadingRule) : [], omissions = c.lemmaForms && f.status === 'matched' ? nodes(head, c.lemmaForms.standaloneOmissionRule) : [], arcs = c.arcOmission && f.status === 'matched' ? nodes(head, c.arcOmission.entryRule) : [], transpositions = c.transposition && f.status === 'matched' ? nodes(head, c.transposition.entryRule) : [];
            const special = [implicit, arcs, transpositions].find(x => x.length === 1), expected = special ?? (omissions.length === 1 ? omissions : f.status === 'matched' ? nodes(head, c.readingRule) : f.recovery?.filter(r => r.role === 'reading' && r.candidates.length === 1).map(r => r.candidates[0]!) ?? []);
            matchReadings(e.readings, expected);
            const lemmas = arcs.length === 1 ? nodes(arcs[0]!, c.arcOmission!.lemmaRule) : transpositions.length === 1 ? nodes(transpositions[0]!, c.transposition!.targetRule) : nodes(head, c.lemmaRule);
            need(e.lemma && (implicit.length === 1 ? e.lemma.notation === 'implicit' && sameSpan(e.lemma.span, makeSpan(app, implicit[0]!.span.start, implicit[0]!.span.start)) : e.lemma.notation === 'explicit' && lemmas.length === 1 && sameSpan(e.lemma.span, lemmas[0]!.span)), '$.entries', 'Semantic lemma span does not match syntax');
        }
        const replayRequired=!!(c.witnessSets||c.remainder||run.semantics.qualificationEvidence==='bound'||run.semantics.manuscriptEvidence==='bound'||run.semantics.versionEvidence==='bound'||run.semantics.citationEvidence==='bound'||run.semantics.operationEvidence==='bound'||run.semantics.compoundEvidence==='bound'||run.semantics.editorialEvidence==='bound'||evidenceBindings?.entries.some(b=>b.qualificationDefinition||b.manuscriptProvenance||b.versionProvenance||b.citationProvenance||b.operationProvenance||b.compoundProvenance||b.editorialProvenance));
        if(replayRequired){
            // Re-evaluate the exact invocation before exporting set/availability or bound qualification evidence.
            // This also checks that link parts and qualifications have not been fabricated or moved across scopes.
            const at=context.association==='explicit'||context.mode==='api'?context.passage:undefined;
            const header=run.semantics.kopfleiste?.input;
            if(header)need(at&&context.kopfleiste&&JSON.stringify(header)===JSON.stringify(context.kopfleiste)&&validKopfleisteInput(header,app),'$.context.kopfleiste','Header evidence differs from the original invocation');
            const expected=runSemanticWorkbench(main,app,inputProfile,datasets,at,run.semantics.witnessSetLimits,context.section,completePassage?'complete-passage':undefined,header,run.semantics.completeApparatusUnits?'complete-units':undefined,evidenceBindings);
            need(expected.semantics.status===run.semantics.status&&expected.semantics.qualificationEvidence===run.semantics.qualificationEvidence&&expected.semantics.manuscriptEvidence===run.semantics.manuscriptEvidence&&expected.semantics.versionEvidence===run.semantics.versionEvidence&&expected.semantics.citationEvidence===run.semantics.citationEvidence&&expected.semantics.operationEvidence===run.semantics.operationEvidence&&expected.semantics.compoundEvidence===run.semantics.compoundEvidence&&expected.semantics.editorialEvidence===run.semantics.editorialEvidence,'$.entries','Semantic evidence invocation mode differs');
            need(JSON.stringify(expected.semantics.entries)===JSON.stringify(run.semantics.entries)&&JSON.stringify(expected.semantics.kopfleiste)===JSON.stringify(run.semantics.kopfleiste),'$.entries','Semantic evidence differs from scoped parser/reference interpretation');
        }
        const document: InterchangeDocument = { format: 'astags-interchange', version: INTERCHANGE_VERSION, coordinateUnit: 'UTF-16 code units; zero-based, half-open', engine: ENGINE_VERSION, profile: { id: p.id, version: p.version, status: p.status, semanticVersion: c.version }, references: run.semantics.references, context, sources: [main, app], syntaxStatus: run.syntax.status, semanticStatus: run.semantics.status, fragments: run.syntax.apparatus.fragments.map(f => ({ span: f.span, status: f.status, candidateCount: f.candidates.length, ...(f.recovery ? { recovery: f.recovery.map(r => ({ span: r.span, role: r.role, candidateCount: r.candidates.length })) } : {}) })), entries: run.semantics.entries.map(e => { need(e.lemma, '$.entries', 'Semantic entry lacks lemma'); return { ...e, lemma: e.lemma }; }), diagnostics: run.diagnostics };
        // JSON round trip strips undefined optional fields (the diagnostic context may include them).
        const json = JSON.stringify(document, null, 2) + '\n', snapshot = JSON.parse(json) as InterchangeDocument, validation = validateInterchange(snapshot);
        if (validation.status === 'invalid')
            return validation;
        // A selected witness/author must actually be supported by an applicable non-draft assertion.
        const at = context.association === 'explicit' || context.mode === 'api' ? context.passage : undefined;
        const referenceContext:ReferenceContext={datasets:refs,declarations,profileStatus:p.status,passage:at};
        const citationNodes=new Map<string,SyntaxNode>();
        for(const f of run.syntax.apparatus.fragments){
            const roots=f.status==='matched'&&f.candidates.length===1?f.candidates:f.recovery?.flatMap(r=>r.candidates.length===1?r.candidates:[])??[];
            for(const root of roots)for(const n of [c.citation.rule,...(c.citation.additionalCitationRules??[])].flatMap(rule=>nodes(root,rule)))citationNodes.set(`${n.span.start}:${n.span.end}`,n);
        }
        function checkIdentities(v: unknown, pth: string): void {
            if (!v || typeof v !== 'object') return;
            if (Array.isArray(v)) {v.forEach((x,i)=>checkIdentities(x,`${pth}[${i}]`));return;}
            const o=v as Obj;
            function checkCandidate(candidateValue:unknown,selected:boolean,path:string):void {
                const candidate=object(candidateValue,path),val=candidate.value;
                if(!val||typeof val!=='object'||Array.isArray(val)||!Object.hasOwn(val,'id')||!Object.hasOwn(val,'kind'))return;
                const w=object(val,path+'.value'),id=qualified(w.id,path),evidence=array(candidate.evidence,path);
                need(evidence.length>0&&evidence.some(e=>{
                    const x=object(e,path);
                    if(x.kind!=='reference'||!x.authority||!x.span)return false;
                    const s=rawSpan(x.span,path);
                    if(idKey(s.source)!==idKey(app.id))return false;
                    const resolved=resolveReferenceIdentity(sourceText(app,s),s,w.kind==='patristic-source'?'author':'witness',referenceContext);
                    const candidates=resolved.state==='resolved'?[resolved.selected]:resolved.candidates;
                    return (!selected||resolved.state==='resolved')&&candidates.some(c=>idKey(c.value.id)===idKey(id)&&JSON.stringify(c)===JSON.stringify(candidate));
                }),path,selected?'Selected identity lacks unique applicable non-draft reference assertion':'Identity candidate lacks matching reference assertion');
            }
            if(!replayRequired)need(o.operationDefinition===undefined&&o.compoundDefinition===undefined&&o.editorialDefinitions===undefined,pth,'Operation definition requires bound invocation replay');
            // Work and locator assertions must match the actual uniquely parsed citation, not only the serialized fields.
            if(o.author&&Array.isArray(o.ranges)&&o.span){
                if(!replayRequired)need(o.referenceUses===undefined,pth,'Citation reference use requires bound invocation replay');
                const s=rawSpan(o.span,pth),node=citationNodes.get(`${s.start}:${s.end}`),cfg=c!.citation;
                need(node,pth,'Citation lacks unique syntax');
                const author=o.author as Interpretation<WitnessRef>;
                const roles=[cfg.authorRule,cfg.singleAuthorRule,cfg.continuedAuthorRule,cfg.continuedSingleAuthorRule,...(cfg.additionalAuthorRules??[])].filter((r):r is string=>r!==undefined);
                const authors=roles.flatMap(role=>citationLocalNodes(node,role,cfg));
                if(authors.length===1){const a=authors[0]!.span;need(JSON.stringify(author)===JSON.stringify(resolveReferenceIdentity(sourceText(app,a),a,'author',referenceContext)),pth,'Citation author differs from scoped reference interpretation');}
                else need(author.state==='unresolved'&&!author.candidates.length,pth,'Citation author not uniquely established in syntax');
                const workSpans=(cfg.workRules??[]).flatMap(role=>citationLocalNodes(node,role,cfg)).map(n=>n.span).sort((a,b)=>a.start-b.start);
                const workSpan=workSpans.length===1?workSpans[0]:undefined;
                need(JSON.stringify(o.workNotation??[])===JSON.stringify(workSpans),pth,'Work notation differs from syntax');
                const workResult=authors.length===1&&(workSpan||!workSpans.length)?resolveCitationWork(author,workSpan?sourceText(app,workSpan):undefined,workSpan??authors[0]!.span,referenceContext):undefined;
                const expected=workResult?.work;
                const present=workSpans.length>0||expected?.state==='resolved'||!!expected?.candidates?.length;
                need(!!o.work===present,pth,'Work projection missing or unsupported');
                if(o.work&&expected)need(JSON.stringify(o.work)===JSON.stringify(expected),pth+'.work','Work identity lacks applicable author-specific assertion');
                else if(o.work){const w=object(o.work,pth);need(w.state==='unresolved'&&!array(w.candidates,pth).length,pth,'Unsupported work interpretation');}
                const units=citationRangeUnits(workResult,workSpans.length>0,author,authors.length===1?sourceText(app,authors[0]!.span):'',cfg);
                need(o.rangeEvidence===units?.source&&JSON.stringify(o.ranges)===JSON.stringify(citationRanges(node,app,cfg,(o.qualifications??[]) as readonly Qualification[],units)),pth,'Citation locator mapping differs from applicable convention');
                const continuations=(cfg.workContinuationRules??[]).flatMap(role=>nodes(node,role)).sort((a,b)=>a.span.start-b.span.start);
                const exported=array(o.workContinuations??[],pth);need(exported.length===continuations.length,pth,'Missing work continuation');
                for(const [i,n] of continuations.entries()){const x=object(exported[i],pth);need(sameSpan(rawSpan(x.span,pth),n.span)&&JSON.stringify(x.ranges)===JSON.stringify(citationRanges(n,app,cfg,x.qualifications as readonly Qualification[])),pth,'Continuation locators differ from syntax or lack reviewed convention');}
            }
            if(!replayRequired&&o.witness&&o.span)need(o.referenceUse===undefined&&o.manuscriptClassification===undefined&&o.versionDefinition===undefined,pth,'Manuscript reference use requires bound invocation replay');
            if(!replayRequired&&o.meaning&&o.span&&pth.includes('.qualifications[')){
                need(o.referenceUse===undefined,pth,'Reference use requires bound invocation replay');
                const s=rawSpan(o.span,pth),expected=resolveQualificationMeaning(sourceText(app,s),s,c!.qualificationMeanings,p.status);
                need(JSON.stringify(o.meaning)===JSON.stringify(expected),pth,'Qualification meaning lacks matching mapping/review evidence');
            }
            if(o.state==='resolved')checkCandidate(o.selected,true,pth+'.selected');
            if(['resolved','ambiguous','unresolved'].includes(String(o.state))&&Array.isArray(o.candidates))o.candidates.forEach((x,i)=>checkCandidate(x,false,`${pth}.candidates[${i}]`));
            for(const [k,x] of Object.entries(o))checkIdentities(x,`${pth}.${k}`);
        }
        checkIdentities(snapshot.entries, '$.entries');
        return { status: 'valid', document: snapshot, validation, json };
    }
    catch (e) {
        return rejected(e);
    }
}
