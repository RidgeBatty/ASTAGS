// Remove precisely the Build 55 profile additions for historical regression comparisons.
export function build54Profile(profile){
 const p=structuredClone(profile);p.version='0.21';p.semantics.version='0.16';
 const names=new Set(['philo-local-attribution','philo-local-variant','philo-local-citation']);
 p.grammar.rules=p.grammar.rules.filter(r=>!names.has(r.name));
 for(const r of p.grammar.rules)r.alternatives=r.alternatives.filter(a=>!a.some(x=>x.kind==='rule'&&names.has(x.name)));
 delete p.semantics.citation.additionalCitationRules;
 p.semantics.variantNotationRules=p.semantics.variantNotationRules.filter(x=>!names.has(x));
 p.semantics.structuredNotes=p.semantics.structuredNotes.filter(x=>!names.has(x.rule));
 p.semantics.scopedNoteRules=p.semantics.scopedNoteRules.filter(x=>!names.has(x));
 return p;
}
