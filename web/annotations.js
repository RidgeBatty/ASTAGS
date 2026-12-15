// Presentation only: roles are projections of the semantic model or bound syntax, never a second parser.
import {projectStructuralRoles} from '../dist/core/structural-roles.js';
export const roles = {
  lemma:'Lemma', variant:'Variant', witness:'Witness notation', citation:'Citation',
  operator:'Operator', qualification:'Qualification', note:'Note / reference',
  relation:'Evidence relationship', notation:'Structural notation', lexical:'Recognized sign', unsupported:'Uninterpreted source'
};
const key = id => JSON.stringify([id.edition.id,id.edition.version,id.kind,id.localId]);
function valid(doc,span){
  const boundary=n=>Number.isSafeInteger(n)&&n>=0&&n<=doc.text.length&&!(n>0&&n<doc.text.length&&/[\uD800-\uDBFF]/.test(doc.text[n-1])&&/[\uDC00-\uDFFF]/.test(doc.text[n]));
  return span?.source&&key(span.source)===key(doc.id)&&boundary(span.start)&&boundary(span.end)&&span.start<span.end;
}
const priority = {notation:0,lexical:1,unsupported:0,relation:1,operator:2,lemma:3,variant:4,witness:5,citation:6,note:7,qualification:8};
// Split at every annotation boundary. Overlapping roles remain selectable, without
// nesting interactive elements or duplicating source. Whitespace and punctuation survive.
export function partition(doc,annotations){
  const starts=new Map(),ends=new Map(),points=new Set([0,doc.text.length]);
  for(const a of annotations){if(!valid(doc,a.span))continue;const {start,end}=a.span;points.add(start);points.add(end);if(!starts.has(start))starts.set(start,[]);if(!ends.has(end))ends.set(end,[]);starts.get(start).push(a);ends.get(end).push(a);}
  const boundaries=[...points].sort((a,b)=>a-b),active=new Set(),parts=[];
  for(let i=0;i<boundaries.length-1;i++){const start=boundaries[i],end=boundaries[i+1];for(const a of ends.get(start)??[])active.delete(a);for(const a of starts.get(start)??[])active.add(a);const tags=[...active].sort((a,b)=>(a.span.end-a.span.start)-(b.span.end-b.span.start)||priority[b.role]-priority[a.role]||a.id-b.id);parts.push({text:doc.text.slice(start,end),tags});}
  return parts;
}
// This projection uses the actual token and the same validated profile used by
// the parser. A literal sign is not evidence of its grammatical role. In
// particular, do not infer a note, operator or witness from the written glyph.
const signKinds=new Set(['symbol','dash','prime-like']);
const punctuationKinds=new Set(['punctuation','separator']);
function lexicalSignDetails(parse,profile,annotations){
  if(!profile||!parse.profile||profile.id!==parse.profile.id||profile.version!==parse.profile.version||
    profile.edition.id!==parse.source.id.edition.id||profile.edition.version!==parse.source.id.edition.version)return [];
  const rules=new Map(profile.lexicalRules.filter(r=>r.match.kind==='literal').map(r=>[r.id,r]));
  const established=annotations.filter(a=>a.role!=='unsupported');
  const observations=[];
  // Fragments cover the original tokens, including separators. Only inspect
  // ordinary fragments; never reinterpret an accepted framing boundary.
  for(const f of parse.fragments){
    if(f.status==='boundary'||f.status==='padding')continue;
    for(let i=f.tokenStart;i<f.tokenEnd;i++){
      const token=parse.tokens[i],rule=rules.get(token?.ruleId);
      if(!rule||rule.tokenKind!==token.kind||rule.match.value!==token.raw||
        !(signKinds.has(token.kind)||(f.status!=='matched'&&punctuationKinds.has(token.kind))))continue;
      if(established.some(a=>a.span.start<token.span.end&&token.span.start<a.span.end))continue;
      const name=rule.id.replaceAll('-',' '),label=name.charAt(0).toUpperCase()+name.slice(1);
      const details=[{label:'Recognized sign',text:`${label} (lexical rule) · ${Array.from(token.raw,c=>'U+'+c.codePointAt(0).toString(16).toUpperCase().padStart(4,'0')).join(' ')}`},
        {label:'Interpretation status',text:'Lexical recognition only. Its meaning, attachment and scope in this passage are not established.'}];
      // A profile may document possible readings of a sign. These are lexical
      // possibilities, not contextual candidates selected by the parser.
      for(const note of profile.semantics?.noteMeanings??[])if(note.notation===token.raw){
        details.push({label:'Possible meanings (edition profile)',text:note.meanings.map(m=>m.charAt(0).toUpperCase()+m.slice(1).replaceAll('-',' ')).join(' / ')},
          {label:'Profile reference (not contextual evidence)',text:note.source});
      }
      details.push({label:'Lexical rule',text:`${rule.id} · ${token.kind}`},{label:'Edition profile',text:`${profile.id} ${profile.version}`});
      observations.push({span:token.span,details});
    }
  }
  return observations;
}
// Shared grammar-to-display projection; never resolves semantic identities.
export function grammarRoleMap(semanticRules){
  const grammarRoles=new Map();
  const map=(role,...rules)=>{for(const r of rules.flat())if(typeof r==='string')grammarRoles.set(r,role);};
  const c=semanticRules;
  if(c){
    map('lemma',c.lemmaRule,c.arcOmission?.lemmaRule,c.transposition?.targetRule);
    map('variant',c.variantRule,c.foreignVariantRule,c.variantNotationRules??[]);
    map('witness',c.witnessRules??[],c.versionExclusion?.baseRule,c.versionExclusion?.memberRule);
    map('citation',c.citation?.rule,c.citation?.workContinuationRules??[]);
    map('qualification',c.qualificationRule,c.citation?.qualificationRule,c.citation?.additionalQualificationRules??[]);
    map('operator',(c.operations??[]).map(o=>o.rule));
    map('note',c.noteRule,(c.structuredNotes??[]).map(n=>n.rule));
    map('relation',c.linkedWitnessRule,c.agreement?.rule,c.remainder?.rule,c.versionExclusion?.rule,c.counterEvidence?.clauses??[]);
  }
  return grammarRoles;
}
export function collectAnnotations(result,semanticRules,structuralRoles,lexicalProfile){
  const app=result.syntax.apparatus.source,main=result.syntax.mainText,apparatus=[],mainText=[];let serial=0;
  function add(doc,output,span,role,entry,details=[],reading,extra={}){if(!valid(doc,span))return;output.push({id:++serial,span,role,entry,details,reading,...extra});}
  const a=(span,role,entry,details,reading,extra)=>add(app,apparatus,span,role,entry,details,reading,extra);
  const state=(label,value)=>({label,value});
  function editorial(owner,role,entry,details,reading){for(const x of owner.editorialDefinitions??[])a(x.span,role,entry,details,reading,{referenceUse:x.referenceUse});}
  function quals(list,entry,reading){for(const q of list??[])a(q.span,'qualification',entry,[state('Meaning',q.meaning)],reading,q.referenceUse?{referenceUse:q.referenceUse}:undefined);}
  function attestation(w,entry,reading){a(w.span,'witness',entry,[state('Identity',w.witness),state('Manuscript classification',w.manuscriptClassification),state('Passage availability',w.availability),state('Membership (not attestation)',w.witnessSet),state('Expansion',w.expansion)],reading,w.referenceUse||w.versionDefinition?{referenceUse:w.referenceUse??w.versionDefinition}:undefined);quals(w.qualifications,entry,reading);for(const x of w.exclusions??[])attestation(x,entry,reading);}
  function evidence(ev,entry,reading){
    for(const x of ev.remainders??[])a(x.span,'relation',entry,[state('Remainder attestation',x.meaning),state('Remaining witnesses',x.witnessSet),...(x.scope?[{label:'Calculation scope',text:`Exclusive variation unit: ${x.scope.available.length} available − ${x.scope.excluded.length} explicit`},{label:'Subtracted witnesses',text:x.scope.excluded.map(w=>w.id.localId).join(', ')}]:[])],reading);
    for(const w of ev.attestations??[])attestation(w,entry,reading);
    for(const link of ev.linkedAttestations??[]){a(link.span,'relation',entry,[state('Linked relationship',link.relation),state('Membership (not attestation)',link.witnessSet)],reading,link.compoundDefinition?{referenceUse:link.compoundDefinition}:undefined);for(const w of link.parts)attestation(w,entry,reading);}
    for(const x of ev.versionExclusions??[]){a(x.span,'relation',entry,[state('Exclusion meaning',x.meaning)],reading,x.compoundDefinition?{referenceUse:x.compoundDefinition}:undefined);attestation(x.version,entry,reading);a(x.member,'witness',entry,[state('Excluded member identity',x.memberIdentity)],reading);}
    for(const c of ev.citations??[]){a(c.span,'citation',entry,[state('Author identity',c.author),state('Work / edition',c.work),{label:'Locator notation',text:c.ranges.map(r=>`${r.value} (${r.unit==='other'?'unit unverified':r.unit})`).join(' · ')},{label:'Locator evidence',text:c.rangeEvidence}],reading,c.referenceUses?.some(u=>u.kind!=='named-work-definition')?{referenceUses:c.referenceUses.some(u=>u.kind==='named-work-definition')?c.referenceUses.filter(u=>u.kind!=='named-work-definition'):c.referenceUses}:undefined);for(const use of c.referenceUses??[])if(use.kind==='named-work-definition'&&c.workNotation?.length===1)a(c.workNotation[0],'citation',entry,[state('Work / edition',c.work),state('Author identity',c.author)],reading,{referenceUse:use});quals(c.qualifications,entry,reading);for(const x of c.workContinuations??[]){a(x.span,'citation',entry,[state('Inherited author scope',x.authorScope),{label:'Locator notation',text:x.ranges.map(r=>r.value).join(' · ')}],reading);quals(x.qualifications,entry,reading);}}
  }
  function read(r,entry){
    const details=[state('Operation',r.operation),state('Operation target',r.target),state('Variant expansion',r.variantNotation?.expansion),state('Attachment scope',r.nestedScope),state('Placement',r.placement),state('Omission cause',r.omissionCause)];
    for(const s of r.textSpans)a(s,'variant',entry,details,r);
    // Operation evidence may point at a variant rather than a written operator.
    // Only show a separate operator when its rule evidence is inside the reading
    // and does not overlap a written variant. The explicit arc can be nested in a lemma.
    const overlaps=(x,y)=>x.start<y.end&&y.start<x.end;
    const operationEvidence=r.operation.selected?.evidence??[];
    const first=operationEvidence[0],written=first?.span;
    // An explicitly written local clause may carry an additional contained source
    // operand. It is not a replacement variant or an aligned main-text segment.
    const operands=operationEvidence.slice(1);
    const localOperand=r.target?.state==='unresolved'&&!!written&&operands.length>0&&operands.every(e=>e.kind==='source'&&valid(app,e.span)&&e.span.start>=written.start&&e.span.end<=written.end);
    const operatorDetails=[...details,...(localOperand?[{label:'Written operand (not aligned)',text:operands.map(e=>app.text.slice(e.span.start,e.span.end)).join(' · ')}]:[])];
    if(first?.kind==='rule'&&valid(app,written)&&written.start>=r.span.start&&written.end<=r.span.end&&!r.textSpans.some(v=>overlaps(v,written))&&(operationEvidence.length===1||localOperand))a(written,'operator',entry,operatorDetails,r);
    if(r.operationDefinition){
      const marker=r.operationDefinition.span;
      const existing=apparatus.find(x=>x.reading===r&&x.role==='operator'&&x.span.start===marker.start&&x.span.end===marker.end);
      if(existing)existing.referenceUse=r.operationDefinition.referenceUse;
      else a(marker,'operator',entry,operatorDetails,r,{referenceUse:r.operationDefinition.referenceUse});
    }
    // Contextually inferred operations with multiple evidence anchors have no
    // independent written operator; their meanings remain in the reading details.
    evidence(r,entry,r);
    for(const n of r.contextualNotes??[]){const d=[state('Meaning',n.meaning),state('Reference',n.reference)];a(n.span,'note',entry,d,r);editorial(n,'note',entry,d,r);}
    for(const x of r.agreements??[])a(x.span,'relation',entry,[state('Agreement',x.meaning),state('Scope',x.scope)],r);
    for(const x of r.counterEvidence??[]){a(x.span,'relation',entry,[state('Counter-evidence',x.meaning),state('Relation / scope',x.relation)],r);editorial(x,'relation',entry,[state('Counter-evidence',x.meaning),state('Relation / scope',x.relation)],r);evidence(x,entry,r);}
    for(const child of r.subreadings??[])read(child,entry);
  }
  result.semantics.entries.forEach((e,i)=>{
    const l=e.lemma;
    if(l){const details=[state('Main-text alignment',l.target),{label:'Lemma notation',text:l.notation}];if(l.notation==='explicit')a(l.span,'lemma',i,details);editorial(l,'lemma',i,details);if(l.target.state==='resolved'&&l.target.selected.value.kind==='segments')for(const s of l.target.selected.value.segments)add(main,mainText,s,'lemma',i,details,undefined,{linked:true});}
    if(e.lemmaEvidence)evidence(e.lemmaEvidence,i);
    for(const r of e.readings)read(r,i);
    for(const s of e.unsupported)a(s,'unsupported',i,[{label:'Status',text:'No complete interpretation for this portion.'}]);
  });
  // Alternative framing is syntax evidence only. Map declared grammar roles without
  // calling the semantic resolver or creating main-text links / witness identities.
  const grammarRoles=grammarRoleMap(semanticRules);
  function candidateTree(node){
    const role=grammarRoles.get(node.rule);
    if(role)a(node.span,role,null,[{label:'Provisional grammar role',text:node.rule},{label:'Boundary status',text:'Candidate unit only. Its source boundaries and semantic relationships are not established.'}],undefined,{provisional:true});
    for(const child of node.children)if(child.kind==='node')candidateTree(child.node);
  }
  function candidatePart(f){
    if(f.status==='matched'&&f.candidates.length===1){candidateTree(f.candidates[0]);return;}
    if(f.status==='boundary'||f.status==='padding')return;
    if(f.recovery){for(const r of f.recovery){if(r.role==='separator')continue;if(r.candidates.length===1)candidateTree(r.candidates[0]);else a(r.span,'unsupported',null,[{label:'Recovery status',text:'No unique complete grammar match for this candidate portion.'}],undefined,{provisional:true});}return;}
    a(f.span,'unsupported',null,[{label:'Recovery status',text:f.status==='ambiguous'?'Multiple candidate grammar matches; none selected.':'No complete grammar match within this candidate unit.'}],undefined,{provisional:true});
  }
  if(!['not-configured','failed'].includes(result.semantics.status))for(const f of result.syntax.apparatus.fragments){
    if(f.framingRecovery&&semanticRules){for(const part of f.framingRecovery)candidatePart(part);continue;}
    if(['unmatched','ambiguous','incomplete'].includes(f.status)&&!result.semantics.entries.some(e=>e.span.start===f.span.start&&e.span.end===f.span.end))a(f.span,'unsupported',null,[{label:'Syntax status',text:f.status}],undefined);
  }
  // Expose terminal-level provenance without replacing established semantic tags
  // or splitting existing semantic annotations into unrelated UI buttons.
  if(structuralRoles)for(const o of projectStructuralRoles(result.syntax.apparatus,structuralRoles)){
    const details=[{label:'Structural role',text:`${o.role} — ${o.description}`},{label:'Written terminal',text:app.text.slice(o.span.start,o.span.end)},{label:'Grammar scope',text:`${o.rule} / ${o.lexicalRule} · [${o.scope.start}, ${o.scope.end})`},{label:'Role configuration',text:`${o.configuration.id} ${o.configuration.version}`}];
    const owner=apparatus.filter(x=>!x.provisional&&x.role!=='unsupported'&&x.role!=='notation'&&x.span.start<=o.span.start&&o.span.end<=x.span.end).sort((a,b)=>(a.span.end-a.span.start)-(b.span.end-b.span.start)||priority[b.role]-priority[a.role])[0];
    if(owner)owner.details=[...owner.details,...details];
    else a(o.span,'notation',null,details,undefined,{syntaxOnly:true});
  }
  // A distinct fallback presentation, never a primary or provisional role.
  // Keep the underlying unsupported annotation selectable as overlapping context.
  // Source-only sections intentionally retain their existing unannotated display.
  if(!['not-configured','failed'].includes(result.semantics.status))for(const o of lexicalSignDetails(result.syntax.apparatus,lexicalProfile,apparatus))
    a(o.span,'lexical',null,o.details,undefined,{lexicalOnly:true});
  return {apparatus,mainText};
}

// Human-readable values for the inspector. Preserve the underlying values in exports.
export function describeValue(value,docs){
  if(value===null||typeof value!=='object')return String(value);
  if(Array.isArray(value))return value.map(v=>describeValue(v,docs)).join('; ')||'(empty)';
  if(value.kind==='segments')return value.segments.map(s=>docs.find(d=>valid(d,s))?.text.slice(s.start,s.end)??'Source segment unavailable').join(' … ');
  if(value.kind==='insertion')return 'Insertion boundary (see coordinates in Structured view)';
  if(value.members)return `${value.complete?'Complete candidate set':'Incomplete candidate set'}: ${describeValue(value.members,docs)}`;
  if(value.witness)return `${describeValue(value.witness,docs)}${value.qualification?' · '+value.qualification:''}`;
  if(value.id?.localId)return `${value.kind??value.id.kind}: ${value.id.localId}`;
  if(value.localId)return value.localId;
  if(value.work&&value.chapter&&value.verse)return `${value.work} ${value.chapter}:${value.verse}`;
  return JSON.stringify(value);
}

// Follow only the semantic actual-use address, and require the exact immutable
// binding snapshot that supplied it. Do not select by notation or by a record ID
// alone: another activation may have the same ID but different source text.
export function referenceSource(use,registry,bindings){
  if(!use||!registry||!bindings||!['qualification-definition','manuscript-definition','version-definition','author-definition','work-definition','named-work-definition','operation-definition','compound-definition','editorial-definition'].includes(use.kind)||
    use.sourceEditionId!==registry.editionId||use.sourceEditionId!==bindings.sourceEditionId)return;
  const location=registry.getRecord({file:use.catalogFile,recordId:use.recordId});
  if(!location)return;
  const {outcome,...snapshot}=use;
  if(outcome!=='candidate-retained'&&(use.kind!=='qualification-definition'||outcome!=='candidate-withheld'))return;
  // The binder already computed the fingerprint over this exact registry
  // record and its ordered paragraphs. No second interpretation or hashing.
  const matches=bindings.entries.some(b=>{
    const bound=use.kind==='manuscript-definition'?b.manuscriptProvenance:use.kind==='version-definition'?b.versionProvenance:use.kind==='operation-definition'?b.operationProvenance:use.kind==='compound-definition'?b.compoundProvenance:use.kind==='editorial-definition'?b.editorialProvenance:b.citationProvenance;
    const proof=use.kind==='qualification-definition'?b.qualificationProvenance:bound&&Object.fromEntries(Object.entries(bound).filter(([k])=>k!=='outcome'));
    return proof&&b.records.length===1&&b.records[0]===location&&
      Object.keys(snapshot).length===Object.keys(proof).length&&
      Object.keys(proof).every(k=>Object.hasOwn(snapshot,k)&&JSON.stringify(snapshot[k])===JSON.stringify(proof[k]));
  });
  return matches?location:undefined;
}
