import { copy, analysisStatus, interpretationLabel, editionStatus, displayStatus, diagnosticGroups, diagnosticGroup, mainTextDisplayEdits, displaySourceSlice } from './presentation.js';
import { roles, partition, collectAnnotations, grammarRoleMap, describeValue, referenceSource } from './annotations.js';
import { ingestText, ingestUtf8, loadSyntaxProfile, runSemanticWorkbench, diagnosticExport, createInterchange, spanCoordinates, loadReferenceDataset, readReferenceDeclarations, idKey, sourceText, indexDocument, selectPassage, loadEditionEvidence, createEvidenceRegistry, bindEditionEvidence, bindStructuralRoles, ENGINE_VERSION, makeSpan, continuationsForRecord, mapContextSpan, excerptDocument, inspectApparatusAnomalies, inspectReconstruction, reconstructionEditViews, reconstructionScopeObservations, compareReconstructionScope, mapReconstructionSpan, projectStructuralRoles, readSemanticRules, inspectAlignment, inspectOrdinalAlignment, alignmentReviewLocalSpan, bindAvailabilityEvidence, inspectAvailability, inspectAvailabilityReconciliation, referenceScope } from '../dist/core/index.js';
const $ = id => document.getElementById(id);
const hosted=document.body.dataset.hosted==='true';
const showEditionStatus = (phase, options = {}) => {
  const status=editionStatus({phase, ...options});
  displayStatus($('edition-status'),status);
  displayStatus($('welcome-status'),status);
};
const MAX_BYTES = 64 * 1024, MAX_PROFILE_BYTES = 512 * 1024, MAX_TEXT = 16000, MAX_CORPUS_BYTES = 8 * 1024 * 1024;
let profile, structuralRoles, editionEvidence, editionBindings, availabilityEvidence, availabilityStatus, references=[], currentExport=null, profileEpoch = 0, mode = 'documents', runNumber = 0;
const fields = [
  {role:'main-text', text:$('main-text'), file:$('main-file'), clear:$('main-clear'), info:$('main-info'), bytes:null, name:'', epoch:0, synthetic:false},
  {role:'apparatus', text:$('apparatus'), file:$('app-file'), clear:$('app-clear'), info:$('app-info'), bytes:null, name:'', epoch:0, synthetic:false}
];
let sourceNavigation=null, reviewContext=null, reviewDraft=null, reviewBusy=false;
let preferredSection=1, documentView='tagged-tab';
const corpus = {epoch:0, serial:0, main:null, app:null, selection:null, pending:new Set(), errors:{}, records:[], eligible:[], title:null,catalogue:null};
const text = (el,value) => { el.textContent = value; };
function element(tag,value,cls){const node=document.createElement(tag);if(value!==undefined) text(node,value);if(cls)node.className=cls;return node;}
// One floating tooltip, outside the lossless source surfaces. Only semantic
// payloads can supply actual-use evidence; never look up displayed notation.
const tagTooltip=$('annotation-tooltip'), tooltipBody=$('annotation-tooltip-body');
let tooltipAnchor=null, hoverTimer, hideTimer;
function hideTagTooltip(){
  clearTimeout(hoverTimer);clearTimeout(hideTimer);
  tooltipAnchor?.removeAttribute('aria-describedby');tooltipAnchor=null;
  tagTooltip.hidden=true;tooltipBody.replaceChildren();
}
function referenceUses(a){return a.referenceUses??(a.referenceUse?[a.referenceUse]:[]);}
function referenceDescription(use){return use.kind==='manuscript-definition'?`${use.definition.notation} · ${use.definition.manuscriptKind}`:use.kind==='qualification-definition'?use.definition.meaning:`${use.definition.notation} · ${use.definition.description}`;}
function referenceOutcome(use){return use.kind==='manuscript-definition'?'Draft classification candidate · not passage availability':use.kind==='version-definition'?'Draft version/local-source definition · not membership or passage availability':use.kind==='qualification-definition'?`Applies to: ${use.definition.appliesTo.join(', ')} · ${use.outcome==='candidate-withheld'?'Candidate withheld':'Candidate retained'}${use.definition.context?' · Context: '+use.definition.context.uncertaintyScope+' · '+use.definition.context.notation:''}`:use.kind==='compound-definition'?`Draft compound notation definition${use.definition.qualifiedParts?' · Qualified manuscript link; component specifications remain separate':''} · not membership or passage availability`:use.kind==='operation-definition'?'Draft operation definition · no operand, scope or target inferred':use.kind==='editorial-definition'?'Draft editorial marker expansion · scope or target not inferred':use.kind==='named-work-definition'?`Draft named-work catalogue description · ${use.workId} · locator units and continuation scope not inferred`:use.kind==='author-definition'?'Draft author catalogue description · identity not selected by source evidence':`Draft default-work catalogue description · ${use.workId} · locator units not inferred`;}
function showTagTooltip(button,tags,docs){
  hideTagTooltip();
  if(!button.isConnected||!button.getClientRects().length)return;
  tooltipAnchor=button;
  tooltipBody.append(element('strong',`${roles[tags[0].role]} · ${button.textContent}`,'tooltip-heading'));
  for(const [index,a] of tags.entries()){
    const group=element('section',undefined,'tooltip-role');
    if(index)group.append(element('strong',`Overlapping ${roles[a.role].toLowerCase()}`));
    if(a.lexicalOnly)group.append(element('p','Lexical recognition only · meaning and attachment unconfirmed','tooltip-state'));
    else if(a.provisional)group.append(element('p','Provisional syntax only · boundaries unconfirmed','tooltip-state'));
    else if(a.role==='unsupported')group.append(element('p','Unsupported source · no established interpretation','tooltip-state'));
    const detail=a.details.find(d=>d.value)??a.details.find(d=>d.text);
    if(detail?.value){
      const v=detail.value;
      group.append(element('p',`${detail.label} · ${interpretationLabel(v.state)}`,'tooltip-state'));
      const candidates=v.state==='resolved'?[v.selected]:v.candidates??[];
      if(candidates.length&&(!a.referenceUse||['manuscript-definition','version-definition','compound-definition','editorial-definition'].includes(a.referenceUse.kind)))group.append(element('p',candidates.slice(0,2).map(c=>describeValue(c.value,docs)).join(' / ')+(candidates.length>2?' …':''),'tooltip-preview'));
      if(v.reason&&(!a.referenceUse||['manuscript-definition','version-definition','compound-definition','editorial-definition'].includes(a.referenceUse.kind)))group.append(element('p',v.reason,'tooltip-preview'));
    }else if(detail?.text)group.append(element('p',detail.text,'tooltip-preview'));
    if(a.lexicalOnly){const possible=a.details.find(d=>d.label==='Possible meanings (edition profile)');if(possible)group.append(element('p',`Possible meanings: ${possible.text}`,'tooltip-preview'));}
    if(referenceUses(a).length){for(const use of referenceUses(a)){
      const source=element('div',undefined,'tooltip-reference');
      // Retain actual-use identity for traceability, but reserve technical
      // filenames and coordinates for the inspector's provenance disclosure.
      source.dataset.recordId=use.recordId;source.dataset.catalogFile=use.catalogFile;source.dataset.originalFile=use.originalFile;
      source.append(element('strong',`${copy.reference} · ${use.status==='draft'?'provisional':use.status}`),element('p',referenceDescription(use)),element('p',referenceOutcome(use),'tooltip-state'),element('p',`Printed pages: ${use.printedPages.map(p=>p??'unknown').join(', ')}`,'tooltip-state'));
      group.append(source);
    }}else group.append(element('p',copy.noReference,'tooltip-state'));
    tooltipBody.append(group);
  }
  tooltipBody.append(element('p','Select for details.','tooltip-footer'));
  tagTooltip.hidden=false;
  // CSSOM property assignments work under the existing same-origin CSP.
  const r=button.getBoundingClientRect(),width=document.documentElement.clientWidth,height=document.documentElement.clientHeight;
  const gap=10,edge=8;
  // Keep the bubble out of the result tabs and sticky passage navigation.
  const nav=$('passage-navigation'),navRect=nav.getBoundingClientRect();
  const topEdge=Math.max(edge,$('result-tabs').getBoundingClientRect().bottom+edge,!nav.hidden&&getComputedStyle(nav).position==='sticky'?navRect.bottom+edge:edge);
  const above=Math.max(0,r.top-gap-topEdge),below=Math.max(0,height-r.bottom-gap-edge);
  if(Math.max(above,below)<70||r.bottom<=topEdge||r.top>=height){hideTagTooltip();return;}
  tooltipBody.style.maxHeight=`${Math.max(0,Math.min(244,Math.max(above,below)-2))}px`;
  const size=tagTooltip.getBoundingClientRect();
  const topSide=above>=size.height||above>=below;
  const left=Math.max(edge,Math.min(width-size.width-edge,(r.left+r.right-size.width)/2));
  const top=topSide?r.top-gap-size.height:r.bottom+gap;
  tagTooltip.dataset.side=topSide?'above':'below';
  tagTooltip.style.left=`${left}px`;tagTooltip.style.top=`${Math.max(topEdge,Math.min(height-size.height-edge,top))}px`;
  tagTooltip.style.setProperty('--arrow-x',`${Math.max(14,Math.min(size.width-14,(r.left+r.right)/2-left))}px`);
  button.setAttribute('aria-describedby',tagTooltip.id);
}
function scheduleTooltipHide(){clearTimeout(hideTimer);hideTimer=setTimeout(hideTagTooltip,220);}
function attachTagTooltip(button,tags,docs){
  button.addEventListener('pointerenter',e=>{
    if(e.pointerType==='touch')return;
    if(tooltipAnchor===button){clearTimeout(hideTimer);return;}
    hideTagTooltip();hoverTimer=setTimeout(()=>showTagTooltip(button,tags,docs),350);
  });
  button.addEventListener('pointerleave',()=>{clearTimeout(hoverTimer);if(tooltipAnchor===button&&!button.matches(':focus-visible'))scheduleTooltipHide();});
  button.addEventListener('focus',()=>{if(button.matches(':focus-visible'))showTagTooltip(button,tags,docs);});
  button.addEventListener('blur',hideTagTooltip);
  button.addEventListener('pointerdown',hideTagTooltip);
}
tagTooltip.addEventListener('pointerenter',()=>clearTimeout(hideTimer));
tagTooltip.addEventListener('pointerleave',()=>{if(!tooltipAnchor?.matches(':focus-visible'))scheduleTooltipHide();});
document.addEventListener('keydown',e=>{if(e.key==='Escape')hideTagTooltip();});
window.addEventListener('resize',hideTagTooltip);
window.addEventListener('scroll',e=>{if(!(e.target instanceof Node)||!tagTooltip.contains(e.target))hideTagTooltip();},true);
function describe(d){return `${d.severity.toUpperCase()} · ${d.code}: ${d.message}${d.span?` · ${d.span.source.localId} [${d.span.start}, ${d.span.end})`:''}${d.byteOffset!==undefined?` (byte ${d.byteOffset})`:''}${d.utf16Offset!==undefined?` (UTF-16 ${d.utf16Offset})`:''}`;}
function tabs(id){const buttons=[...$(id).querySelectorAll('[role=tab]')];function select(button,focus=false){if(button.disabled)return;hideTagTooltip();if(id==='result-tabs')$('result').querySelector('.export-menu').open=false;for(const b of buttons){const active=b===button;b.setAttribute('aria-selected',String(active));b.tabIndex=active?0:-1;$(b.getAttribute('aria-controls')).hidden=!active;}if(focus)button.focus();}buttons.forEach(b=>{b.addEventListener('click',()=>select(b));b.addEventListener('keydown',e=>{const available=buttons.filter(x=>!x.disabled),i=available.indexOf(b);let next;if(e.key==='ArrowRight')next=available[(i+1)%available.length];else if(e.key==='ArrowLeft')next=available[(i-1+available.length)%available.length];else if(e.key==='Home')next=available[0];else if(e.key==='End')next=available.at(-1);if(next){e.preventDefault();select(next,true);}});});return key=>select($(key));}
const showWorkspace=tabs('workspace-tabs'), showResult=tabs('result-tabs');
// Welcome is a single entry state, not a modal or a timer. Existing workspace
// state is never discarded or recreated by opening About or cancelling a chooser.
function enterWorkspace(){
  if($('welcome').hidden)return false;
  $('welcome').hidden=true;$('research-workspace').hidden=false;return true;
}
$('welcome-sources').addEventListener('click',()=>{enterWorkspace();$('sources-heading').focus();});
$('welcome-example').addEventListener('click',()=>{enterWorkspace();$('example').click();$('sources-heading').focus();});
const aboutDialog=$('about-dialog');
$('header-about').addEventListener('click',()=>{hideTagTooltip();aboutDialog.showModal();});
$('about-close').addEventListener('click',()=>aboutDialog.close());
function invalidate(){ $('witness-analysis').replaceChildren();$('witness-analysis').hidden=true;$('alignment-analysis').replaceChildren();$('alignment-analysis').hidden=true;$('reconstruction-analysis').replaceChildren();$('reconstruction-analysis').hidden=true;$('continuation-analysis').replaceChildren();$('continuation-analysis').hidden=true;resetReviews();sourceNavigation=null;$('source-location').hidden=true;for(const id of ['source-inspect','source-back','source-clear'])$(id).onclick=null;$('source-inspect').hidden=true;$('source-back').hidden=true;hideTagTooltip();currentExport=null;$('result').querySelector('.export-menu').open=false;$('run-details').open=false;$('export-run').disabled=true;$('tagged-main').replaceChildren();$('tagged-app').replaceChildren();$('inspector-content').replaceChildren();$('clear-inspector').disabled=true;$('inspect-selection').hidden=true;$('return-to-selection').hidden=true;text($('inspector-announcement'),'');$('export-interchange').disabled=true;text($('interchange-status'),'');$('workspace-results-tab').disabled=true;showWorkspace('workspace-input-tab');$('result').hidden=true; displayStatus($('run-status'),{label:'Not analyzed',tone:'neutral'}); text($('summary'),'Analyze an excerpt or select a passage.'); text($('input-status'),''); }
function canParse(){
  const ready = mode === 'documents' ? !!corpus.selection && !corpus.pending.size : !fields.some(f=>f.loading) && !!(fields[1].bytes || fields[1].text.value.trim());
  $('parse').disabled = !profile || !ready;
}
function setMode(next){
  mode=next; $('mode-documents').checked=next==='documents'; $('mode-manual').checked=next==='manual';
  $('corpus-panel').hidden=next!=='documents'; $('manual-panel').hidden=next!=='manual';
  invalidate(); canParse();syncNavigation();if(next==='documents'&&corpus.selection&&!$('parse').disabled)parseCurrent();
}
for(const next of ['documents','manual']) $('mode-'+next).addEventListener('change',()=>setMode(next));
function metadata(field,revision){return {id:{edition:profile.edition,kind:'source',localId:`${revision}:${field.role}`},role:field.role,provenance:{origin:field.bytes?`local file: ${field.name}`:field.synthetic?'bundled synthetic example':'browser text field',rights:field.synthetic?'synthetic':'unknown',...($('locator').value?{locator:$('locator').value}:{})},formatting:{status:'not-provided'}};}
function ingest(field,revision){const m=metadata(field,revision);return field.bytes?ingestUtf8(field.bytes,m):ingestText(field.text.value,m);}
function updateFile(f){
  f.text.readOnly=!!f.bytes; f.clear.disabled=!f.bytes&&!f.loading;
  if(f.bytes&&profile){const r=ingest(f,'preview');f.text.value=r.status==='complete'?r.source.text:'';text(f.info,r.status==='complete'?`${f.name} · ${f.bytes.length} bytes retained · read-only preview`:`${f.name} · ${r.diagnostics.map(describe).join('; ')} · original bytes retained`);}
  else if(f.bytes){f.text.value='';text(f.info,`${f.name} · bytes retained; select a valid profile to preview`);}
  else if(!f.loading)text(f.info,'');
}
function detach(f){f.epoch++;f.loading=false;f.bytes=null;f.name='';f.synthetic=false;f.file.value='';f.text.value='';updateFile(f);invalidate();canParse();}
for(const f of fields){
  f.text.addEventListener('input',()=>{f.synthetic=false;invalidate();canParse();});
  f.clear.addEventListener('click',()=>detach(f));
  f.file.addEventListener('change',async()=>{
    const file=f.file.files[0];if(!file)return;const epoch=++f.epoch;invalidate();
    if(file.size>MAX_BYTES){f.loading=false;f.clear.disabled=!f.bytes;f.file.value='';text(f.info,`File exceeds ${MAX_BYTES} bytes; previous input unchanged.`);canParse();return;}
    f.loading=true;f.clear.disabled=false;canParse();
    try{const bytes=new Uint8Array(await file.arrayBuffer());if(epoch!==f.epoch)return;f.bytes=bytes;f.synthetic=false;f.name=file.name;updateFile(f);}
    catch(e){if(epoch===f.epoch){f.file.value='';text(f.info,`Cannot read file: ${e.message}. Previous input unchanged.`);}}
    finally{if(epoch===f.epoch){f.loading=false;f.clear.disabled=!f.bytes;canParse();}}
  });
}
function clearSelection(){corpus.selection=null;$('document-preview').hidden=true;text($('document-main'),'');text($('document-app'),'');text($('corpus-context'),'');text($('selection-status'),'');if(mode==='documents')invalidate();canParse();}
function options(id,values,placeholder='Choose…'){
  const select=$(id);select.replaceChildren(new Option(placeholder,''));
  for(const [value,label] of values)select.add(new Option(label,value));select.disabled=!values.length;return select;
}
function resetCorpus(){preferredSection=1;corpus.epoch++;corpus.title=null;corpus.catalogue=null;corpus.main=null;corpus.app=null;corpus.pending.clear();corpus.errors={};$('corpus-main').value='';$('corpus-app').value='';refreshCorpus();}
function refreshCorpus(){
  clearSelection();corpus.records=[];corpus.eligible=[];$('apparatus-sections').replaceChildren();$('record-choice').hidden=true;syncNavigation();options('corpus-chapter',[]);options('corpus-verse',[]);options('corpus-record',[]);
  for(const key of ['main','app']){const d=corpus[key];text($(`corpus-${key}-info`),corpus.errors[key]??(corpus.pending.has(key)?'Reading…':d?`${d.name} · ${d.bytes.length} bytes retained`:'No file selected'));}
  const available=!!profile?.documentLayout;$('corpus-main').disabled=!available;$('corpus-app').disabled=!available;$('open-corpus').disabled=!available;$('welcome-open').disabled=!available;
  text($('corpus-title'),corpus.title??(corpus.main&&corpus.app?'Custom source pair':copy.noCorpus));
  text($('corpus-pair'),corpus.main&&corpus.app?(corpus.catalogue?`${corpus.catalogue.edition} · ${corpus.catalogue.editor}, ${corpus.catalogue.year} · ${corpus.catalogue.coverage}`:`${corpus.main.name} + ${corpus.app.name}`):copy.chooseCorpus);
  if(!available){text($('corpus-status'),'Selected profile has no supported full-document layout. Use Manual excerpt.');return;}
  if(corpus.pending.size){text($('corpus-status'),'Opening source documents…');return;}
  if(Object.keys(corpus.errors).length){text($('corpus-status'),'A document could not be loaded. Select a replacement file.');return;}
  if(!corpus.main||!corpus.app){text($('corpus-status'),'');return;}
  const {main,app}=corpus;
  const errors=[...main.index.diagnostics,...app.index.diagnostics].filter(d=>d.severity==='error');if(errors.length){text($('corpus-status'),errors.map(describe).join('; '));return;}
  corpus.records=app.index.records.map((r,i)=>({r,i})).filter(({r})=>r.chapter&&r.verse&&['passage','continuation'].includes(r.kind));
  const selectable=corpus.records.filter(({r})=>!r.throughVerse);
  const mainCounts=new Map();for(const r of main.index.records)if(r.kind==='passage'){const key=`${r.chapter}:${r.verse}`;mainCounts.set(key,(mainCounts.get(key)??0)+1);}
  corpus.eligible=selectable.filter(({r})=>mainCounts.get(`${r.chapter}:${r.verse}`)===1);
  const chapters=[...new Set(corpus.eligible.map(({r})=>r.chapter))].sort((a,b)=>Number(a)-Number(b));options('corpus-chapter',chapters.map(c=>[c,c]));
  text($('corpus-status'),`${selectable.length} single-verse records · ${corpus.records.length-selectable.length} range records not selectable · ${main.index.diagnostics.length+app.index.diagnostics.length} document diagnostics${selectable.length!==corpus.eligible.length?' · '+(selectable.length-corpus.eligible.length)+' records lack a unique main-text passage':''}`);syncNavigation();
}
for(const [key,role] of [['main','main-text'],['app','apparatus']]){
  let request=0;const id='corpus-'+key;
  $(id).addEventListener('change',async()=>{
    const file=$(id).files[0];if(!file)return;const epoch=corpus.epoch,seq=++request;
    corpus.title=null;corpus.catalogue=null;corpus[key]=null;delete corpus.errors[key];corpus.pending.add(key);refreshCorpus();
    try{
      if(!profile?.documentLayout)throw Error('Select a profile with a supported document layout first');
      if(file.size>MAX_CORPUS_BYTES)throw Error('Full document exceeds 8 MiB');
      const bytes=new Uint8Array(await file.arrayBuffer());if(epoch!==corpus.epoch||seq!==request)return;
      corpus[key]=indexFullDocument(file.name,bytes,role);
    }catch(e){if(epoch===corpus.epoch&&seq===request){corpus.errors[key]=`Cannot index ${file.name}: ${e.message}`;$(id).value='';}}
    finally{if(epoch===corpus.epoch&&seq===request){corpus.pending.delete(key);refreshCorpus();if(corpus.eligible.length){const first=corpus.eligible.find(({r})=>r.section===1&&r.association==='explicit')??corpus.eligible[0];if(first)navigate(first.r.chapter,first.r.verse,first.i);}}}
  });
}
// Navigation remains outside both workspaces. Record identity and offsets stay internal.
function availablePassages(){
  const unique=new Map();for(const {r} of corpus.eligible)unique.set(`${r.chapter}:${r.verse}`,{chapter:r.chapter,verse:r.verse});
  return [...unique.values()].sort((a,b)=>Number(a.chapter)-Number(b.chapter)||Number(a.verse)-Number(b.verse));
}
function syncNavigation(){
  const passages=availablePassages(),index=passages.findIndex(p=>p.chapter===$('corpus-chapter').value&&p.verse===$('corpus-verse').value);
  $('passage-navigation').hidden=mode!=='documents'||!passages.length;
  text($('navigation-book'),profile?.documentLayout?.work??'');
  $('previous-passage').disabled=index<=0;$('next-passage').disabled=index<0||index>=passages.length-1;
  const ranges=corpus.records.filter(({r})=>r.throughVerse).length,unpaired=corpus.records.length-ranges-corpus.eligible.length;
  text($('navigation-status'),passages.length?`${passages.length} available passages${ranges?' · '+ranges+' verse ranges not yet supported':''}${unpaired?' · '+unpaired+' records without matching main text':''}`:'');
}
function populateVerses(){
  const verses=availablePassages().filter(p=>p.chapter===$('corpus-chapter').value).map(p=>p.verse);
  return options('corpus-verse',verses.map(v=>[v,v]));
}
function populateRecords(preferredIndex,requestedSection){
  clearSelection();
  const records=corpus.eligible.filter(({r})=>r.chapter===$('corpus-chapter').value&&r.verse===$('corpus-verse').value);
  const sections=[...new Set(records.map(({r})=>r.section))].sort((a,b)=>a-b);
  const choose=list=>list.find(({r})=>r.association==='explicit')??list[0];
  const chosen=records.find(({i})=>i===preferredIndex)??choose(records.filter(({r})=>r.section===(requestedSection??preferredSection)))??choose(records);
  const currentSection=chosen?.r.section,parts=records.filter(({r})=>r.section===currentSection);
  const select=options('corpus-record',parts.map(({r,i},n)=>[String(i),`Part ${n+1} of ${parts.length} · p. ${r.page??'?'}${r.association==='inherited'?` · continuation candidate${r.continuationAnchor?.crossesPage?' from p. '+r.continuationAnchor.page:''}`:''}`]));
  $('record-choice').hidden=parts.length<2;
  const nav=$('apparatus-sections');nav.replaceChildren();
  for(const section of sections){
    const supported=Array.isArray(profile?.semantics?.sections)&&profile.semantics.sections.includes(section);
    const label=`Apparatus ${section===2?'II':'I'}${supported?'':' · source only'}`;
    const b=element('button',label,'secondary apparatus-section-button');b.type='button';b.dataset.section=String(section);b.setAttribute('aria-pressed',String(section===currentSection));
    b.addEventListener('click',()=>{preferredSection=section;populateRecords(undefined,section);nav.querySelector(`[data-section="${section}"]`)?.focus();});nav.append(b);
  }
  syncNavigation();if(chosen){select.value=String(chosen.i);chooseRecord();}
}
function navigate(chapter,verse,recordIndex){
  $('corpus-chapter').value=chapter;populateVerses();$('corpus-verse').value=verse;populateRecords(recordIndex);
}
$('corpus-chapter').addEventListener('change',()=>{clearSelection();const select=populateVerses();select.value=select.options[1]?.value??'';populateRecords();});
$('corpus-verse').addEventListener('change',()=>populateRecords());
for(const [id,delta] of [['previous-passage',-1],['next-passage',1]])$(id).addEventListener('click',()=>{
  const passages=availablePassages(),i=passages.findIndex(p=>p.chapter===$('corpus-chapter').value&&p.verse===$('corpus-verse').value),next=passages[i+delta];if(next)navigate(next.chapter,next.verse);
});
function chooseRecord(){
  clearSelection();const value=$('corpus-record').value;if(!value||!corpus.main||!corpus.app)return;
  try{const chosen=selectPassage(corpus.main.index,corpus.app.index,Number(value));corpus.selection=chosen;
    const r=chosen.record,header=r.kopfleiste?sourceText(corpus.app.index.source,r.kopfleiste):'No Kopfleiste recorded on this page';
    text($('selection-status'),`${chosen.locator} · page ${r.page??'?'}${r.association==='inherited'?` · association unverified${r.continuationAnchor?.crossesPage?' · previous explicit record p. '+r.continuationAnchor.page:''}`:''}`);
    text($('document-main'),chosen.mainText.text);text($('document-app'),chosen.apparatus.text);
    text($('corpus-context'),`${chosen.locator} · page ${r.page??'?'}\n${header}\nMain text source span: [${chosen.mainText.parentSpan.start}, ${chosen.mainText.parentSpan.end})\nApparatus source span: [${chosen.apparatus.parentSpan.start}, ${chosen.apparatus.parentSpan.end})`);$('document-preview').hidden=false;
  }catch(e){text($('selection-status'),e.message);text($('navigation-status'),e.message);}
  canParse();if(mode==='documents'&&!$('parse').disabled)parseCurrent();
}
$('corpus-record').addEventListener('change',()=>{const r=corpus.records.find(({i})=>String(i)===$('corpus-record').value)?.r;if(r)preferredSection=r.section;chooseRecord();});
$('navigation-open').addEventListener('click',()=>$('open-corpus').click());
// A pair is indexed and checked in isolation before committing either document.
function indexFullDocument(name,bytes,role){
  if(bytes.length>MAX_CORPUS_BYTES)throw Error('Full document exceeds 8 MiB');
  const metadata={id:{edition:profile.edition,kind:'source',localId:`local-document-${++corpus.serial}:${role}`},role,provenance:{origin:`local file: ${name}`,rights:'unknown'},formatting:{status:'not-provided'}};
  const r=ingestUtf8(bytes,metadata);if(r.status==='failed')throw Error(r.diagnostics.map(describe).join('; '));
  return {name,bytes:r.original.bytes,index:indexDocument(r.source,profile)};
}
const libraryDialog=$('corpus-dialog'),libraryBook=$('library-book');
let libraryEntries=[],librarySelected=null,libraryEpoch=0,libraryBusy=false;
const libraryHeaders=hosted?{'X-ASTAGS-Request':'1'}:{'X-ASTAGS-Local':'1'};
function libraryProblem(book){
  if(!book?.available)return book?.reason??'Corpus unavailable.';
  if($('profile').value!=='genesis'||profile?.id!==book.profileId||profile?.edition.id!==book.editionId||profile?.documentLayout?.work!==book.work)return 'Select the built-in edition profile. For custom profiles, open individual files in Sources.';
  return '';
}
function librarySelection(){return libraryEntries.find(b=>b.id===librarySelected);}
function renderLibraryDetail(){
  const book=librarySelection(),detail=$('library-detail');detail.replaceChildren();detail.hidden=!book;
  if(book){
    const problem=libraryProblem(book);
    if(problem)detail.append(element('p',problem));
    else{detail.append(element('strong',book.coverage),element('p','Main text'),element('p','Apparatus I · Annotated'),element('p','Apparatus II · Source text'));}
  }
  $('library-load').disabled=libraryBusy||!book||!!libraryProblem(book);
}
function renderLibraryBooks(){
  libraryBook.replaceChildren();
  const preferred=libraryEntries.find(b=>b.id===librarySelected&&!libraryProblem(b))??libraryEntries.find(b=>!libraryProblem(b))??libraryEntries[0];
  librarySelected=preferred?.id??null;
  for(const book of libraryEntries){
    const label=element('label',undefined,'catalogue-option'),radio=element('input');radio.type='radio';radio.name='catalogue-book';radio.value=book.id;radio.checked=book.id===librarySelected;radio.setAttribute('aria-describedby',`${book.id}-description`);
    const body=element('span',undefined,'catalogue-option-body'),heading=element('strong',book.title),description=element('span',[book.edition,book.editor,book.year].filter(Boolean).join(' · '),'catalogue-description');description.id=`${book.id}-description`;
    const problem=libraryProblem(book),state=element('span',problem?'Unavailable':'Available','catalogue-state');state.dataset.state=problem?'neutral':'complete';
    body.append(heading,description);label.append(radio,body,state);libraryBook.append(label);
    radio.addEventListener('change',()=>{librarySelected=book.id;renderLibraryDetail();});
  }
  renderLibraryDetail();
}
function busyLibrary(busy){libraryBusy=busy;$('library-books').disabled=busy||!libraryEntries.length;$('library-refresh').disabled=busy;renderLibraryDetail();}
async function localFetch(url){const response=await fetch(url,{headers:libraryHeaders,cache:'no-store'});if(!response.ok)throw Error(`Corpus request failed (HTTP ${response.status}).`);return response;}
async function refreshLibrary(){
  const epoch=++libraryEpoch;libraryEntries=[];libraryBook.replaceChildren();$('library-refresh').hidden=true;busyLibrary(true);text($('library-status'),'Loading available corpora…');
  try{const response=await localFetch('/api/catalogue'),data=await response.json();if(epoch!==libraryEpoch||!libraryDialog.open)return;
    if(!Array.isArray(data.corpora))throw Error('Invalid corpus catalogue.');
    libraryEntries=data.corpora;renderLibraryBooks();const available=libraryEntries.some(b=>!libraryProblem(b));text($('library-status'),available?'':'No corpus is available with the active edition profile.');$('library-refresh').hidden=available;
  }catch(e){if(epoch===libraryEpoch&&libraryDialog.open){text($('library-status'),`${e.message} Try again or open individual files in Sources.`);$('library-refresh').hidden=false;}}
  finally{if(epoch===libraryEpoch&&libraryDialog.open)busyLibrary(false);}
}
function closeLibrary(){libraryEpoch++;libraryDialog.close();}
function openLibrary(){if(!profile?.documentLayout)return;hideTagTooltip();libraryDialog.showModal();refreshLibrary();}
$('open-corpus').addEventListener('click',openLibrary);
$('welcome-open').addEventListener('click',openLibrary);
$('library-close').addEventListener('click',closeLibrary);
libraryDialog.addEventListener('cancel',e=>{e.preventDefault();closeLibrary();});
$('library-refresh').addEventListener('click',refreshLibrary);
async function loadLibraryPair(){
  const book=librarySelection();if(libraryBusy||!book||libraryProblem(book))return;
  const epoch=++libraryEpoch,selectedProfile=profile;busyLibrary(true);text($('library-status'),'Opening corpus…');
  try{
    const loaded=await Promise.all(['main','app'].map(async role=>{const query=new URLSearchParams({id:book.id,role});const response=await localFetch(`/api/catalogue-source?${query}`);const bytes=new Uint8Array(await response.arrayBuffer());if(bytes.length>MAX_CORPUS_BYTES)throw Error('Full document exceeds 8 MiB');return {bytes,sha256:response.headers.get('X-ASTAGS-SHA256')};}));
    if(epoch!==libraryEpoch||profile!==selectedProfile||!libraryDialog.open)return;
    const main=indexFullDocument(book.sourceNames.main,loaded[0].bytes,'main-text'),app=indexFullDocument(book.sourceNames.app,loaded[1].bytes,'apparatus');
    main.sha256=loaded[0].sha256;app.sha256=loaded[1].sha256;
    const errors=[...main.index.diagnostics,...app.index.diagnostics].filter(d=>d.severity==='error');if(errors.length)throw Error(errors.map(describe).join('; '));
    // Select a real compatible passage, not a filename-based guess. Prefer the
    // first explicitly associated Apparatus I record, then other selectable records.
    const verseKey=r=>`${r.chapter}:${r.verse}`;
    const mainCounts=new Map();for(const r of main.index.records)if(r.kind==='passage'){const key=verseKey(r);mainCounts.set(key,(mainCounts.get(key)??0)+1);}
    const records=app.index.records.map((r,i)=>({r,i})).filter(({r})=>r.chapter&&r.verse&&!r.throughVerse&&['passage','continuation'].includes(r.kind)&&mainCounts.get(verseKey(r))===1);
    const first=records.find(({r})=>r.section===1&&r.association==='explicit')??records[0];
    if(!first)throw Error('No matching single-verse passages for the active edition profile. Check the source pair.');
    const initial=selectPassage(main.index,app.index,first.i);
    corpus.epoch++;corpus.pending.clear();corpus.errors={};corpus.main=main;corpus.app=app;corpus.title=book.title;corpus.catalogue=book;$('corpus-main').value='';$('corpus-app').value='';refreshCorpus();
    preferredSection=1;documentView='tagged-tab';closeLibrary();const fromWelcome=enterWorkspace();navigate(initial.record.chapter,initial.record.verse,first.i);
    if(!$('result').hidden)$('result-heading').focus();else if(fromWelcome)$('sources-heading').focus();

  }catch(e){if(epoch===libraryEpoch&&libraryDialog.open){text($('library-status'),`${e.message} Previous corpus unchanged.`);$('library-refresh').hidden=false;}}
  finally{if(epoch===libraryEpoch&&libraryDialog.open)busyLibrary(false);}
}
$('library-load').addEventListener('click',loadLibraryPair);

function beginProfile(){if(libraryDialog.open)closeLibrary();profile=undefined;structuralRoles=undefined;references=[];editionEvidence=undefined;editionBindings=undefined;availabilityEvidence=undefined;availabilityStatus=undefined;resetCorpus();fields.forEach(updateFile);text($('edition-name'),'No edition selected');showEditionStatus('choose');text($('profile-status'),'No edition profile loaded.');invalidate();canParse();}
function selectProfile(raw,referenceRaw,evidenceBundle,evidenceFailure,roleConfig,extentConfig,extentHashes){
  const r=loadSyntaxProfile(raw);
  if(r.status==='failed'){profile=undefined;text($('profile-status'),r.diagnostics.map(describe).join('; '));text($('edition-name'),'Invalid profile');showEditionStatus('failed');$('settings').open=true;}
  else{profile=r.profile;text($('edition-name'),$('profile').value==='genesis'?copy.edition:`${profile.id} · ${profile.version}`);let referenceStatus='no reference dataset loaded';if(referenceRaw!==undefined){try{references=[loadReferenceDataset(referenceRaw,profile.edition,readReferenceDeclarations(profile.references??[]))];referenceStatus=`${references.length} draft reference dataset loaded`;}catch(e){references=[];referenceStatus=`reference dataset rejected: ${e.message}`;}}let evidenceStatus='no edition evidence configured';
    if(evidenceBundle!==undefined){try{if(profile.edition.id!=='svtg-genesis-1974')throw Error('Operational edition does not match configured evidence collection');editionEvidence=createEvidenceRegistry(loadEditionEvidence(evidenceBundle,'gott-genesis-1974'));const c=editionEvidence.collection.counts;evidenceStatus=`${c.catalogs} evidence catalogs · ${c.records} records · ${c.documents} source documents (${c.paragraphs} paragraphs) loaded in memory; indexed for reference lookup; draft source evidence`;}catch(e){evidenceStatus=`edition evidence rejected: ${e.message}`;}}
    else if(evidenceFailure)evidenceStatus=`edition evidence unavailable: ${evidenceFailure}; profile-only fallback`;
    let bindingStatus='';
    if(profile.evidenceBindings!==undefined){
      if(!editionEvidence)bindingStatus=' · reference bindings unavailable; profile-only fallback';
      else try{editionBindings=bindEditionEvidence(profile,references,editionEvidence);bindingStatus=` · ${editionBindings.entries.length} draft operational reference bindings validated · ${editionBindings.entries.filter(b=>b.qualificationDefinition).length} witness qualification definitions enabled for interpretation · ${editionBindings.entries.filter(b=>b.manuscriptProvenance).length} manuscript definitions enabled · ${editionBindings.entries.filter(b=>b.versionProvenance).length} version definitions enabled · ${editionBindings.entries.filter(b=>b.citationProvenance).length} citation definitions enabled · ${editionBindings.entries.filter(b=>b.operationProvenance).length} operation definitions enabled · ${editionBindings.entries.filter(b=>b.compoundProvenance).length} compound definitions enabled · ${editionBindings.entries.filter(b=>b.editorialProvenance).length} editorial marker definitions enabled`;}
      catch(e){editionBindings=undefined;bindingStatus=` · reference bindings rejected: ${e.message}; profile-only fallback`;}
    }
    availabilityStatus='Passage extent evidence not configured';
    if(extentConfig!==undefined&&editionEvidence&&references.length===1){try{availabilityEvidence=bindAvailabilityEvidence(extentConfig,references[0],editionEvidence,extentHashes??{});availabilityStatus=`${availabilityEvidence.assertions.length} draft passage extent assertions validated`;}catch(e){availabilityStatus='Passage extent evidence rejected: '+e.message;}}
    let roleStatus='';if(roleConfig!==undefined){try{structuralRoles=bindStructuralRoles(roleConfig,profile);roleStatus=` · ${structuralRoles.entries.length} structural terminal selectors validated`;}catch(e){structuralRoles=undefined;roleStatus=` · structural role configuration rejected: ${e.message}`;}}
    text($('profile-status'),`${profile.id} · ${profile.version} · ${profile.status} profile · ${referenceStatus} · ${evidenceStatus}${bindingStatus}${roleStatus} · ${availabilityStatus}`);
    showEditionStatus('ready',{draft:profile.status==='draft',limited:!references.length || !editionEvidence || (profile.evidenceBindings!==undefined&&!editionBindings) || ($('profile').value==='genesis'&&!structuralRoles)});
    const framing=profile.grammar.framing,boundary=profile.lexicalRules.find(r=>r.id===framing?.boundaryRuleId);
    text($('framing-info'),boundary?`Structural framing follows the profile's ${JSON.stringify(boundary.match.value)} boundary convention${framing.boundaryContext==='padding-or-edge'?' with whitespace/edge context':''}, outside configured guards. A syntax boundary is not a verified semantic variation unit.`:'This profile treats input as one entry.');}
  fields.forEach(updateFile);refreshCorpus();canParse();
}
async function builtin(){
  const epoch=++profileEpoch;beginProfile();showEditionStatus('loading');text($('profile-status'),'Loading profile and edition evidence…');
  try{
    const response=await fetch('../profiles/drafts/genesis.json',{cache:'no-store'});if(!response.ok)throw Error(`HTTP ${response.status}`);const raw=await response.text();
    const [referenceResult,evidenceResult,roleResult,extentResult]=await Promise.allSettled([
      fetch('../profiles/drafts/genesis-references.json',{cache:'no-store'}).then(r=>r.ok?r.text():undefined),
      fetch('/api/edition-evidence?edition=svtg-genesis-1974',{headers:libraryHeaders,cache:'no-store'}).then(r=>{if(!r.ok)throw Error(`HTTP ${r.status}`);return r.json();}),
      fetch('../profiles/drafts/genesis-structural-roles.json',{cache:'no-store'}).then(r=>{if(!r.ok)throw Error(`HTTP ${r.status}`);return r.json();}),
      fetch('../profiles/drafts/genesis-availability.json',{cache:'no-store'}).then(r=>r.ok?r.json():undefined)
    ]);
    const extentConfig=extentResult.status==='fulfilled'?extentResult.value:undefined,extentHashes=Object.create(null);
    // Bind only to actual UTF-8 bytes returned by the edition evidence endpoint.
    if(extentConfig&&evidenceResult.status==='fulfilled'&&crypto.subtle){
      try{for(const file of Object.keys(extentConfig.sourceSnapshots??{})){const value=evidenceResult.value.files?.[file];if(typeof value!=='string')continue;extentHashes[file]=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),b=>b.toString(16).padStart(2,'0')).join('');}}catch{/* binding will reject a missing or mismatched digest */}
    }
    if(epoch===profileEpoch)selectProfile(raw,referenceResult.status==='fulfilled'?referenceResult.value:undefined,evidenceResult.status==='fulfilled'?evidenceResult.value:undefined,evidenceResult.status==='rejected'?(evidenceResult.reason instanceof Error?evidenceResult.reason.message:'request failed'):undefined,roleResult.status==='fulfilled'?roleResult.value:undefined,extentConfig,extentHashes);
  }catch(e){if(epoch===profileEpoch){showEditionStatus('failed');$('settings').open=true;text($('profile-status'),`Cannot load built-in profile: ${e.message}`);}}
  finally{if(epoch===profileEpoch){$('profile').disabled=hosted;$('example').disabled=false;$('welcome-example').disabled=false;}}
}
$('profile').addEventListener('change',()=>{profileEpoch++;beginProfile();$('custom-wrap').hidden=$('profile').value!=='custom';if($('profile').value==='genesis')builtin();else{text($('profile-status'),'Choose a local profile JSON file.');$('custom').value='';}});
$('custom').addEventListener('change',async()=>{const file=$('custom').files[0];if(!file)return;const epoch=++profileEpoch;beginProfile();showEditionStatus('loading');if(file.size>MAX_PROFILE_BYTES){showEditionStatus('failed');text($('profile-status'),`Profile exceeds ${MAX_PROFILE_BYTES} bytes.`);return;}try{const raw=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());if(epoch===profileEpoch)selectProfile(raw);}catch(e){if(epoch===profileEpoch){showEditionStatus('failed');text($('profile-status'),`Cannot load profile: ${e.message}`);}}});
$('locator').addEventListener('input',invalidate);
$('example').addEventListener('click',()=>{fields.forEach(detach);fields.forEach(f=>f.synthetic=true);fields[0].text.value='λόγος ἀγαθός φωνή';fields[1].text.value='λόγος ἀγαθός] ῥῆμα 11 22; φωνή 33 | φωνή] ἦχος 44 |';$('locator').value='Synthetic demonstration';setMode('manual');if($('profile').value!=='genesis'||!profile){$('profile').value='genesis';$('custom-wrap').hidden=true;builtin();}});
// Review assertions belong to the catalogue revision, never to transient tag IDs.
const reviewDialog=$('review-dialog'),reviewForm=$('review-form');
const reviewFields=['assessment','category','note','correction','initials'];
let selectedReviewSpan=null,reviewOrigin=null;
function reviewMessage(message,state=''){text($('review-status'),message);$('review-status').dataset.state=state;}
function resetReviews(){
  reviewContext=null;selectedReviewSpan=null;
  for(const id of ['review-passage','review-source-location','review-selection','review-selection-hint'])$(id).hidden=true;
  for(const id of ['review-passage','review-source-location'])$(id).onclick=null;
  if(reviewDialog.open&&!reviewBusy)reviewDialog.close();
}
function setupReviews(result,context){
  if(mode!=='documents'||!corpus.catalogue||!context.passage||![corpus.main?.sha256,corpus.app?.sha256].every(x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)))return;
  reviewContext={result,context,corpusId:corpus.catalogue.id,revisions:{main:corpus.main.sha256,app:corpus.app.sha256},recordIndex:Number($('corpus-record').value),versions:{engine:ENGINE_VERSION,profile:{id:profile.id,version:profile.version,semanticVersion:profile.semantics?.version??''},references:result.semantics.references.map(({id,version})=>({id,version})),syntaxStatus:result.syntax.status,semanticStatus:result.semantics.status}};
  const doc=result.syntax.apparatus.source;
  $('review-passage').hidden=false;$('review-passage').onclick=()=>openReview(doc,makeSpan(doc,0,doc.text.length),'passage','',null,$('review-passage'));
  $('review-selection').hidden=false;$('review-selection').disabled=true;$('review-selection-hint').hidden=false;
}
function openReview(doc,span,kind,semanticRole='',annotation=null,origin=null,reconstruction=null,alignment=null,witnessReview=null){
  const current=reviewContext;if(!current||doc!==current.result.syntax.apparatus.source||!validLocation(doc,span)||reviewBusy)return;
  hideTagTooltip();$('result').querySelector('.export-menu').open=false;
  const {result,context}=current;
  // Retain actual structured interpretations, not a reconstruction from DOM labels.
  const overlaps=s=>s.start<span.end&&s.end>span.start||(span.start===span.end&&s.start<=span.start&&s.end>=span.end);
  const interpretation={configuration:{structuralRoles:structuralRoles?{id:structuralRoles.id,version:structuralRoles.version}:null,editionEvidence:editionEvidence?{editionId:editionEvidence.editionId,formatVersion:editionEvidence.collection.manifest.formatVersion,sourceDocuments:editionEvidence.collection.manifest.sourceDocuments.map(({id,sha256})=>({id,sha256}))}:null,evidenceBindings:editionBindings?{version:editionBindings.version,sourceEditionId:editionBindings.sourceEditionId}:null},entries:result.semantics.entries.filter(e=>overlaps(e.span)),fragments:result.syntax.apparatus.fragments.filter(f=>overlaps(f.span)).map(f=>({span:f.span,status:f.status,candidateCount:f.candidates.length})),diagnostics:result.diagnostics.filter(d=>d.span&&idKey(d.span.source)===idKey(doc.id)&&overlaps(d.span)),...(annotation?{annotation:{span:annotation.span,role:annotation.role,entry:annotation.entry,details:annotation.details,provisional:!!annotation.provisional,lexicalOnly:!!annotation.lexicalOnly,referenceUses:referenceUses(annotation)}}:{})};
  if(reconstruction)interpretation.reconstruction=reconstruction;
  if(alignment)interpretation.alignment=alignment;
  if(witnessReview)interpretation.witnessReview=witnessReview;
  const target={kind,role:'apparatus',start:span.start,end:span.end,text:sourceText(doc,span),semanticRole};
  reviewDraft={payload:{corpusId:current.corpusId,revisions:current.revisions,recordIndex:current.recordIndex,target,snapshot:{...current.versions,interpretation}},requestId:null,serialized:null,saved:false};
  reviewOrigin=origin;reviewForm.reset();reviewFields.forEach(id=>$(`review-${id}`).disabled=false);$('review-submit').hidden=false;$('review-submit').disabled=false;
  text($('review-locator'),`${context.locator} · page ${context.page??'unknown'}`);
  text($('review-target-label'),reconstruction?'Unreviewed reconstruction hypothesis · original source':alignment?'Unreviewed alignment · original variation unit':witnessReview?'Witness availability review · original passage':kind==='annotation'?roles[semanticRole]??semanticRole:kind==='variation-unit'?'Variation unit':kind==='passage'?'Entire apparatus passage':'Selected source location');
  text($('review-target-text'),target.text);if(reconstruction){$('review-category').value='source';$('review-assessment').value='uncertain';}if(alignment){$('review-category').value='lemma';$('review-assessment').value='uncertain';}if(witnessReview){$('review-category').value='witness';$('review-assessment').value='uncertain';}reviewMessage('');reviewDialog.showModal();$('review-assessment').focus();
}
function reviewButton(doc,span,kind,label,role='',annotation=null){
  if(!reviewContext||doc!==reviewContext.result.syntax.apparatus.source||!validLocation(doc,span))return null;
  const b=element('button',label,'secondary review-action');b.type='button';b.addEventListener('click',()=>openReview(doc,span,kind,role,annotation,b));return b;
}
$('review-close').addEventListener('click',()=>{if(!reviewBusy)reviewDialog.close();});
reviewDialog.addEventListener('cancel',e=>{if(reviewBusy)e.preventDefault();});
reviewDialog.addEventListener('close',()=>{reviewDraft=null;if(reviewOrigin?.isConnected&&!reviewOrigin.hidden)reviewOrigin.focus({preventScroll:true});reviewOrigin=null;});
reviewForm.addEventListener('submit',async e=>{
  e.preventDefault();if(!reviewDraft||reviewBusy||reviewDraft.saved)return;
  const d=reviewDraft,values=Object.fromEntries(reviewFields.map(id=>[id,$(`review-${id}`).value]));
  if(values.assessment!=='correct'&&!values.note.trim()&&!values.correction.trim()){reviewMessage('Add a note or proposed interpretation.','error');$('review-note').focus();return;}
  const payload={...d.payload,...values},serialized=JSON.stringify(payload);
  // Reuse a submission nonce only for the identical payload after a failed/uncertain response.
  // randomUUID is present on loopback/HTTPS. Refuse rather than invent a nonce on insecure hosts.
  if(!crypto.randomUUID){reviewMessage('Review submission requires a secure browser context.','error');return;}
  if(d.serialized!==serialized){d.requestId=crypto.randomUUID();d.serialized=serialized;}
  const body=JSON.stringify({requestId:d.requestId,...payload});
  if(new TextEncoder().encode(body).length>1024*1024){reviewMessage('This interpretation is too large to submit. Select a smaller source location.','error');return;}
  reviewBusy=true;reviewFields.forEach(id=>$(`review-${id}`).disabled=true);$('review-submit').disabled=true;$('review-close').disabled=true;reviewMessage('Saving review…');
  try{
    const response=await fetch('/api/reviews',{method:'POST',headers:{'Content-Type':'application/json',...libraryHeaders},body,cache:'no-store',signal:AbortSignal.timeout(30000)});
    let data;try{data=await response.json();}catch{data={};}if(!response.ok){const fallback=response.status===429?'Too many review requests. Please retry in a minute.':response.status===413?'This interpretation is too large to submit. Select a smaller source location.':`Review could not be saved (HTTP ${response.status}).`;throw Object.assign(Error(typeof data?.error==='string'?data.error:fallback),{status:response.status});}
    if(typeof data?.id!=='string'||!/^[a-f0-9-]{36}$/i.test(data.id))throw Error('Submission confirmation was not received. Retry the same note.');
    d.saved=true;reviewMessage(`Review saved. Reference: ${data.id}`,'saved');$('review-submit').hidden=true;$('review-close').focus();
  }catch(e){reviewMessage(`${e.message} ${e.status===409?'Copy your note before reopening the corpus or reloading the application.':'Your note remains here; retry the same submission.'}`,'error');}
  finally{reviewBusy=false;$('review-close').disabled=false;if(!d.saved){reviewFields.forEach(id=>$(`review-${id}`).disabled=false);$('review-submit').disabled=false;}else $('review-close').focus();}
});
function readReviewSelection(){
  const doc=reviewContext?.result.syntax.apparatus.source,root=$('raw-app'),selection=window.getSelection();
  if(!doc||!selection||selection.rangeCount!==1||selection.isCollapsed)return null;
  const range=selection.getRangeAt(0);if(!root.contains(range.startContainer)||!root.contains(range.endContainer)||root.textContent!==doc.text)return null;
  const prefix=range.cloneRange();prefix.selectNodeContents(root);prefix.setEnd(range.startContainer,range.startOffset);
  const start=prefix.toString().length,end=start+range.toString().length;
  try{const span=makeSpan(doc,start,end);return sourceText(doc,span)===range.toString()?span:null;}catch{return null;}
}
document.addEventListener('selectionchange',()=>{
  if(!reviewContext||$('source-view').hidden||reviewDialog.open)return;
  selectedReviewSpan=readReviewSelection();$('review-selection').disabled=!selectedReviewSpan;
});
$('review-selection').addEventListener('pointerdown',e=>{if(e.pointerType==='mouse'&&selectedReviewSpan)e.preventDefault();});
$('review-selection').addEventListener('click',()=>{const span=readReviewSelection()??selectedReviewSpan;if(span&&reviewContext)openReview(reviewContext.result.syntax.apparatus.source,span,'source-span','',null,$('review-selection'));});
function locationText(doc,span){const c=spanCoordinates(doc,span);return `excerpt [${span.start}, ${span.end})${c.original?` · original [${c.original.start}, ${c.original.end})`:''}`;}
// Navigation never derives a span from displayed text. Only current, validated
// source coordinates are accepted; unmatched/zero-width locations remain usable.
function validLocation(doc,span){try{spanCoordinates(doc,span);return true;}catch{return false;}}
function sourceLink(doc,span,label='View source'){
  if(!doc||!span||!validLocation(doc,span))return element('span','Source location unavailable','hint');
  const b=element('button',label,'source-link text-button');b.type='button';b.setAttribute('aria-label',`${label} · ${doc.role==='apparatus'?'apparatus':'main text'} [${span.start}, ${span.end})`);
  b.addEventListener('click',()=>sourceNavigation?.show(doc,span,b));return b;
}
function activateResult(id){showResult(id);if(mode==='documents')documentView=id;}
function buildSourceNavigation(result,inspectLocation){
  const docs=[result.syntax.mainText,result.syntax.apparatus.source];
  const target=doc=>$(doc.role==='apparatus'?'raw-app':'raw-main');
  let origin=null;
  function clear(){selectedReviewSpan=null;$('review-selection').disabled=true;$('review-source-location').hidden=true;$('review-source-location').onclick=null;for(const doc of docs)text(target(doc),doc.text);$('source-location').hidden=true;$('source-inspect').hidden=true;$('source-inspect').onclick=null;$('source-back').hidden=true;origin=null;}
  $('source-clear').onclick=()=>{clear();$('source-tab').focus();};
  $('source-back').onclick=()=>{if(!origin)return;const {tab,button}=origin;activateResult(tab);if(button.isConnected){button.focus({preventScroll:true});button.scrollIntoView({block:'center'});}else $(tab).focus();};
  return {inspect(doc,span){return docs.includes(doc)&&validLocation(doc,span)?inspectLocation(doc,span):null;},show(doc,span,button){
    if(!docs.includes(doc)||!validLocation(doc,span))return;
    clear();const tab=$('result-tabs').querySelector('[aria-selected=true]').id;origin=tab!=='source-tab'&&button?{tab,button}:null;$('source-back').hidden=!origin;const pre=target(doc),mark=element('mark',sourceText(doc,span),'source-highlight');
    mark.tabIndex=-1;mark.dataset.start=String(span.start);mark.dataset.end=String(span.end);
    if(span.start===span.end){mark.classList.add('source-anchor');mark.setAttribute('aria-label','Zero-width source location');}
    pre.replaceChildren(document.createTextNode(doc.text.slice(0,span.start)),mark,document.createTextNode(doc.text.slice(span.end)));
    text($('source-location-detail'),`${doc.role==='apparatus'?'Apparatus':'Main text'} · ${locationText(doc,span)}${span.start===span.end?' · position between characters':''}`);
    $('source-location').hidden=false;
    if(reviewContext&&doc===reviewContext.result.syntax.apparatus.source){$('review-source-location').hidden=false;$('review-source-location').onclick=()=>openReview(doc,span,'source-span','',null,$('review-source-location'));}
    const inspect=inspectLocation(doc,span);$('source-inspect').hidden=!inspect;
    $('source-inspect').onclick=inspect?()=>{activateResult('tagged-tab');inspect();}:null;
    activateResult('source-tab');mark.focus({preventScroll:true});mark.scrollIntoView({block:'center'});
  }};
}
function tree(node,doc){const li=element('li');li.append(element('strong',node.rule),document.createTextNode(` · ${locationText(doc,node.span)}`),sourceLink(doc,node.span));if(node.children.length){const ul=element('ul');for(const child of node.children){if(child.kind==='node')ul.append(tree(child.node,doc));else{const leaf=element('li',`${JSON.stringify(sourceText(doc,child.span))} · ${locationText(doc,child.span)}`,'leaf');leaf.append(sourceLink(doc,child.span));ul.append(leaf);}}li.append(ul);}return li;}
function tokenTable(target,tokens,doc){const table=element('table'),head=element('thead'),row=element('tr');for(const title of ['#','Raw token','Kind / lexical rule','UTF-16 coordinates','Comparison','Source']){const th=element('th',title);th.scope='col';row.append(th);}head.append(row);table.append(head);const body=element('tbody');tokens.forEach((t,i)=>{const tr=element('tr');[String(i+1),JSON.stringify(t.raw),`${t.kind} / ${t.ruleId??'—'}`,locationText(doc,t.span),JSON.stringify(t.comparison?.map(c=>c.text).join('')??t.raw)].forEach((value,j)=>tr.append(element('td',value,j===1||j===4?'raw-token':undefined)));const link=element('td');link.append(sourceLink(doc,t.span));tr.append(link);body.append(tr);});table.append(body);target.replaceChildren(table);}
function prepareTable(target,tokens,doc){const details=target.closest('details');details.open=false;target.replaceChildren();let rendered=false;function show(){if(details.open&&!rendered){tokenTable(target,tokens,doc);rendered=true;}}details.ontoggle=show;}
function interpretationLine(label,value,format=String){const div=element('div',undefined,'meaning');const title=element('div',undefined,'meaning-title');title.append(element('strong',label),element('span',interpretationLabel(value.state),'meaning-state '+value.state));div.append(title);if(value.state==='resolved')div.append(element('p',format(value.selected.value)));else{div.append(element('p',value.reason,'hint'));if(value.candidates?.length){const list=element('ul');for(const c of value.candidates)list.append(element('li',format(c.value)));div.append(list);}}return div;}
function renderSemantics(result){const {syntax,semantics}=result, app=syntax.apparatus.source, main=syntax.mainText, container=$('semantic-entry');container.replaceChildren();const entries=semantics.entries;
  text($('semantic-summary'),`${analysisStatus(semantics.status,syntax.status).label} · ${entries.length} variation unit${entries.length===1?'':'s'} · ${entries.reduce((n,e)=>n+e.readings.length,0)} readings`);
  $('semantic-select-wrap').hidden=entries.length<=1;const select=$('semantic-select');select.replaceChildren();entries.forEach((e,i)=>select.add(new Option(`${i+1}. ${(e.lemma?.notation==='implicit'?'Implicit lemma':sourceText(app,e.lemma?.span??e.span))} · ${e.syntax}`,String(i))));
  function targetLinks(parent,value){if(value?.state!=='resolved')return;const t=value.selected.value;const spans=t.kind==='segments'?t.segments:t.anchor?[t.anchor]:[];if(!spans.length)return;const links=element('div',undefined,'target-links');for(const [i,span] of spans.entries())links.append(sourceLink(main,span,spans.length>1?`View main-text segment ${i+1}`:'View main-text target'));parent.append(links);}
  const witness=w=>`${w.kind}: ${w.id.localId}`;
  const memberSet=s=>`${s.complete?'Membership formula':'Incomplete membership formula'}: ${s.members.map(m=>`${witness(m.witness)}${m.qualification?' ('+m.qualification+')':''}`).join('; ')||'(empty)'}`;
  function appendSet(parent,value){if(!value)return;const d=element('details');d.append(element('summary','Membership / linked set · '+interpretationLabel(value.state)),interpretationLine('Membership (not passage availability)',value,memberSet));parent.append(d);}
  function appendEvidence(parent,evidence){
    for(const x of evidence.remainders??[]){parent.append(interpretationLine(`Remainder attestation · ${sourceText(app,x.span)}`,x.meaning),interpretationLine('Remaining witnesses',x.witnessSet,memberSet));if(x.scope)parent.append(element('p',`Exclusive variation unit: ${x.scope.available.length} available − ${x.scope.excluded.length} explicitly attested elsewhere in this unit.`, 'hint'));}
    for(const a of evidence.attestations){
      parent.append(interpretationLine(`Attestation · ${sourceText(app,a.span)}`,a.witness,witness));
      for(const q of a.qualifications)parent.append(interpretationLine(`Qualification · ${sourceText(app,q.span)}`,q.meaning));
      appendSet(parent,a.witnessSet);parent.append(interpretationLine('Passage availability',a.availability));
    }
    for(const link of evidence.linkedAttestations??[]){
      const group=element('details');group.append(element('summary',`Linked witnesses · ${sourceText(app,link.span)} · ${link.relation.state} relationship`));
      group.append(interpretationLine('Relationship',link.relation));if(link.compoundDefinition)group.append(element('p',referenceDescription(link.compoundDefinition)+' · '+referenceOutcome(link.compoundDefinition),'hint'));appendSet(group,link.witnessSet);for(const part of link.parts){group.append(interpretationLine(`Siglum · ${sourceText(app,part.span)}`,part.witness,witness));for(const q of part.qualifications)group.append(interpretationLine(`Qualification · ${sourceText(app,q.span)}`,q.meaning));appendSet(group,part.witnessSet);group.append(interpretationLine('Passage availability',part.availability));}
      parent.append(group);
    }
    for(const x of evidence.versionExclusions??[]){
      const d=element('details');d.append(element('summary',`Version exclusion · ${sourceText(app,x.span)} · member identity unresolved`));
      d.append(interpretationLine(`Version · ${sourceText(app,x.version.span)}`,x.version.witness,witness),interpretationLine(`Excluded member · ${sourceText(app,x.member)}`,x.memberIdentity),interpretationLine('Meaning of notation',x.meaning));if(x.compoundDefinition)d.append(element('p',referenceDescription(x.compoundDefinition)+' · '+referenceOutcome(x.compoundDefinition),'hint'));parent.append(d);
    }
    for(const c of evidence.citations){
      const b=element('div',undefined,'citation');b.append(interpretationLine(`Citation · ${sourceText(app,c.span)}`,c.author,witness));
      if(c.ranges.length)b.append(element('p',c.ranges.map(x=>`${x.unit==='other'?'unverified locator':x.unit}: ${x.value}`).join(' · '),'hint'));
      if(c.extentNotation)b.append(element('p',`Citation extent · ${sourceText(app,c.extentNotation)} · exact locations unresolved`,'hint'));
      if(c.work)b.append(interpretationLine(`Cited work/edition · ${c.workNotation?.length?c.workNotation.map(s=>sourceText(app,s)).join(' '):'default citation context'}`,c.work,w=>w.localId));
      if(c.work){const candidates=c.work.state==='resolved'?[c.work.selected]:c.work.candidates;for(const x of candidates??[])for(const e of x.evidence)b.append(element('p',e.description,'hint'));}
      for(const q of c.qualifications??[])b.append(interpretationLine(`Citation qualification · ${sourceText(app,q.span)}`,q.meaning));
      if(c.workContinuations?.length){const d=element('details');d.append(element('summary','Repeated work notation · inherited scope unresolved'));for(const x of c.workContinuations){d.append(element('p',sourceText(app,x.span)),interpretationLine('Inherited author candidate',x.authorScope,witness));if(x.ranges.length)d.append(element('p',x.ranges.map(v=>`unverified locator: ${v.value}`).join(' · '),'hint'));for(const q of x.qualifications)d.append(interpretationLine(`Citation qualification · ${sourceText(app,q.span)}`,q.meaning));}b.append(d);}
      parent.append(b);
    }
  }
  function display(index){
    container.replaceChildren();if(semantics.kopfleiste){const h=semantics.kopfleiste,d=element('details');d.append(element('summary',`Kopfleiste · ${h.syntax} notation · ${h.universe.state} availability`),element('p',h.input.text,'raw-token'),element('p',h.complete?'All configured header membership terms interpreted.':'Incomplete header universe; no inference from absence.','hint'),interpretationLine('Header availability candidates',h.universe,members=>members.map(m=>`${witness(m.witness)}${m.qualification?` (${m.qualification})`:""}: ${m.availability}`).join('; ')||'(empty)'));for(const t of h.terms)d.append(element('p',`${t.raw} · ${t.notation} · ${t.witness.state}`,'hint'));container.append(d);}const e=entries[index];if(!e){container.append(element('p',semantics.status==='not-configured'?'This apparatus is available as source text only.':'No interpreted variation units. Open Syntax or Diagnostics to inspect the retained source.','hint'));return;}
    const heading=element('div',undefined,'semantic-lemma');heading.append(element('span',`Variation unit ${index+1} of ${entries.length} · ${e.lemma?.notation==='implicit'?'Implicit lemma':'Explicit lemma'}`,'hint'),element('h3',e.lemma?.notation==='implicit'?(e.lemma.target.state==='resolved'?'Inferred main-text target':'Target not established'):sourceText(app,e.lemma?.span??e.span)));
    const unitSource=element('div',undefined,'unit-source');unitSource.append(element('p',sourceText(app,e.span),'reading-source'),sourceLink(app,e.span,'View unit in source'));const review=reviewButton(app,e.span,'variation-unit','Review variation unit');if(review)unitSource.append(review);heading.append(unitSource);
    if(e.lemma)heading.append(interpretationLine('Main-text alignment',e.lemma.target,t=>t.kind==='segments'?t.segments.map(s=>`${sourceText(main,s)} · ${locationText(main,s)}`).join('; '):`Insertion · ${locationText(main,t.anchor)}`));
    if(e.lemma)targetLinks(heading,e.lemma.target);
    if(e.lemmaEvidence){const d=element('details');d.append(element('summary','Lemma-side evidence · separate from variants'));appendEvidence(d,e.lemmaEvidence);heading.append(d);}
    container.append(heading);
    function renderReading(r,label){
      const box=element('article',undefined,'reading-card');const header=element('div',undefined,'reading-heading');
      header.append(element('span',`${label}${r.variantNotation?' · notation only':''}`,'hint'),element('strong',r.textSpans.map(s=>sourceText(app,s)).join(' ')||'(no variant text)'));
      header.append(sourceLink(app,r.span,'View reading in source'));
      box.append(header,interpretationLine('Operation',r.operation));
      if(r.target?.state==='unresolved'&&r.operation.state==='resolved'&&!r.textSpans.length){
        const evidence=r.operation.selected.evidence,first=evidence[0]?.span;
        if(first&&idKey(first.source)===idKey(app.id)&&first.start>=r.span.start&&first.end<=r.span.end){
          box.append(element('p',`Written operation · ${sourceText(app,first)}`,'hint'));
          for(const e of evidence.slice(1))if(e.kind==='source'&&e.span&&idKey(e.span.source)===idKey(app.id)&&e.span.start>=first.start&&e.span.end<=first.end)box.append(element('p',`Written operand (not aligned) · ${sourceText(app,e.span)}`,'hint'));
        }
      }
      if(r.variantNotation)box.append(interpretationLine('Full variant expansion',r.variantNotation.expansion));
      if(r.nestedScope)box.append(interpretationLine('Attachment scope',r.nestedScope));
      if(r.transpositionOperands?.length)box.append(element('p',`Transposition operands · ${r.transpositionOperands.map(s=>sourceText(app,s)).join(' / ')} · ${r.target?.state==='resolved'?'two aligned operands swap (draft)':'resulting order unresolved'}`,'hint'));
      if(r.target)box.append(interpretationLine('Operation target',r.target,t=>t.kind==='segments'?t.segments.map(s=>`${sourceText(main,s)} · ${locationText(main,s)}`).join('; '):`Insertion · ${locationText(main,t.anchor)}`));
      if(r.target)targetLinks(box,r.target);
      if(r.placement)box.append(interpretationLine('Placement',r.placement));if(r.omissionCause)box.append(interpretationLine('Omission cause',r.omissionCause));
      for(const a of r.agreements??[]){const d=element('details');d.append(element('summary',`Agreement · ${sourceText(app,a.span)} · scope unresolved`),interpretationLine('Scope',a.scope));box.append(d);}
      const evidenceBox=element('section',undefined,'reading-evidence');
      evidenceBox.append(element('h4','Attestation and citation evidence'));appendEvidence(evidenceBox,r);
      if(evidenceBox.children.length>1)box.append(evidenceBox);
      for(const c of r.counterEvidence??[]){
        const d=element('details');d.append(element('summary',`Counter-attestation · ${sourceText(app,c.span)} · lemma support`));
        d.append(element('p',`Exception to preceding evidence · ${sourceText(app,c.preceding)}`,'hint'),interpretationLine('Meaning of notation',c.meaning),interpretationLine('Relation / scope',c.relation));
        if(c.locatorNotation.length)d.append(element('p',`Counter-citation locators · ${c.locatorNotation.map(s=>sourceText(app,s)).join(' · ')} · inherited scope unresolved`,'hint'));
        appendEvidence(d,c);box.append(d);
      }
      for(const n of r.contextualNotes)box.append(interpretationLine(`Notation · ${sourceText(app,n.span)}`,n.meaning));
      if(r.subreadings?.length){const d=element('details');d.append(element('summary',`Nested alternatives · ${r.subreadings.length} · attachment unresolved`));for(const [i,child] of r.subreadings.entries())d.append(renderReading(child,`Alternative ${i+1}`));box.append(d);}
      return box;
    }
    for(const [i,r] of e.readings.entries())container.append(renderReading(r,`Reading ${i+1}`));
    if(e.unsupported.length){const box=element('div',undefined,'unsupported-readings');box.append(element('h3','Unsupported readings'));for(const s of e.unsupported)box.append(element('pre',sourceText(app,s),'raw'),sourceLink(app,s));container.append(box);}if(e.syntax==='partial')container.append(element('p','Recovered portions only. The original fragment has no complete syntax match.','hint'));
  }
  select.onchange=()=>display(Number(select.value));display(0);
}
// Selected rich-text runs are already validated against paragraph.text by the
// evidence loader. Use text nodes and a fixed set of formatting elements only.
function renderReferenceParagraph(paragraph){
  const article=element('div',undefined,'reference-paragraph');
  article.append(element('p',`Printed page ${paragraph.printedPage??'unknown'} · ${paragraph.id}`,'hint reference-paragraph-location'));
  const quote=element('p',undefined,'reference-paragraph-text');
  const formats=[['superscript','sup'],['subscript','sub'],['italic','i'],['bold','b'],['underline','u']];
  for(const run of paragraph.runs){
    let node=document.createTextNode(run.text);
    for(const [style,tag] of formats)if(run.style.includes(style)){const wrapper=element(tag);wrapper.append(node);node=wrapper;}
    quote.append(node);
  }
  article.append(quote);return article;
}
function renderReferenceSource(use){
  const location=referenceSource(use,editionEvidence,editionBindings);
  if(!location)return element('p','Linked source excerpt unavailable: the active evidence snapshot does not match this interpretation.','hint reference-source-unavailable');
  const excerpt=element('details',undefined,'reference-source-excerpt');
  excerpt.append(element('summary',`Original source excerpt (${location.paragraphs.length} paragraph${location.paragraphs.length===1?'':'s'})`),
    element('p',`${location.document.declaration.original} · ${location.document.declaration.file}`,'hint'),
    element('p','Extracted source text · preserved typography · draft evidence; not a facsimile.','hint'));
  for(const paragraph of location.paragraphs)excerpt.append(renderReferenceParagraph(paragraph));
  return excerpt;
}
function renderTagged(result,context){
  const {apparatus,mainText}=collectAnnotations(result,profile?.semantics,structuralRoles,profile),app=result.syntax.apparatus.source,main=result.syntax.mainText,docs=[app,main];
  const inspector=$('inspector-content'),clear=$('clear-inspector'),buttons=[];
  const inspectAction=$('inspect-selection'),returnAction=$('return-to-selection'),announcement=$('inspector-announcement');
  let selectedButton=null;
  function goToInspector(){hideTagTooltip();$('inspector-heading').focus({preventScroll:true});$('inspector-heading').scrollIntoView({block:'start'});}
  function returnToText(){if(!selectedButton?.isConnected)return;hideTagTooltip();selectedButton.focus({preventScroll:true});selectedButton.scrollIntoView({block:'center'});hideTagTooltip();}
  inspectAction.onclick=goToInspector;returnAction.onclick=returnToText;
  const legend=$('tag-legend');legend.replaceChildren();
  for(const [role,label] of Object.entries(roles))if([...apparatus,...mainText].some(a=>a.role===role)){const item=element('span',label,'tag-key');item.dataset.role=role;legend.append(item);}
  if(apparatus.length||mainText.length)legend.append(element('span','Dashed underline: interpretation needs review','hint'));
  if(apparatus.some(a=>a.lexicalOnly))legend.append(element('span','Recognized sign: meaning not established','hint'));
  if(apparatus.some(a=>a.provisional))legend.append(element('span','Double underline: provisional syntax only','hint'));
  const uncertain=a=>a.lexicalOnly||a.provisional||a.role==='unsupported'||a.details.some(d=>d.value&&d.value.state!=='resolved');
  function reset(){hideTagTooltip();selectedButton=null;inspector.replaceChildren(element('p',copy.selectAnnotation,'inspector-empty'));clear.disabled=true;inspectAction.hidden=true;returnAction.hidden=true;text(announcement,'');for(const {button} of buttons){button.setAttribute('aria-pressed','false');button.classList.remove('related','active-selection');}}
  function showInterpretation(parent,d){
    if(!d.value){if(d.text){parent.append(element('h4',d.label),element('p',d.text));}return;}
    const v=d.value,title=element('h4',undefined,'interpretation-heading');title.dataset.state=v.state;
    title.append(element('span',`${d.label} · `),element('span',interpretationLabel(v.state),'interpretation-state'));parent.append(title);
    if(v.reason)parent.append(element('p',v.reason,'hint'));
    const candidates=v.state==='resolved'?[v.selected]:v.candidates??[];
    for(const c of candidates){const detail=element('details',undefined,'inspector-evidence');detail.append(element('summary',describeValue(c.value,docs)));for(const e of c.evidence??[])detail.append(element('p',`${e.description}${e.authority?' · '+e.authority.id+' '+e.authority.version:''}`,'hint'));parent.append(detail);}
  }
  function select(tags,anchor){
    selectedButton=anchor;inspectAction.hidden=false;returnAction.hidden=false;
    text(announcement,`${roles[tags[0].role]} selected. See interpretation details.`);
    // A lexical sign must not inherit selection or main-text relationships
    // from a surrounding unsupported fragment. Keep that fragment inspectable
    // in the overlapping-tag disclosure without treating it as the selection.
    const selectedTags=tags[0].lexicalOnly?[tags[0]]:tags;
    const entries=[...new Set(selectedTags.map(a=>a.entry).filter(e=>e!==null))];inspector.replaceChildren();clear.disabled=false;
    for(const {button,tags:other} of buttons){const exact=other.some(x=>selectedTags.some(t=>t.id===x.id));button.setAttribute('aria-pressed',String(exact));button.classList.toggle('related',!exact&&other.some(a=>entries.includes(a.entry)));button.classList.toggle('active-selection',button===anchor);}
    for(const [index,a] of tags.entries()){
      const doc=a.linked?main:app,section=element('section',undefined,'inspector-item');
      const heading=element('div',undefined,'inspector-selection');
      const role=element('span',roles[a.role],'tag-key');role.dataset.role=a.role;
      heading.append(role,element('p',`${a.lexicalOnly?'Lexical recognition only · ':a.provisional?'Provisional syntax · ':''}${a.linked?'Main text link · ':''}${a.entry!==null?'Variation unit '+(a.entry+1):'Source notation'}`,'hint'),element('h3',sourceText(doc,a.span),'inspector-raw'));
      if(index===0&&anchor.textContent!==sourceText(doc,a.span))heading.append(element('p',`Selected segment: ${anchor.textContent}`,'hint'));
      section.append(heading);
      if(a.reading){const reading=a.reading;section.append(element('p',`Reading: ${reading.textSpans.map(s=>sourceText(app,s)).join(' ')||'(no written variant)'}`,'hint'));}
      if(a.entry!==null){const lemma=result.semantics.entries[a.entry]?.lemma;if(lemma?.notation==='explicit'&&a.role!=='lemma')section.append(element('p',`Lemma: ${sourceText(app,lemma.span)}`,'hint'));if(lemma?.target.state!=='resolved'&&lemma&&a.role!=='lemma')showInterpretation(section,{label:'Lemma alignment',value:lemma.target});}
      for(const d of a.details)showInterpretation(section,d);
      if(referenceUses(a).length){for(const use of referenceUses(a)){
        const source=element('details',undefined,'inspector-evidence');
        source.open=true;
        source.append(element('summary',`${copy.reference} · provisional`),element('p',referenceDescription(use)),element('p',referenceOutcome(use),'hint'),element('p',`Printed pages: ${use.printedPages.map(p=>p??'unknown').join(', ')}`,'hint'));
        source.append(renderReferenceSource(use));
        const snapshot=element('details');snapshot.append(element('summary','Reference identifiers and provenance'),element('p',`${use.catalogFile}#${use.recordId}`),element('p',use.originalFile),element('p',`${use.sourceFile} · paragraphs: ${use.paragraphIds.join(', ')}`,'hint'),element('p',`Source edition: ${use.sourceEditionId} · document: ${use.documentId}`,'hint'),element('p',`Original SHA-256 metadata: ${use.originalSha256}`,'hint'),element('p',`Evidence SHA-256: ${use.evidenceSha256}`,'hint'));source.append(snapshot);section.append(source);
      }}else section.append(element('p',copy.noReference,'hint'));
      const diagnostics=result.diagnostics.filter(d=>d.span&&idKey(d.span.source)===idKey(a.span.source)&&d.span.start<a.span.end&&d.span.end>a.span.start);
      if(diagnostics.length){const d=element('details');d.append(element('summary',`${diagnostics.length} overlapping diagnostics`));for(const x of diagnostics)d.append(element('p',x.message,'hint'));const go=element('button','View diagnostics','text-button');go.type='button';go.addEventListener('click',()=>{activateResult('diagnostics-tab');const first=$('diagnostics').querySelector(`[data-diagnostic-index="${result.diagnostics.indexOf(diagnostics[0])}"]`);if(first){first.focus({preventScroll:true});first.scrollIntoView({block:'center'});}else $('diagnostics-tab').focus();});d.append(go);section.append(d);}
      const technical=element('details');technical.append(element('summary','Source coordinates'),element('p',locationText(doc,a.span),'hint'));section.append(technical);
      const review=reviewButton(doc,a.span,'annotation','Add review note',a.role,a);if(review)section.append(review);
      if(index===0)inspector.append(section);else{const more=element('details');more.append(element('summary',`Overlapping tag · ${roles[a.role]}`),section);inspector.append(more);}
    }
    for(const entry of entries){const go=element('button',`View variation unit ${entry+1}`,'secondary');go.type='button';go.addEventListener('click',()=>{$('semantic-select').value=String(entry);$('semantic-select').dispatchEvent(new Event('change'));showResult('interpretation-tab');if(mode==='documents')documentView='interpretation-tab';$('interpretation-tab').focus();});inspector.append(go);}
  }
  function renderSource(target,doc,annotations){
    // Only the reading surface projects away main-text paragraph markers.
    // Offsets always advance by the ORIGINAL partition length, even when the
    // visible slice is empty. Source text, exports and reviews never use this projection.
    const edits=doc===main?mainTextDisplayEdits(doc.text):[];
    target.replaceChildren();let offset=0;for(const part of partition(doc,annotations)){const start=offset;offset+=part.text.length;
      const visible=displaySourceSlice(doc.text,start,offset,edits);
      if(!visible)continue;
      if(!part.tags.length){target.append(document.createTextNode(visible));continue;}
      const a=part.tags[0],button=element('button',visible,'semantic-tag');button.type='button';button.dataset.role=a.role;button.dataset.provisional=String(!!a.provisional);button.dataset.lexicalOnly=String(!!a.lexicalOnly);button.dataset.uncertain=String(part.tags.some(uncertain));button.setAttribute('aria-pressed','false');button.setAttribute('aria-controls','inspector-content');button.setAttribute('aria-label',`${roles[a.role]}: ${visible}${a.lexicalOnly?' · lexical recognition only':a.provisional?' · provisional syntax only':''}${part.tags.some(uncertain)?' · review needed':''}`);attachTagTooltip(button,part.tags,docs);button.addEventListener('click',e=>{hideTagTooltip();select(part.tags,button);if(e.pointerType==='touch'&&matchMedia('(max-width: 850px)').matches)goToInspector();});button.addEventListener('keydown',e=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key)||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return;const local=[...target.querySelectorAll('.semantic-tag')],i=local.indexOf(button),next=e.key==='Home'?local[0]:e.key==='End'?local.at(-1):local[i+(e.key==='ArrowRight'?1:-1)];if(next){e.preventDefault();next.focus();}});buttons.push({button,tags:part.tags,doc,start,end:offset});target.append(button);
    }
  }
  renderSource($('tagged-main'),main,mainText);renderSource($('tagged-app'),app,apparatus);reset();clear.onclick=()=>{returnToText();reset();};
  text($('tagged-app-title'),context.section?`Apparatus ${context.section===2?'II':'I'}`:'Critical apparatus');
  const units=result.semantics.entries.length,links=new Set(mainText.map(a=>a.entry)).size;
  const recovered=result.syntax.apparatus.fragments.flatMap(f=>f.framingRecovery??[]).filter(f=>f.status==='matched').length;
  const provisional=apparatus.some(a=>a.provisional),lexicalCount=apparatus.filter(a=>a.lexicalOnly).length;
  text($('tagged-coverage'),`${units} interpreted unit${units===1?'':'s'} · ${links} linked lemma${links===1?'':'s'}${provisional?` · ${recovered} provisional units`:''}${lexicalCount?` · ${lexicalCount} lexical-only sign${lexicalCount===1?'':'s'}`:''}`);
  text($('tagged-notice'),result.semantics.status==='not-configured'?'Source only: semantic interpretation is not available for this section. Syntax and diagnostics remain available.':result.semantics.status==='failed'?'Analysis failed. The original source remains available.':context.association==='inherited'?`Continuation candidate${corpus.selection?.record.continuationAnchor?.crossesPage?' from page '+corpus.selection.record.continuationAnchor.page:''} · passage association is not confirmed. Source parts remain separate; no inferred availability or cross-page lemma links.`:copy.annotationNotice);
  if(lexicalCount)text($('tagged-notice'),$('tagged-notice').textContent+' '+copy.lexicalNotice);
  if(provisional)text($('tagged-notice'),$('tagged-notice').textContent+' '+copy.provisionalNotice);
  const header=result.semantics.kopfleiste;$('tagged-header').hidden=!context.kopfleiste;$('tagged-header').open=false;text($('tagged-header-text'),context.kopfleiste?.text??'');text($('tagged-header-state'),header?`${header.syntax} notation · ${header.universe.state} availability. No inference from absent terms.`:'Original header only · availability not interpreted for this selection.');
  // Only offer the inspector when one actual rendered segment contains the
  // complete nonempty source span. A larger or untagged span stays in Source.
  return (doc,span)=>{
    const hit=span.start<span.end&&buttons.find(b=>b.doc===doc&&b.start<=span.start&&b.end>=span.end);
    return hit?()=>{select(hit.tags,hit.button);returnToText();}:null;
  };
}

function renderDiagnostics(result,issues=[]){
  const diags=$('diagnostics'),docs=[result.syntax.apparatus.source,result.syntax.mainText];diags.replaceChildren();
  const records=[...result.diagnostics,...issues.map(issue=>({code:'INTERCHANGE',severity:'error',message:`${issue.path} · ${issue.message}`}))];
  const counts=new Map();for(const d of records)counts.set(d.severity,(counts.get(d.severity)??0)+1);
  text($('diagnostics-summary'),records.length?`${records.length} finding${records.length===1?'':'s'} · ${[...counts].map(([severity,n])=>`${n} ${severity==='info'?'informational':severity+(n===1?'':'s')}`).join(' · ')}`:'No recorded diagnostics.');
  text($('diagnostic-count'),`(${records.length})`);
  for(const name of diagnosticGroups){
    const entries=records.map((d,index)=>({d,index})).filter(({d})=>diagnosticGroup(d.code)===name);if(!entries.length)continue;
    const group=element('section',undefined,'diagnostic-group');group.append(element('h4',`${name} (${entries.length})`));
    for(const {d,index} of entries){
      const card=element('article',undefined,`diagnostic ${d.severity}`);card.dataset.diagnosticIndex=String(index);card.tabIndex=-1;
      const heading=element('div',undefined,'diagnostic-heading');heading.append(element('span',d.severity,'diagnostic-severity'),element('strong',d.message));card.append(heading);
      const doc=d.span&&docs.find(doc=>idKey(doc.id)===idKey(d.span.source));
      if(doc&&validLocation(doc,d.span)){const excerpt=sourceText(doc,d.span);card.append(element('p',excerpt||'Position between characters','diagnostic-excerpt'));const actions=element('div',undefined,'diagnostic-actions');actions.append(sourceLink(doc,d.span,doc.role==='apparatus'?'View apparatus location':'View main-text location'));const inspect=sourceNavigation?.inspect(doc,d.span);if(inspect){const b=element('button','Inspect annotation','text-button');b.type='button';b.addEventListener('click',()=>{activateResult('tagged-tab');inspect();});actions.append(b);}card.append(actions);}
      const technical=element('details');technical.append(element('summary','Diagnostic details'),element('p',describe(d)+(doc&&validLocation(doc,d.span)&&doc.parentSpan?' · '+locationText(doc,d.span):''),'hint'));card.append(technical);group.append(card);
    }diags.append(group);
  }
}
function render(result,context){const run=result.syntax,a=run.apparatus; setupReviews(result,context);$('result').hidden=false;displayStatus($('run-status'),analysisStatus(result.semantics.status,run.status));const counts={matched:0,ambiguous:0,unmatched:0,incomplete:0};for(const f of a.fragments)if(Object.hasOwn(counts,f.status))counts[f.status]++;text($('summary'),`${counts.matched} matched · ${counts.ambiguous} ambiguous · ${counts.unmatched} unsupported · ${counts.incomplete} incomplete`);text($('syntax-stats'),`${a.steps} search steps · ${a.fragments.filter(f=>f.recovery).length} fragments with hierarchical recovery`);text($('raw-app'),a.source.text);text($('raw-main'),run.mainText.text);const container=$('fragments');container.replaceChildren();$('selected').hidden=true;const buttons=[];
  function inspect(f,index){buttons.forEach((b,i)=>b.setAttribute('aria-pressed',String(i===index)));$('selected').hidden=false;text($('fragment-title'),`Fragment ${index+1} · ${f.status} · ${locationText(a.source,f.span)}`);text($('fragment-raw'),sourceText(a.source,f.span));$('fragment-source').replaceChildren(sourceLink(a.source,f.span,'View fragment in source'));const trees=$('trees');trees.replaceChildren();function showCandidate(candidate,label){const box=element('div',undefined,'candidate');box.append(element('strong',label));const ul=element('ul',undefined,'tree');ul.append(tree(candidate,a.source));box.append(ul);trees.append(box);}if(!f.candidates.length)trees.append(element('p','No complete syntax tree. Original source and raw tokens are retained.','hint'));f.candidates.forEach((candidate,i)=>showCandidate(candidate,`Candidate ${i+1} of ${f.candidates.length}`));if(f.recovery){trees.append(element('h3','Hierarchical recovery (partial)'));for(const part of f.recovery){if(part.role==='separator')continue;trees.append(element('p',`${part.role}: ${sourceText(a.source,part.span)} · ${part.candidates.length} candidate(s)`,'hint'));part.candidates.forEach((c,i)=>showCandidate(c,`Recovered ${part.role} ${i+1}`));}}if(f.framingRecovery){trees.append(element('h3','Alternative framing — provisional syntax only'));for(const part of f.framingRecovery){if(['boundary','padding'].includes(part.status))continue;trees.append(element('p',`${part.status}: ${sourceText(a.source,part.span)}`,'hint'));part.candidates.forEach((c,i)=>showCandidate(c,`Provisional unit candidate ${i+1}`));for(const r of part.recovery??[])r.candidates.forEach((c,i)=>showCandidate(c,`Provisional ${r.role} candidate ${i+1}`));}}}
  a.fragments.forEach((f,i)=>{const b=element('button',undefined,'fragment');b.type='button';b.dataset.state=f.status;b.setAttribute('aria-pressed','false');b.append(element('span',f.status,'state'),element('span',sourceText(a.source,f.span)||'(empty)'));b.addEventListener('click',()=>inspect(f,i));buttons.push(b);container.append(b);});const first=a.fragments.findIndex(f=>!['boundary','padding'].includes(f.status));if(first>=0)inspect(a.fragments[first],first);else if(a.fragments.length)inspect(a.fragments[0],0);else container.append(element('p','No syntax fragments.','hint'));
  text($('app-count'),`(${a.tokens.length})`);text($('main-count'),`(${run.mainTokens.tokens.length})`);prepareTable($('app-tokens'),a.tokens,a.source);prepareTable($('main-tokens'),run.mainTokens.tokens,run.mainText);renderSemantics(result);sourceNavigation=buildSourceNavigation(result,renderTagged(result,context));renderDiagnostics(result);$('workspace-results-tab').disabled=false;showResult(mode==='documents'?documentView:'tagged-tab');showWorkspace('workspace-results-tab');
}
function downloadJson(json,filename){const url=URL.createObjectURL(new Blob([json],{type:'application/json;charset=utf-8'}));const a=element('a');a.href=url;a.download=filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
$('export-run').addEventListener('click',()=>{if(currentExport)downloadJson(currentExport.json,currentExport.filename);});
$('export-interchange').addEventListener('click',()=>{if(currentExport?.interchange?.status==='valid')downloadJson(currentExport.interchange.json,currentExport.filename.replace(/\.json$/,'-interchange.json'));});
// Joined-unit analysis is a separate, explicitly activated reading view. The
// standard record remains the source of reviews, navigation and interchange.
function renderContinuationAnalysis(main){
  const panel=$('continuation-analysis');panel.replaceChildren();panel.hidden=true;
  if(mode!=='documents'||!corpus.selection||corpus.selection.record.section!==1)return;
  const index=corpus.app.index,recordIndex=Number($('corpus-record').value);
  const joins=continuationsForRecord(index,recordIndex,profile);
  if(!joins.length)return;
  panel.hidden=false;panel.append(element('h3','Across the page or record break'),element('p','A possible continuation forms one grammatical unit. Compare the original pieces before analyzing them together.','hint'));
  for(const join of joins){
    const {view}=join,card=element('div',undefined,'continuation-card');panel.append(card);
    const pieces=element('div',undefined,'continuation-pieces');card.append(pieces);
    for(const segment of view.segments){
      const record=index.records[segment.record],part=element('div',undefined,'continuation-piece');
      const heading=element('div',undefined,'section-title');heading.append(element('strong',`Page ${record.page??'unknown'} · record ${segment.record+1}`));
      if(segment.record!==recordIndex){const go=element('button','Open record','text-button');go.type='button';go.addEventListener('click',()=>navigate(record.chapter,record.verse,segment.record));heading.append(go);}
      part.append(heading,element('p',sourceText(index.source,segment.original),'edition-text continuation-source'),element('p',`Original source [${segment.original.start}, ${segment.original.end})`,'hint'));pieces.append(part);
    }
    const action=element('button','Analyze as one unit','secondary'),output=element('div',undefined,'continuation-output');action.type='button';output.id=`continuation-output-${join.review.record}`;action.setAttribute('aria-controls',output.id);output.hidden=true;card.append(action,output);
    action.addEventListener('click',()=>{
      if(!output.hidden){output.hidden=true;output.replaceChildren();text(action,'Analyze as one unit');action.setAttribute('aria-expanded','false');return;}
      output.replaceChildren();output.hidden=false;text(action,'Close joined analysis');action.setAttribute('aria-expanded','true');
      try{
        // No asserted passage, main-text scope, complete-unit scope or page
        // header. A joined unit may span two different availability contexts.
        const empty=excerptDocument(main,makeSpan(main,0,0),'No asserted main-text context for joined analysis');
        const run=runSemanticWorkbench(empty,view.source,profile,references,undefined,undefined,1,undefined,undefined,undefined,editionBindings);
        if(['failed','not-configured'].includes(run.semantics.status))throw Error('Semantic rules unavailable for joined analysis.');
        const annotations=collectAnnotations(run,profile.semantics,structuralRoles,profile).apparatus;
        output.append(element('p','Joined interpretation · reading order not independently verified. Original records, reviews, exports and primary coverage are unchanged. No main-text alignment or Kopfleiste inference is attempted.','hint'));
        const selected=element('div','Select a tag to inspect its role and original location.','continuation-inspector');selected.setAttribute('aria-live','polite');
        // Partition each segment independently so a cross-seam annotation
        // never becomes a falsely contiguous original source span.
        const tagButtons=[];
        for(const segment of view.segments){
          const doc=excerptDocument(view.source,makeSpan(view.source,segment.start,segment.end),'Joined source segment');
          const clipped=annotations.flatMap(a=>{const start=Math.max(a.span.start,segment.start),end=Math.min(a.span.end,segment.end);return start<end?[{...a,span:makeSpan(doc,start-segment.start,end-segment.start),originalAnnotation:a}]:[];});
          const line=element('div',undefined,'continuation-piece');line.append(element('p',`Page ${index.records[segment.record].page??'unknown'}`,'hint'));
          const reading=element('div',undefined,'edition-text continuation-source');let offset=segment.start;
          for(const part of partition(doc,clipped)){
            const start=offset;offset+=part.text.length;
            if(!part.tags.length||!part.text.trim()){reading.append(document.createTextNode(part.text));continue;}
            const first=part.tags[0],button=element('button',part.text,'semantic-tag');button.type='button';button.dataset.role=first.role;button.dataset.uncertain='true';button.setAttribute('aria-pressed','false');button.setAttribute('aria-label',`${roles[first.role]}: ${part.text} · joined interpretation`);tagButtons.push(button);
            button.addEventListener('click',()=>{
              tagButtons.forEach(b=>b.setAttribute('aria-pressed',String(b===button)));selected.replaceChildren(element('strong',`${roles[first.role]} · ${part.text}`));
              for(const span of mapContextSpan(view,makeSpan(view.source,start,start+part.text.length)))selected.append(element('p',`Original source [${span.start}, ${span.end})`,'hint'));
              for(const tag of part.tags){const a=tag.originalAnnotation;selected.append(element('h4',roles[a.role]));
                for(const span of mapContextSpan(view,a.span)){const piece=view.segments.find(s=>s.original.start<=span.start&&span.end<=s.original.end);selected.append(element('p',`Page ${index.records[piece.record].page??'unknown'} · [${span.start}, ${span.end}) · ${sourceText(index.source,span)}`,'hint'));}
                for(const d of a.details){if(d.text)selected.append(element('p',`${d.label}: ${d.text}`));else if(d.value){const v=d.value;selected.append(element('p',`${d.label}: ${interpretationLabel(v.state)}${v.reason?' — '+v.reason:''}`));}}
              }
            });reading.append(button);
          }
          line.append(reading);output.append(line);
        }
        output.append(selected);
      }catch(e){output.replaceChildren(element('p',`Joined analysis unavailable: ${e.message}`,'hint'));}
    });action.setAttribute('aria-expanded','false');
  }
}
// Reconstruction is deliberately not another workbench run. Only hypothetical
// syntax is displayed; no virtual source is sent to semantic resolution, ordinary
// annotations, source navigation, coverage, or the standard interchange exporter.
function renderReconstructionAnalysis(run,context){
  const panel=$('reconstruction-analysis');panel.replaceChildren();panel.hidden=true;
  const baseline=run.syntax.apparatus,doc=baseline.source,activeProfile=profile,roleConfig=structuralRoles;
  if(context.section===2||baseline.status==='failed'||!baseline.profile)return;
  let anomalies;try{anomalies=inspectApparatusAnomalies(baseline,activeProfile);}catch{return;}
  if(!anomalies.length)return;
  const guardKinds=new Set(['unclosed-guard','unexpected-closer','conflicting-closer']);
  const labels={'unclosed-guard':'Unclosed delimiter','unexpected-closer':'Unexpected closing delimiter','conflicting-closer':'Conflicting closing delimiter','unrecognized-character':'Unrecognized character','uncertain-boundary':'Uncertain unit boundary'};
  panel.hidden=false;panel.append(element('h3','Source notation review'),element('p','The grammar found possible notation or transcription problems. These are review leads, not confirmed source errors. Compare with the printed edition.','hint'));
  for(const a of anomalies){
    const row=element('div',undefined,'reconstruction-anomaly');
    row.append(element('strong',labels[a.kind]),element('span',sourceText(doc,a.span),'edition-text reconstruction-sign'),sourceLink(doc,a.span,'Locate in source'));
    if(a.relatedSpan)row.append(sourceLink(doc,a.relatedSpan,'Related delimiter'));
    panel.append(row);
  }
  if(!anomalies.some(a=>guardKinds.has(a.kind)))return;
  const action=element('button','Search delimiter alternatives','secondary'),output=element('div',undefined,'reconstruction-output');
  action.type='button';action.setAttribute('aria-controls','reconstruction-output');action.setAttribute('aria-expanded','false');output.id='reconstruction-output';output.hidden=true;
  panel.append(action,output);
  let review,scopeIndex;
  function displayReview(){
    output.replaceChildren();
    const counts={complete:0,partial:0,ambiguous:0};for(const c of review.candidates)counts[c.match]++;
    const summary=element('p',`${review.candidates.length} unreviewed hypotheses · ${counts.complete} complete · ${counts.partial} partial · ${counts.ambiguous} ambiguous`,'reconstruction-summary');summary.setAttribute('role','status');output.append(summary);
    output.append(element('p',review.status==='truncated'?'Search reached an analysis limit. Other alternatives may exist.':review.status==='searched'?'Configured delimiter search completed. Other kinds of source defect or missing context may exist.':review.reason,'hint'));
    output.append(element('p','Only punctuation changes are proposed. A grammatical match is not a verified correction, and no hypothesis changes the original reading, primary coverage or normal exports.','hint'));
    const technical=element('details');technical.append(element('summary','Search details'),element('p',`${review.trials} trials · ${review.steps} parser steps · ${review.reason}`,'hint'));output.append(technical);
    if(!review.candidates.length)return;
    const select=element('select');select.id='reconstruction-candidate';const placeholder=element('option','Choose a hypothesis to compare');placeholder.value='';select.append(placeholder);
    const describeEdit=e=>`${e.operation==='insert'?'Insert':e.operation==='delete'?'Remove':'Replace'} ${e.original?JSON.stringify(e.original):''}${e.operation==='substitute'?' → ':''}${e.proposed?JSON.stringify(e.proposed):''} @ ${e.originalSpan.start}`.replace(/ {2,}/g,' ');
    review.candidates.forEach((c,i)=>{const option=element('option',`${i+1} · ${c.match} · ${c.edits.map(describeEdit).join('; ')}`);option.value=String(i);select.append(option);});
    const label=element('label','Hypothesis (search order, not ranked)');label.htmlFor=select.id;label.append(select);output.append(label);
    const detail=element('div',undefined,'reconstruction-detail');output.append(detail);
    select.addEventListener('change',()=>{
      detail.replaceChildren();if(select.value==='')return;
      try{displayCandidate(detail,review.candidates[Number(select.value)],Number(select.value)+1,describeEdit);}catch(e){detail.replaceChildren(element('p',`Hypothesis preview unavailable: ${e.message}`,'hint'));}
    });
  }
  function displayCandidate(detail,candidate,number,describeEdit){
    const edits=reconstructionEditViews(doc,candidate),virtual=candidate.parse.source;
    const own=scopeIndex.find(x=>x.candidateId===candidate.id).observations;
    const grammarRoles=grammarRoleMap(activeProfile.semantics),direct=roleConfig?projectStructuralRoles(candidate.parse,roleConfig):[];
    detail.append(element('h4',`Hypothesis ${number} · ${candidate.match} syntax · unreviewed`));
    const ledger=element('div',undefined,'reconstruction-ledger');
    for(const {edit,local} of edits){
      const row=element('div',undefined,'reconstruction-edit');row.append(element('strong',describeEdit(edit)),element('p',locationText(doc,local),'hint'),sourceLink(doc,local,'Locate original edit'));
      ledger.append(row);
    }
    detail.append(ledger);
    const original=element('div',undefined,'edition-text reconstruction-reading reconstruction-original');let cursor=0;
    for(const {edit,local} of edits){
      original.append(document.createTextNode(doc.text.slice(cursor,local.start)));
      if(local.start===local.end){const anchor=element('span',undefined,'reconstruction-anchor');anchor.setAttribute('aria-label',`Hypothetical insertion of ${edit.proposed}`);original.append(anchor);}
      else original.append(element('del',sourceText(doc,local),'reconstruction-removal'));
      cursor=local.end;
    }
    original.append(document.createTextNode(doc.text.slice(cursor)));detail.append(element('h4','Original source · proposed edit locations'),original);
    const preview=element('div',undefined,'edition-text reconstruction-reading reconstruction-virtual');
    const inspector=element('div','Select a recognized token to compare its grammatical scope across the retained hypotheses.','reconstruction-inspector');inspector.setAttribute('aria-live','polite');
    const buttons=[];
    for(const token of candidate.parse.tokens){
      const changes=edits.filter(e=>e.virtual.start<token.span.end&&token.span.start<e.virtual.end);
      if(changes.length){
        let at=token.span.start;
        for(const e of changes){const start=Math.max(e.virtual.start,token.span.start),end=Math.min(e.virtual.end,token.span.end);preview.append(document.createTextNode(virtual.text.slice(at,start)));const ins=element('ins',virtual.text.slice(start,end),'reconstruction-insertion');ins.title='Hypothetical character, not observed in the source';preview.append(ins);at=end;}
        preview.append(document.createTextNode(virtual.text.slice(at,token.span.end)));continue;
      }
      const mapped=mapReconstructionSpan(candidate,token.span),span=mapped[0],scope=span&&own.get(span.start);
      if(!token.raw.trim()||mapped.length!==1||!scope||scope.token.span.start!==span.start||scope.token.span.end!==span.end||span.end-span.start!==token.span.end-token.span.start){preview.append(document.createTextNode(token.raw));continue;}
      const role=[...scope.ancestry].reverse().map(n=>grammarRoles.get(n.rule)).find(Boolean)??'notation';
      const button=element('button',token.raw,'semantic-tag reconstruction-token');button.type='button';button.dataset.role=role;button.dataset.provisional='true';button.setAttribute('aria-pressed','false');button.setAttribute('aria-label',`${roles[role]}: ${token.raw} · hypothetical syntax`);buttons.push(button);preview.append(button);
      button.addEventListener('click',()=>{
        buttons.forEach(b=>b.setAttribute('aria-pressed',String(b===button)));
        const comparison=compareReconstructionScope(scopeIndex,span),selected=comparison.alternatives.find(x=>x.candidateIds.includes(candidate.id)),same=selected?.candidateIds.length??0,other=comparison.alternatives.reduce((n,x)=>n+x.candidateIds.length,0)-same;
        inspector.replaceChildren(element('strong',`${roles[role]} · ${token.raw}`),element('p','Hypothetical grammar only. The entire edit ledger above is a potential dependency; no semantic meaning or witness identity is established.','hint'),element('p',`${same} of ${review.candidates.length} retained hypotheses have this exact token and scope · ${other} different scope · ${comparison.abstentions.length} no comparable observation`,'reconstruction-support'),element('p',review.status==='truncated'?'Incomplete search; even unanimous support among retained alternatives is not a verified correction.':'Support compares parser hypotheses, not independent evidence.','hint'));
        const local=makeSpan(doc,span.start-(doc.parentSpan?.start??0),span.end-(doc.parentSpan?.start??0));inspector.append(element('p',locationText(doc,local),'hint'),sourceLink(doc,local,'Locate original token'));
        const tree=element('details');tree.append(element('summary','Grammatical scope and supporting alternatives'));
        for(const o of direct.filter(o=>o.span.start===token.span.start&&o.span.end===token.span.end))tree.append(element('p',`${o.role} — ${o.description}`,'hint'));
        for(const a of comparison.alternatives){const positions=a.candidateIds.map(id=>review.candidates.findIndex(c=>c.id===id)+1);tree.append(element('p',`Hypotheses ${positions.join(', ')}: ${a.scope.ancestry.map(n=>`${n.rule} (${n.originalSpans.map(s=>`[${s.start}, ${s.end})`).join(', ')||'virtual only'})`).join(' › ')}`,'hint'));}
        if(comparison.abstentions.length)tree.append(element('p',`No comparable observation: ${comparison.abstentions.map(id=>review.candidates.findIndex(c=>c.id===id)+1).join(', ')}`,'hint'));
        inspector.append(tree);
      });
    }
    detail.append(element('h4','Hypothetical source · candidate grammar only'),preview,element('p','Highlighted roles are from unique whole-unit grammar matches. Underlined insertions are hypothetical; untagged portions may remain unsupported.','hint'),inspector);
    const remaining=candidate.parse.fragments.filter(f=>['unmatched','ambiguous','incomplete'].includes(f.status));
    if(remaining.length){const unresolved=element('details');unresolved.open=true;unresolved.append(element('summary',`${remaining.length} remaining unsupported or ambiguous portion${remaining.length===1?'':'s'}`));for(const f of remaining){unresolved.append(element('p',`${f.status}: ${sourceText(virtual,f.span)}`,'edition-text reconstruction-residual'));}detail.append(unresolved);}
    if(reviewContext?.result===run){
      const button=element('button','Review this hypothesis','secondary review-action');button.type='button';detail.append(button,element('p','Saves a note against the original passage with the exact hypothetical edit ledger. It does not apply or approve the correction.','hint'));
      button.addEventListener('click',()=>openReview(doc,makeSpan(doc,0,doc.text.length),'source-span','',null,button,{status:'unreviewed-hypothesis',search:{status:review.status,reason:review.reason,trials:review.trials,steps:review.steps,limits:review.limits,candidateCount:review.candidates.length},candidate:{id:candidate.id,match:candidate.match,reviewStatus:candidate.reviewStatus,edits:candidate.edits,segments:candidate.segments,virtualText:virtual.text,fragments:candidate.parse.fragments.map(f=>({status:f.status,originalSpans:mapReconstructionSpan(candidate,f.span)}))}}));
    }
  }
  action.addEventListener('click',()=>{
    if(!output.hidden){output.hidden=true;action.setAttribute('aria-expanded','false');text(action,'Show delimiter alternatives');return;}
    output.hidden=false;action.setAttribute('aria-expanded','true');text(action,'Close delimiter alternatives');
    if(review)return;
    action.disabled=true;const busy=element('p','Searching bounded delimiter alternatives…','hint');busy.setAttribute('role','status');output.replaceChildren(busy);
    // Let the status paint first. A changed passage/profile invalidates the panel;
    // do not attach results to a stale selection. Search itself is synchronous and bounded.
    requestAnimationFrame(()=>setTimeout(()=>{
      if(!panel.contains(action))return;
      try{review=inspectReconstruction(doc,activeProfile);scopeIndex=review.candidates.map(c=>({candidateId:c.id,observations:reconstructionScopeObservations(c)}));displayReview();}
      catch(e){review=undefined;output.replaceChildren(element('p',`Delimiter search unavailable: ${e.message}`,'hint'));}
      finally{action.disabled=false;}
    },0));
  });
}

// Candidate links are deliberately shown outside the ordinary tagged main text.
// A selected review item does not modify the semantic run or standard exports.
// Availability review is deliberately separate from ordinary witness sets and exports.
function renderWitnessAnalysis(run,context){
  const panel=$('witness-analysis');panel.replaceChildren();panel.hidden=true;
  const header=run.semantics.kopfleiste,app=run.syntax.apparatus.source;
  if(context.section===2||!['complete','partial'].includes(run.semantics.status))return;
  const readingWitnesses=[];
  function evidence(e,entry,path){
    function attestation(a,p){readingWitnesses.push({entry,path:p,span:a.span,attestation:a});a.exclusions.forEach((v,i)=>attestation(v,`${p}.exclusions.${i}`));}
    e.attestations.forEach((a,i)=>attestation(a,`${path}.attestations.${i}`));
    e.linkedAttestations?.forEach((l,i)=>{readingWitnesses.push({entry,path:`${path}.linkedAttestations.${i}`,span:l.span,linked:l});});
    e.versionExclusions?.forEach((x,i)=>attestation(x.version,`${path}.versionExclusions.${i}.version`));
  }
  function reading(r,entry,path){evidence(r,entry,path);r.subreadings.forEach((v,i)=>reading(v,entry,`${path}.subreadings.${i}`));r.counterEvidence?.forEach((v,i)=>evidence(v,entry,`${path}.counterEvidence.${i}`));}
  run.semantics.entries.forEach((e,i)=>{if(e.syntax!=='matched')return;if(e.lemmaEvidence)evidence(e.lemmaEvidence,i,`entries.${i}.lemmaEvidence`);e.readings.forEach((r,j)=>reading(r,i,`entries.${i}.readings.${j}`));});
  if(!header&&!readingWitnesses.length)return;
  const candidates=v=>!v?[]:v.state==='resolved'?[v.selected]:v.candidates??[];
  const name=m=>`${m.witness.id.localId}${m.qualification?' ('+m.qualification+')':''}`;
  const memberList=s=>s.members.map(name).join(' · ')||'No established members';
  const labels={'conditionally-ineligible':'Possible exclusion for this passage','conflicting-evidence':'Competing evidence — review required','header-unavailable':'Excluded in page header','not-established':'Availability not established'};
  const blockers={'draft-availability-not-authoritative':'Passage extent evidence is draft','header-missing':'No page header','header-incomplete':'Page header is incomplete','header-universe-unresolved':'Header membership is unresolved','unexpanded-header-terms':'Header includes unexpanded terms','complete-unit-scope-not-established':'Complete variation-unit scope not established','remainder-policy-not-reviewed':'Remainder policy not reviewed','exclusive-substitution-scope-not-established':'Exclusive substitution scope not established'};
  const scope=s=>s.kind==='interval'?`${s.from.chapter}:${s.from.verse}–${s.through.chapter}:${s.through.verse}`:s.kind==='edition-wide'?'Edition-wide':'Scope unknown';
  panel.hidden=false;panel.append(element('h3','Witness and passage availability review'),element('p','Compare written page-header terms, group membership and passage-specific evidence. Membership is not proof of availability or testimony.','hint'));
  const action=element('button','Review witness evidence','secondary'),out=element('div',undefined,'alignment-output');action.type='button';out.hidden=true;out.id='witness-output';action.setAttribute('aria-controls',out.id);action.setAttribute('aria-expanded','false');panel.append(action,out);
  function selectField(parent,label,id,options){const wrap=element('label',label),sel=element('select');sel.id=id;for(const [v,t] of options){const o=element('option',t);o.value=String(v);sel.append(o);}wrap.append(sel);parent.append(wrap);return sel;}
  function note(parent,snapshot,span){if(!reviewContext)return;const b=element('button','Add witness review note','secondary');b.type='button';b.onclick=()=>openReview(app,span??makeSpan(app,0,app.text.length),span?'variation-unit':'passage','',null,b,null,null,snapshot);parent.append(b);}
  function originalLink(span,label){const parent=app.parentSpan;if(!parent||idKey(span.source)!==idKey(parent.source)||span.start<parent.start||span.end>parent.end)return element('span',`Original source [${span.start}, ${span.end})`,'hint');return sourceLink(app,makeSpan(app,span.start-parent.start,span.end-parent.start),label);}
  function sourceEvidence(parent,f){
    const detail=element('details',undefined,'reference-source-excerpt');detail.append(element('summary',`${f.siglum} · ${f.kind.replaceAll('-',' ')} · p. ${f.sourceLink.printedPages.map(x=>x??'?').join(', ')}`),element('p',f.note,'hint'));
    const loc=editionEvidence?.getRecord(f.source);if(loc){const p=loc.paragraphs.find(p=>p.id===f.source.paragraphId);if(p){detail.append(renderReferenceParagraph(p),element('p',`Source anchor: ${f.source.paragraphId} [${f.source.start}, ${f.source.end})`,'hint'));}}
    parent.append(detail);
  }
  function renderReview(){
    out.replaceChildren();const extent=availabilityEvidence&&references.length===1?availabilityEvidence:null;
    const rules=readSemanticRules(profile.semantics,profile);
    const review=extent?inspectAvailability(run,extent,references[0]):null,projection=extent&&rules?inspectAvailabilityReconciliation(run,extent,references[0],rules):null;
    const facts=new Map(extent?.assertions.map(a=>[a.id,a])??[]);
    const headerState=element('p',header?`${header.terms.length} written header terms · ${interpretationLabel(header.universe.state)} header universe${header.complete?'':' · incomplete'}`:'No independently established page header for this excerpt. Passage availability cannot be inferred.','hint');out.append(headerState);
    if(!projection||projection.status!=='draft-conditional-projection')out.append(element('p',projection?.status==='passage-not-established'?'Passage association is not established; no extent projection.':availabilityStatus??'Passage extent evidence unavailable. Header candidates are shown without extent reconciliation.','hint'));
    // Always permit inspection of an individual written header term, even if the whole header cannot be expanded.
    if(header?.terms.length){
      const selector=selectField(out,'Written header term','witness-header-term',header.terms.map((t,i)=>[i,`${t.raw} · ${t.notation}`]));const detail=element('div',undefined,'witness-detail');out.append(detail);
      const refresh=()=>{detail.replaceChildren();const i=Number(selector.value),t=header.terms[i];if(!t)return;
        detail.append(element('p',`${t.raw} · ${interpretationLabel(t.witness.state)} identity · original source [${t.span.start}, ${t.span.end})`,'hint'));
        for(const c of candidates(t.witness))detail.append(element('p',`${c.value.id.localId} · ${c.value.kind}`));
        if(t.membership){detail.append(element('h4','Membership candidates'));for(const [j,c] of candidates(t.membership).entries())detail.append(element('p',`${j+1}. ${c.value.complete?'Complete formula':'Incomplete formula'} · ${memberList(c.value)}`,'witness-members'));if(t.membership.reason)detail.append(element('p',t.membership.reason,'hint'));}
        const groups=projection?.groupTerms.filter(g=>g.term===i)??[];
        for(const g of groups){const defs=element('details');defs.append(element('summary','Passage-scoped group definitions'));for(const d of g.definitions)defs.append(element('p',`${scope(d.scope)} · ${d.applicability} · ${d.status}${d.complete?'':' · incomplete'} · ${d.source}`,'hint'));detail.append(defs);}
        for(const id of projection?.headerTerms[i]?.definitionIds??[]){const d=extent.headerDefinitions.find(x=>x.id===id);if(d)detail.append(element('p',`${d.note} · p. ${d.sourceLink.printedPages.map(x=>x??'?').join(', ')}`,'hint'));}
        note(detail,{kind:'header-term',authority:'draft-review',configuration:extent?{id:extent.id,version:extent.version}:null,header:header.input,term:t,groupDefinitions:groups});
      };selector.onchange=refresh;refresh();
    }
    if(readingWitnesses.length){
      const details=element('details');details.append(element('summary',`Reading and lemma witness notation (${readingWitnesses.length})`));out.append(details);
      const pick=selectField(details,'Written witness expression','witness-reading',readingWitnesses.map((r,i)=>[i,`${sourceText(app,r.span)} · unit ${r.entry+1}${r.linked?' · linked expression':''}`]));
      const item=element('div',undefined,'witness-detail');details.append(item);
      function refreshReading(){item.replaceChildren();const r=readingWitnesses[Number(pick.value)];if(!r)return;
        item.append(element('h4',sourceText(app,r.span)),sourceLink(app,r.span,'Locate written witness expression'));
        const set=r.linked?.witnessSet??r.attestation?.witnessSet;
        if(r.linked?.relation){item.append(element('p',`Linked relationship · ${interpretationLabel(r.linked.relation.state)}`,'hint'));for(const c of candidates(r.linked.relation))item.append(element('p',String(c.value)));}
        if(set){item.append(element('p',`Membership · ${interpretationLabel(set.state)}`,'hint'));for(const c of candidates(set))item.append(element('p',`${c.value.complete?'Complete formula':'Incomplete formula'} · ${memberList(c.value)}`,'witness-members'));if(set.reason)item.append(element('p',set.reason,'hint'));}
        const definitions=[];
        for(const a of r.linked?.parts??[r.attestation]){if(!a)continue;item.append(element('p',`${sourceText(app,a.span)} · ${interpretationLabel(a.witness.state)} identity`,'hint'));
          for(const c of candidates(a.witness)){item.append(element('p',`${c.value.id.localId} · ${c.value.kind}`));if(c.value.kind==='group')for(const ref of references)for(const g of ref.groups??[])if(idKey(g.group)===idKey(c.value.id)){const applicability=referenceScope(g.scope,ref.edition,run.semantics.completeMainTextPassage);definitions.push({group:g.group,scope:g.scope,applicability,status:g.status,source:g.source,complete:g.complete});}}
          for(const q of a.qualifications)item.append(element('p',`Qualification ${sourceText(app,q.span)} · ${interpretationLabel(q.meaning.state)}`,'hint'));
          item.append(element('p',`Passage availability · ${interpretationLabel(a.availability.state)}`,'hint'));
        }
        if(definitions.length){const def=element('details');def.append(element('summary','Passage-scoped group definitions'));for(const d of definitions)def.append(element('p',`${scope(d.scope)} · ${d.applicability} · ${d.status} · ${d.source}`,'hint'));item.append(def);}
        note(item,{kind:'reading-witness',authority:'draft-review',configuration:extent?{id:extent.id,version:extent.version}:null,expression:r,groupDefinitions:definitions},run.semantics.entries[r.entry].span);
      }pick.onchange=refreshReading;refreshReading();
    }
    if(projection?.candidates.length){
      out.append(element('h4','Passage-specific availability candidates'),element('p','Possible exclusions reflect draft extent restrictions only. Remaining candidates are not established available. The original page observations remain unchanged.','hint'));
      const choose=selectField(out,'Header candidate','witness-candidate',projection.candidates.map(c=>[c.candidateIndex,`Candidate ${c.candidateIndex+1} · ${c.members.length} members`]));
      const filter=selectField(out,'Show members','witness-filter',[['review','Possible exclusions and conflicts'],['all','All members'],['unavailable','Header exclusions']]);
      const summary=element('p',undefined,'hint'),holder=element('div',undefined,'alignment-output');out.append(summary,holder);
      function refreshCandidate(){holder.replaceChildren();const c=projection.candidates.find(c=>c.candidateIndex===Number(choose.value));if(!c)return;
        text(summary,`${c.conditionalExclusionIndices.length} possible exclusions · ${c.members.filter(m=>m.disposition==='conflicting-evidence').length} conflicts · ${c.headerUnavailableIndices.length} header exclusions · ${c.remainingReviewMemberIndices.length} remaining review candidates`);
        const rows=c.members.map((m,i)=>({m,i})).filter(({m})=>filter.value==='all'||(filter.value==='unavailable'?m.disposition==='header-unavailable':['conditionally-ineligible','conflicting-evidence'].includes(m.disposition)));
        if(!rows.length){holder.append(element('p','No members in this category.','hint'));return;}
        const pick=selectField(holder,'Witness member','witness-member',rows.map(({m,i})=>[i,`${name(m.member)} · ${labels[m.disposition]}`]));const detail=element('div',undefined,'witness-detail');holder.append(detail);
        function refreshMember(){detail.replaceChildren();const m=c.members[Number(pick.value)];if(!m)return;
          detail.append(element('h4',name(m.member)),element('p',labels[m.disposition]),element('p',`Page-header observation: ${m.member.availability} · terms: ${m.headerTerms.map(l=>header.terms[l.term].raw).join(', ')||'none'}`,'hint'));
          for(const id of m.extentAssertions){const fact=facts.get(id);if(fact)sourceEvidence(detail,fact);}
          for(const mention of m.explicitMentions)detail.append(originalLink(mention.span,'Locate explicit witness notation'));
          note(detail,{kind:'passage-member',authority:projection.authority,configuration:{id:extent.id,version:extent.version},header:header.input,candidateIndex:c.candidateIndex,member:m,assertions:m.extentAssertions.map(id=>facts.get(id)).filter(Boolean)});
        }pick.onchange=refreshMember;refreshMember();
      }choose.onchange=refreshCandidate;filter.onchange=refreshCandidate;refreshCandidate();
    }
    if(review?.observations.some(o=>o.attestations.length)){
      const rows=review.observations.filter(o=>o.attestations.length),details=element('details');details.append(element('summary',`Explicit witness notation · ${rows.length} extent observations`));
      for(const row of rows){const f=facts.get(row.assertionId);if(f)sourceEvidence(details,f);for(const a of row.attestations)details.append(originalLink(a.siglumSpan,`Locate ${row.siglum} in apparatus`));}
      out.append(details);
    }
    for(const r of projection?.remainders??[]){const detail=element('div',undefined,'witness-detail');detail.append(element('h4','Remainder notation · '+interpretationLabel(r.ordinaryState)),originalLink(r.span,'Locate written remainder'));for(const b of r.blockers)detail.append(element('p',blockers[b]??b,'hint'));note(detail,{kind:'remainder',authority:projection.authority,configuration:{id:extent.id,version:extent.version},header:header.input,remainder:r});out.append(detail);}
  }
  action.onclick=()=>{if(!out.hidden){out.hidden=true;action.setAttribute('aria-expanded','false');return;}out.hidden=false;action.setAttribute('aria-expanded','true');if(!out.childNodes.length){try{renderReview();}catch(e){out.replaceChildren(element('p','Witness review unavailable: '+e.message,'hint'));}}};
}

function renderAlignmentAnalysis(run,context){
  const panel=$('alignment-analysis');panel.replaceChildren();panel.hidden=true;
  if(context.section===2||!['complete','partial'].includes(run.semantics.status))return;
  const count=run.semantics.entries.filter(e=>e.lemma&&e.lemma.target.state!=='resolved').length;
  if(!count)return;
  const main=run.syntax.mainText,app=run.syntax.apparatus.source,activeProfile=profile;
  panel.hidden=false;
  panel.append(element('h3','Main-text alignment review'),element('p',`${count} lemma target${count===1?'':'s'} still require interpretation. Compare the written lemma or variant with possible main-text locations.`,'hint'));
  const action=element('button','Compare main-text candidates','secondary'),output=element('div',undefined,'alignment-output');
  action.type='button';output.id='alignment-output';output.hidden=true;action.setAttribute('aria-controls',output.id);action.setAttribute('aria-expanded','false');panel.append(action,output);
  let review,ordinal;
  const contextLabel=value=>({'within':'Within neighbouring bounds','outside':'Outside neighbouring bounds','not-constrained':'No applicable start bounds'}[value]??value);
  const candidateLabel=value=>({'relaxed-same-order':'Relaxed same-order comparison','relaxed-reordered':'Reordered word sequence','single-scalar-difference':'One-character difference'}[value]??value);
  const link=(doc,w,label)=>sourceLink(doc,alignmentReviewLocalSpan(doc,w),label);
  function writtenRow(doc,w,label,detail){
    const row=element('div',undefined,'alignment-location');row.append(element('span',w.text||'Word boundary','edition-text'),element('span',detail??'','hint'),link(doc,w,label));return row;
  }
  function targetView(parent,target,label){
    parent.append(element('h4',label));
    const observations=target.kind==='segments'?target.segments:[target.anchor];
    const spans=observations.map(w=>alignmentReviewLocalSpan(main,w)).sort((a,b)=>a.start-b.start);
    const line=element('div',undefined,'edition-text alignment-main-preview');let at=0;
    for(const span of spans){if(span.start<at)throw Error('Overlapping alignment target');line.append(document.createTextNode(main.text.slice(at,span.start)));const mark=element('mark',sourceText(main,span),'alignment-hypothesis-mark');if(span.start===span.end){mark.classList.add('alignment-boundary');mark.setAttribute('aria-label','Proposed insertion boundary');}line.append(mark);at=span.end;}
    line.append(document.createTextNode(main.text.slice(at)));parent.append(line);
    observations.forEach((w,i)=>parent.append(writtenRow(main,w,`Locate ${label.toLowerCase()} ${i+1}`,target.kind==='segments'?`Segment ${i+1} of ${observations.length}`:'Insertion boundary')));
  }
  function windowList(parent,w){
    if(w.status!=='complete'){parent.append(element('p',w.reason,'hint'));return;}
    const box=element('details');box.append(element('summary',`Other word comparisons (${w.candidates.length})`));
    if(!w.candidates.length)box.append(element('p','No candidates under this comparison.','hint'));
    else for(const candidate of w.candidates){
      const row=writtenRow(main,candidate.main,'Locate comparison',`${candidateLabel(candidate.kind)} · ${contextLabel(candidate.context)}`);
      if(candidate.words.length){const pairs=element('p',candidate.words.map(x=>`${x.apparatus.text} → ${x.main.text}`).join(' · '),'hint');row.append(pairs);}
      box.append(row);
    }
    box.append(element('p','Word similarity is not proof of a lemma target or a transcription error.','hint'));parent.append(box);
  }
  function checkView(parent,check,i){
    const card=element('div',undefined,'alignment-endpoint');card.append(element('h4',`Written endpoint ${i+1}`),writtenRow(app,check.query,'Locate written words'));
    if(check.marker)card.append(writtenRow(app,check.marker,'Locate occurrence marker',`Requested occurrence: ${check.ordinal??'not established'}`));
    if(check.ordinalStatus==='disagree')card.append(element('p','The two counting methods disagree. No ordinal target has been selected.','alignment-warning'));
    for(const ledger of check.comparisons){
      const details=element('details');details.open=check.marker!==null;
      const label=ledger.mode==='exact'?'Exact written comparison':ledger.mode==='configured'?'Configured word comparison':'Legacy guard comparison';
      details.append(element('summary',ledger.status==='complete'?`${label} · ${ledger.occurrences.length} occurrence${ledger.occurrences.length===1?'':'s'}`:`${label} · limited`));
      if(ledger.status==='limited')details.append(element('p',ledger.reason,'hint'));
      else{
        if(!ledger.occurrences.length)details.append(element('p','No matching occurrence.','hint'));
        if(check.marker&&!ledger.requestedOccurrence)details.append(element('p','Requested occurrence is unavailable.','hint'));
        for(const [j,w] of ledger.occurrences.entries()){
          const requested=ledger.requestedOccurrence===w;
          const row=writtenRow(main,w,'Locate occurrence',`Occurrence ${j+1}${requested?' · requested':''} · ${contextLabel(w.context)}`);
          if(requested)row.classList.add('alignment-requested');details.append(row);
        }
      }
      card.append(details);
    }
    windowList(card,check.windows);parent.append(card);
  }
  function display(){
    output.replaceChildren();const hypotheses=new Map(ordinal.hypotheses.map(h=>[h.entry,h]));
    const summary=element('p',`${review.reviews.length} unresolved or ambiguous targets · ${hypotheses.size} conditional ordinal hypotheses`,'alignment-summary');summary.setAttribute('role','status');output.append(summary,element('p',review.scope==='asserted-complete-passage'?'Comparison uses the indexed complete main-text passage. Occurrences are counted before applying neighbouring start bounds.':'Excerpt only: complete-passage ordinal hypotheses are not available.','hint'));
    if(!review.reviews.length){output.append(element('p','No supported alignment review for this selection.','hint'));return;}
    const label=element('label','Variation unit'),select=element('select');select.id='alignment-entry';const first=element('option','Choose a lemma or implicit reading');first.value='';select.append(first);
    for(const row of review.reviews){const e=run.semantics.entries[row.entry],caption=row.lemma.text||sourceText(app,e.span);const o=element('option',`${row.entry+1}. ${caption.trim().slice(0,100)}${hypotheses.has(row.entry)?' · conditional ordinal':''}`);o.value=String(row.entry);select.append(o);}
    label.append(select);output.append(label);const detail=element('div',undefined,'alignment-detail');output.append(detail);
    select.addEventListener('change',()=>{
      detail.replaceChildren();const row=review.reviews.find(r=>String(r.entry)===select.value);if(!row)return;
      try{
        const entry=run.semantics.entries[row.entry];detail.append(element('h4',row.notation==='explicit'?'Written lemma':'Implicit lemma · variation unit'),element('div',row.lemma.text||sourceText(app,entry.span),'edition-text alignment-written'),sourceLink(app,entry.span,'Locate original variation unit'),element('p',row.reason,'hint'));
        const bound=element('details');bound.append(element('summary',`Neighbouring lemma evidence · ${row.bounds.status}`));for(const [name,anchor] of [['Previous',row.bounds.previous],['Following',row.bounds.following]])if(anchor){bound.append(element('h4',name+' independently resolved lemma'),writtenRow(app,anchor.lemma,'Locate neighbouring lemma'),writtenRow(main,anchor.main,'Locate neighbouring main text'));}detail.append(bound);
        const hypothesis=hypotheses.get(row.entry);
        if(hypothesis){const card=element('div',undefined,'alignment-hypothesis');card.append(element('strong','Conditional ordinal alignment'),element('p','If configured single-word equivalents are counted when the exact ledger is empty, the following complete target is possible. The Genesis convention still needs scholarly verification.','hint'));
          targetView(card,hypothesis.target,'Candidate lemma target');
          for(const marker of hypothesis.dependentMarkers)card.append(writtenRow(app,marker,'Locate dependent marker'));
          for(const target of hypothesis.readingTargets){card.append(writtenRow(app,target.source,'Locate dependent reading'));targetView(card,target.target,'Dependent reading target');}
          detail.append(card);
        }
        if(row.kind==='deferred')detail.append(element('p',row.deferredReason,'alignment-warning'));
        else if(row.kind==='explicit')row.checks.forEach((check,i)=>checkView(detail,check,i));
        else{detail.append(writtenRow(app,row.query,'Locate implicit reading words'));windowList(detail,row.windows);}
        if(reviewContext?.result===run){const b=element('button','Review this alignment','secondary review-action');b.type='button';detail.append(b,element('p','The note retains the candidate evidence and original source coordinates. It does not activate a rule or select a target.','hint'));b.addEventListener('click',()=>openReview(app,entry.span,'variation-unit','',null,b,null,{status:'unreviewed-candidates',scope:review.scope,review:row,ordinalHypothesis:hypothesis??null}));}
      }catch(e){detail.replaceChildren(element('p',`Alignment comparison unavailable: ${e.message}`,'hint'));}
    });
  }
  action.addEventListener('click',()=>{
    const show=output.hidden;output.hidden=!show;action.setAttribute('aria-expanded',String(show));text(action,show?'Close main-text comparison':'Compare main-text candidates');if(!show||review)return;
    try{const rules=readSemanticRules(activeProfile.semantics,activeProfile);if(!rules)throw Error('No semantic alignment rules');review=inspectAlignment(run,rules);ordinal=inspectOrdinalAlignment(run,rules);display();}
    catch(e){review=undefined;output.replaceChildren(element('p',`Alignment comparison unavailable: ${e.message}`,'hint'));}
  });
}

function parseCurrent(){
  if($('parse').disabled||!profile)return;invalidate();const revision=`browser-run-${++runNumber}`;
  try{
    const inputs=mode==='documents'?[{status:'complete',source:corpus.selection.mainText},{status:'complete',source:corpus.selection.apparatus}]:fields.map(f=>ingest(f,revision));
    if(inputs.some(r=>r.status==='failed')){text($('input-status'),inputs.filter(r=>r.status==='failed').flatMap(r=>r.diagnostics.map(d=>`${r.metadata.role}: ${describe(d)}`)).join('; '));text($('run-status'),'Input could not be read');$('run-status').dataset.state='failed';return;}
    if(inputs.some(r=>r.source.text.length>MAX_TEXT)){text($('input-status'),`Preview limit: ${MAX_TEXT} UTF-16 code units per source. Original inputs unchanged.`);return;}
    const r=mode==='documents'?corpus.selection.record:null;
    const context={mode,locator:mode==='documents'?corpus.selection.locator:$('locator').value,...(r?{passage:{edition:profile.edition,work:profile.documentLayout.work,chapter:r.chapter,verse:r.verse},page:r.page,section:r.section,association:r.association,...(r.kopfleiste?{kopfleiste:{span:r.kopfleiste,text:sourceText(corpus.app.index.source,r.kopfleiste)}}:{})}:{})};
    const run=runSemanticWorkbench(inputs[0].source,inputs[1].source,profile,references,r?.association==='explicit'?context.passage:undefined,undefined,r?.section,r?.association==='explicit'?'complete-passage':undefined,r?.association==='explicit'?context.kopfleiste:undefined,undefined,editionBindings);
    currentExport={json:diagnosticExport(run,profile,references,context),filename:r?`astags-${profile.documentLayout.work.toLowerCase().replace(/[^a-z0-9]+/g,'-')}-${r.chapter}-${r.verse}-app-${r.section}-${r.span.start}.json`:`astags-excerpt-${runNumber}.json`};
    currentExport.interchange=createInterchange(run,profile,references,context,editionBindings);
    text($('result-heading'),context.passage?`${context.passage.work} ${context.passage.chapter}:${context.passage.verse}`:context.locator||'Manual excerpt');text($('result-locator'),context.passage?`${$('edition-name').textContent} · Apparatus ${r.section===2?'II':'I'} · Page ${r.page??'unknown'}${r.association==='inherited'?' · Continuation candidate':''}`:$('edition-name').textContent);render(run,context);renderContinuationAnalysis(inputs[0].source);renderReconstructionAnalysis(run,context);renderAlignmentAnalysis(run,context);renderWitnessAnalysis(run,context);$('export-run').disabled=false;
    const interchange=currentExport.interchange;
    $('export-interchange').disabled=interchange.status!=='valid';
    if(interchange.status==='valid'){
      const {ambiguous,unresolved}=interchange.validation.interpretations;
      text($('interchange-status'),`Interchange validated · ${ambiguous+unresolved} unresolved/ambiguous interpretations · not scholarly verification`);
    }else{
      text($('interchange-status'),'Interchange unavailable · see Diagnostics');
      renderDiagnostics(run,interchange.issues);
    }
    text($('run-metadata'),[`${profile.id} · ${profile.version}`, ...(run.semantics.qualificationEvidence?[`Qualification evidence: ${run.semantics.qualificationEvidence}`]:[]), ...(run.semantics.manuscriptEvidence?[`Manuscript evidence: ${run.semantics.manuscriptEvidence}`]:[]), ...(run.semantics.versionEvidence?[`Version evidence: ${run.semantics.versionEvidence}`]:[]), ...(run.semantics.citationEvidence?[`Citation evidence: ${run.semantics.citationEvidence}`]:[]), ...(run.semantics.operationEvidence?[`Operation evidence: ${run.semantics.operationEvidence}`]:[]), ...(run.semantics.compoundEvidence?[`Compound evidence: ${run.semantics.compoundEvidence}`]:[]), ...(run.semantics.editorialEvidence?[`Editorial evidence: ${run.semantics.editorialEvidence}`]:[]), ...(mode==='documents'?[`Apparatus page: ${corpus.selection.record.page??'unknown'}`,...(context.kopfleiste?[`Kopfleiste: ${context.kopfleiste.text}`]:[])]:[]), ...inputs.map(({source:s})=>`${s.role}: ${s.provenance.origin}${s.provenance.locator?' · '+s.provenance.locator:''}${s.parentSpan?' · parent span ['+s.parentSpan.start+', '+s.parentSpan.end+')':''}`)].join('\n'));

  }catch(e){invalidate();text($('input-status'),`Analysis failed: ${e.message}`);text($('run-status'),'Failed');$('run-status').dataset.state='failed';}
}
$('parse').addEventListener('click',()=>{parseCurrent();if(!$('result').hidden)$('result-heading').focus();});
$('reparse').addEventListener('click',()=>{parseCurrent();if(!$('result').hidden)$('reparse').focus();});
$('result-tabs').addEventListener('click',e=>{const b=e.target.closest('[role=tab]');if(b&&mode==='documents')documentView=b.id;});
$('result-tabs').addEventListener('keydown',()=>{if(mode==='documents')documentView=$('result-tabs').querySelector('[aria-selected=true]').id;});
if(hosted){$('manual-panel').querySelector('.hint').textContent='Enter an excerpt for analysis in your browser. Manual excerpts are not submitted for review.';$('individual-files').hidden=true;$('profile').querySelector('[value=custom]').remove();$('profile').disabled=true;for(const f of fields){f.file.disabled=true;f.file.closest('.file-actions').hidden=true;}for(const id of ['corpus-main','corpus-app','custom'])$(id).disabled=true;}
fields.forEach(updateFile);setMode('documents');builtin();
