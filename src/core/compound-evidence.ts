import type { CompoundDefinition, EvidenceBindings } from './evidence-bindings.js';
import type { CompoundReferenceUse } from './evidence-provenance.js';
import type { Attestation, Interpretation } from './interpretation.js';
import type { LinkedAttestation, VersionExclusion, SemanticEntry, SemanticEvidence, SemanticReading } from './semantic.js';
import { idKey, sourceText, type SourceDocument } from './source.js';
import type { SemanticRules } from './semantic-profile.js';
const sole=<T>(i:Interpretation<T>):T|undefined=>i.state==='resolved'?i.selected.value:i.state==='unresolved'&&i.candidates.length===1?i.candidates[0]!.value:undefined;
const bare=(a:Attestation)=>a.basis==='explicit'&&a.span.start<a.span.end&&!a.qualifications.length&&!a.exclusions.length;
/** Source definitions corroborate only independently interpreted, simple compound notation.
 * Do not turn a sign example into a general exclusion rule or supply missing identities. */
export function matchesLinkedDefinition(link:LinkedAttestation,def:CompoundDefinition,app:SourceDocument):boolean {
  const set=link.witnessSet&&sole(link.witnessSet);
  if(sole(link.relation)!==def.meaning||!set?.complete||link.parts.length<2||!link.parts.every(bare))return false;
  const parts=link.parts,ids=parts.map(p=>sole(p.witness));
  if(ids.some(x=>!x)||new Set(ids.map(x=>idKey(x!.id))).size!==ids.length||parts[0]!.span.start!==link.span.start||parts.at(-1)!.span.end!==link.span.end)return false;
  if(def.meaning==='conjunction')return ids.every(x=>x!.kind==='manuscript')&&set.members.length===ids.length&&set.members.every(m=>m.qualification===undefined&&m.witness.kind==='manuscript')&&ids.every(w=>set.members.some(m=>idKey(m.witness.id)===idKey(w!.id)))&&parts.slice(1).every((p,i)=>parts[i]!.span.end<p.span.start&&app.text.slice(parts[i]!.span.end,p.span.start)===def.notation);
  return def.meaning==='exclusion'&&parts.length===2&&ids[0]!.kind==='group'&&ids[1]!.kind==='manuscript'&&parts[0]!.span.end<parts[1]!.span.start&&sourceText(app,link.span)===def.notation;
}
export function matchesVersionDefinition(x:VersionExclusion,def:CompoundDefinition,app:SourceDocument):boolean {
  return def.meaning==='version-exclusion'&&sole(x.meaning)==='exclusion'&&bare(x.version)&&sole(x.version.witness)?.kind==='version'&&x.version.span.start===x.span.start&&x.member.start<x.member.end&&x.member.end===x.span.end&&x.memberIdentity.state==='unresolved'&&!x.memberIdentity.candidates.length&&x.version.span.end<x.member.start&&sourceText(app,x.span)===def.notation;
}
/** Attach single contiguous expression provenance in every existing local evidence scope. */
export function applyCompoundEvidence(entries:readonly SemanticEntry[],rules:SemanticRules,app:SourceDocument,bindings:EvidenceBindings):SemanticEntry[]{
  const definitions=bindings.entries.flatMap(b=>b.compoundProvenance?[b.compoundProvenance]:[]);
  function linkUse(l:LinkedAttestation):CompoundReferenceUse|undefined {
    const found=definitions.filter(u=>u.definition.rule===rules.linkedWitnessRule&&matchesLinkedDefinition(l,u.definition,app));return found.length===1?found[0]:undefined;
  }
  function versionUse(x:VersionExclusion):CompoundReferenceUse|undefined {
    const found=definitions.filter(u=>u.definition.rule===rules.versionExclusion?.rule&&matchesVersionDefinition(x,u.definition,app));return found.length===1?found[0]:undefined;
  }
  function evidence<T extends SemanticEvidence>(e:T):T{return {...e,...(e.linkedAttestations?{linkedAttestations:e.linkedAttestations.map(l=>{const use=linkUse(l);return use?{...l,compoundDefinition:use}:l;})}:{}),...(e.versionExclusions?{versionExclusions:e.versionExclusions.map(x=>{const use=versionUse(x);return use?{...x,compoundDefinition:use}:x;})}:{})};}
  function reading(r:SemanticReading):SemanticReading{return {...evidence(r),subreadings:r.subreadings.map(reading),...(r.counterEvidence?{counterEvidence:r.counterEvidence.map(evidence)}:{})};}
  return entries.map(e=>({...e,readings:e.readings.map(reading),...(e.lemmaEvidence?{lemmaEvidence:evidence(e.lemmaEvidence)}:{})}));
}
