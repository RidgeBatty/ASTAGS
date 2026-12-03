// A target's state and exact UTF-16 spans are evaluated separately from structural coverage.
// Preserve the P01 contiguous representation for cross-version comparison. P03 adds
// nested span pairs for discontiguous candidates and an explicit insertion anchor.
export function targetObservation(target){
 if(!target)return {state:'not-projected',spans:[]};
 const candidates=target.state==='resolved'?[target.selected]:target.candidates;
 return {state:target.state,spans:candidates.map(c=>c.value.kind==='insertion'?{anchor:c.value.anchor.start}:c.value.segments.length===1?[c.value.segments[0].start,c.value.segments[0].end]:c.value.segments.map(s=>[s.start,s.end]))};
}
export function scoreCases(rows){
 const counts={cases:rows.length,expectedResolved:0,resolved:0,correctResolved:0,falseResolved:0,missedResolved:0,expectedNonResolved:0,correctNonResolved:0,stateMatches:0,spanCases:0,spanMatches:0,fullMatches:0};
 for(const {expected,actual} of rows){
  const state=expected.state===actual.state;
  const spans=expected.spans===undefined||JSON.stringify(expected.spans)===JSON.stringify(actual.spans);
  if(expected.state==='resolved')counts.expectedResolved++;else counts.expectedNonResolved++;
  if(actual.state==='resolved'){counts.resolved++;if(expected.state==='resolved'&&spans)counts.correctResolved++;else counts.falseResolved++;}
  if(expected.state==='resolved'&&actual.state!=='resolved')counts.missedResolved++;
  if(expected.state!=='resolved'&&state)counts.correctNonResolved++;
  if(state)counts.stateMatches++;
  if(expected.spans!==undefined){counts.spanCases++;if(spans)counts.spanMatches++;}
  if(state&&spans)counts.fullMatches++;
 }
 return counts;
}

export function validateCases(manifest){
 if(manifest.version!=='1'||manifest.status!=='synthetic-engineering-expectations-not-scholarly-gold'||!Array.isArray(manifest.cases)||!manifest.cases.length||new Set(manifest.cases.map(c=>c.id)).size!==manifest.cases.length)throw Error('Invalid synthetic case manifest');
 const boundary=(s,n)=>Number.isSafeInteger(n)&&n>=0&&n<=s.length&&!(n>0&&n<s.length&&/[\uD800-\uDBFF]/.test(s[n-1])&&/[\uDC00-\uDFFF]/.test(s[n]));
 for(const c of manifest.cases){
  const e=c.expected;
  if(typeof c.id!=='string'||!c.id||typeof c.main!=='string'||typeof c.apparatus!=='string'||!e||!['resolved','ambiguous','unresolved','invalid','not-projected'].includes(e.state))throw Error('Invalid synthetic case');
  const pair=s=>Array.isArray(s)&&s.length===2&&s.every(n=>boundary(c.main,n))&&s[0]<s[1];
  const candidate=s=>pair(s)||Array.isArray(s)&&s.length>=2&&s.every(pair)&&s.every((p,i)=>i===0||s[i-1][1]<=p[0])||s!==null&&typeof s==='object'&&!Array.isArray(s)&&Object.keys(s).length===1&&boundary(c.main,s.anchor);
  function checkTarget(t){
   if(!t||!['resolved','ambiguous','unresolved','invalid','not-projected'].includes(t.state))throw Error(`Invalid expected target: ${c.id}`);
   if(t.spans!==undefined&&(!Array.isArray(t.spans)||t.spans.some(s=>!candidate(s))||new Set(t.spans.map(s=>JSON.stringify(s))).size!==t.spans.length))throw Error(`Invalid expected spans: ${c.id}`);
   if(t.state==='resolved'&&t.spans?.length!==1||t.state==='ambiguous'&&!(t.spans?.length>=2)||t.state==='not-projected'&&t.spans?.length!==0)throw Error(`Invalid expected state/span combination: ${c.id}`);
  }
  checkTarget(e);
  if(e.operationTarget!==undefined)checkTarget(e.operationTarget);
 }
}

// Comparison intentionally refuses a changing entry cohort. A later grammar change
// should establish a new cohort or an explicit source pairing, not compare unlike totals.
export function compareCorpora(before,after){
 const a=before.corpus,b=after.corpus;
 if(before.format!=='astags-semantic-benchmark'||after.format!==before.format||before.version!==after.version||before.synthetic.sha256!==after.synthetic.sha256||!a||!b||JSON.stringify(a.inputs)!==JSON.stringify(b.inputs)||a.cohortHash!==b.cohortHash||a.entryCohortHash!==b.entryCohortHash||a.entries.length!==b.entries.length)throw Error('Incomparable semantic reports (version, inputs, cases or cohort differ)');
 const transitions={},changes=[];let priorResolved=0,unchangedResolved=0;
 for(let i=0;i<a.entries.length;i++){
  const x=a.entries[i],y=b.entries[i];
  const key=e=>JSON.stringify([e.record,e.start,e.end,e.notation]);
  if(key(x)!==key(y))throw Error('Semantic entry pairing mismatch');
  const k=`${x.actual.state}->${y.actual.state}`;transitions[k]=(transitions[k]??0)+1;
  const same=JSON.stringify(x.actual)===JSON.stringify(y.actual);
  if(x.actual.state==='resolved'){priorResolved++;if(same)unchangedResolved++;}
  if(!same)changes.push({record:y.record,start:y.start,end:y.end,notation:y.notation,before:x.actual,after:y.actual});
 }
 return {status:'engine-differences-not-accuracy',baselineEngine:before.engine,baselineProfile:before.profile,priorResolved,unchangedResolved,transitions,changes};
}
