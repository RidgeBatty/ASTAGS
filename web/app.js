import { ingestText, ingestUtf8, loadSyntaxProfile, runWorkbench, sourceText, indexDocument, selectPassage } from '../dist/core/index.js';
const $ = id => document.getElementById(id);
const MAX_BYTES = 64 * 1024, MAX_TEXT = 16000, MAX_CORPUS_BYTES = 8 * 1024 * 1024;
let profile, profileEpoch = 0, mode = 'documents', runNumber = 0;
const fields = [
  {role:'main-text', text:$('main-text'), file:$('main-file'), clear:$('main-clear'), info:$('main-info'), bytes:null, name:'', epoch:0, synthetic:false},
  {role:'apparatus', text:$('apparatus'), file:$('app-file'), clear:$('app-clear'), info:$('app-info'), bytes:null, name:'', epoch:0, synthetic:false}
];
const corpus = {epoch:0, serial:0, main:null, app:null, selection:null, pending:new Set(), errors:{}, records:[]};
const text = (el,value) => { el.textContent = value; };
function element(tag,value,cls){const node=document.createElement(tag);if(value!==undefined) text(node,value);if(cls)node.className=cls;return node;}
function describe(d){return `${d.severity.toUpperCase()} · ${d.code}: ${d.message}${d.span?` · ${d.span.source.localId} [${d.span.start}, ${d.span.end})`:''}${d.byteOffset!==undefined?` (byte ${d.byteOffset})`:''}${d.utf16Offset!==undefined?` (UTF-16 ${d.utf16Offset})`:''}`;}
function invalidate(){ $('result').hidden=true; text($('run-status'),'Not run'); delete $('run-status').dataset.state; text($('summary'),'Run the parser to inspect syntax fragments and diagnostics.'); text($('input-status'),''); }
function canParse(){
  const ready = mode === 'documents' ? !!corpus.selection && !corpus.pending.size : !fields.some(f=>f.loading) && !!(fields[1].bytes || fields[1].text.value.trim());
  $('parse').disabled = !profile || !ready;
}
function setMode(next){
  mode=next; $('mode-documents').checked=next==='documents'; $('mode-manual').checked=next==='manual';
  $('corpus-panel').hidden=next!=='documents'; $('manual-panel').hidden=next!=='manual';
  invalidate(); canParse();
}
for(const next of ['documents','manual']) $('mode-'+next).addEventListener('change',()=>setMode(next));
function metadata(field,revision){return {id:{edition:profile.edition,kind:'source',localId:`${revision}:${field.role}`},role:field.role,provenance:{origin:field.bytes?`local file: ${field.name}`:field.synthetic?'bundled synthetic example':'browser text field',rights:field.synthetic?'synthetic':'unknown',...($('locator').value?{locator:$('locator').value}:{})},formatting:{status:'not-provided'}};}
function ingest(field,revision){const m=metadata(field,revision);return field.bytes?ingestUtf8(field.bytes,m):ingestText(field.text.value,m);}
function updateFile(f){
  f.text.readOnly=!!f.bytes; f.clear.disabled=!f.bytes&&!f.loading;
  if(f.bytes&&profile){const r=ingest(f,'preview');f.text.value=r.status==='complete'?r.source.text:'';text(f.info,r.status==='complete'?`${f.name} · ${f.bytes.length} bytes retained · read-only preview`:`${f.name} · ${r.diagnostics.map(describe).join('; ')} · original bytes retained`);}
  else if(f.bytes){f.text.value='';text(f.info,`${f.name} · bytes retained; select a valid profile to preview`);}
  else if(!f.loading)text(f.info,'Text field input · no original byte encoding claimed');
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
function resetCorpus(){corpus.epoch++;corpus.main=null;corpus.app=null;corpus.pending.clear();corpus.errors={};$('corpus-main').value='';$('corpus-app').value='';refreshCorpus();}
function refreshCorpus(){
  clearSelection();corpus.records=[];options('corpus-chapter',[]);options('corpus-verse',[]);options('corpus-record',[]);
  for(const key of ['main','app']){const d=corpus[key];text($(`corpus-${key}-info`),corpus.errors[key]??(corpus.pending.has(key)?'Reading…':d?`${d.name} · ${d.bytes.length} bytes retained`:'No file selected'));}
  const available=!!profile?.documentLayout;$('corpus-main').disabled=!available;$('corpus-app').disabled=!available;
  if(!available){text($('corpus-status'),'Selected profile has no supported full-document layout. Use Manual excerpt.');return;}
  if(corpus.pending.size){text($('corpus-status'),'Reading local documents…');return;}
  if(Object.keys(corpus.errors).length){text($('corpus-status'),'A document could not be loaded. Select a replacement file.');return;}
  if(!corpus.main||!corpus.app){text($('corpus-status'),'Choose both full documents.');return;}
  const {main,app}=corpus;
  const errors=[...main.index.diagnostics,...app.index.diagnostics].filter(d=>d.severity==='error');if(errors.length){text($('corpus-status'),errors.map(describe).join('; '));return;}
  corpus.records=app.index.records.map((r,i)=>({r,i})).filter(({r})=>r.chapter&&r.verse&&['passage','continuation'].includes(r.kind));
  const selectable=corpus.records.filter(({r})=>!r.throughVerse);
  const chapters=[...new Set(selectable.map(({r})=>r.chapter))].sort((a,b)=>Number(a)-Number(b));options('corpus-chapter',chapters.map(c=>[c,c]));
  text($('corpus-status'),`${selectable.length} single-verse records · ${corpus.records.length-selectable.length} range records not selectable · ${main.index.diagnostics.length+app.index.diagnostics.length} document diagnostics`);
}
for(const [key,role] of [['main','main-text'],['app','apparatus']]){
  let request=0;const id='corpus-'+key;
  $(id).addEventListener('change',async()=>{
    const file=$(id).files[0];if(!file)return;const epoch=corpus.epoch,seq=++request;
    corpus[key]=null;delete corpus.errors[key];corpus.pending.add(key);refreshCorpus();
    try{
      if(!profile?.documentLayout)throw Error('Select a profile with a supported document layout first');
      if(file.size>MAX_CORPUS_BYTES)throw Error('Full document exceeds 8 MiB');
      const bytes=new Uint8Array(await file.arrayBuffer());if(epoch!==corpus.epoch||seq!==request)return;
      const metadata={id:{edition:profile.edition,kind:'source',localId:`local-document-${++corpus.serial}:${role}`},role,provenance:{origin:`local file: ${file.name}`,rights:'unknown'},formatting:{status:'not-provided'}};
      const r=ingestUtf8(bytes,metadata);if(r.status==='failed')throw Error(r.diagnostics.map(describe).join('; '));
      corpus[key]={name:file.name,bytes:r.original.bytes,index:indexDocument(r.source,profile)};
    }catch(e){if(epoch===corpus.epoch&&seq===request){corpus.errors[key]=`Cannot index ${file.name}: ${e.message}`;$(id).value='';}}
    finally{if(epoch===corpus.epoch&&seq===request){corpus.pending.delete(key);refreshCorpus();}}
  });
}
$('corpus-chapter').addEventListener('change',()=>{
  clearSelection();options('corpus-record',[]);
  const verses=[...new Set(corpus.records.filter(({r})=>!r.throughVerse&&r.chapter===$('corpus-chapter').value).map(({r})=>r.verse))].sort((a,b)=>Number(a)-Number(b));
  options('corpus-verse',verses.map(v=>[v,v]));
});
$('corpus-verse').addEventListener('change',()=>{
  clearSelection();const records=corpus.records.filter(({r})=>!r.throughVerse&&r.chapter===$('corpus-chapter').value&&r.verse===$('corpus-verse').value);
  const select=options('corpus-record',records.map(({r,i})=>[String(i),`${r.section===2?'II':'I'} · p. ${r.page??'?'} · ${r.association==='inherited'?'continuation candidate':'explicit'} · offset ${r.span.start}`]));
  if(records.length===1){select.value=String(records[0].i);chooseRecord();}
});
function chooseRecord(){
  clearSelection();const value=$('corpus-record').value;if(!value||!corpus.main||!corpus.app)return;
  try{const chosen=selectPassage(corpus.main.index,corpus.app.index,Number(value));corpus.selection=chosen;
    const r=chosen.record,header=r.kopfleiste?sourceText(corpus.app.index.source,r.kopfleiste):'No Kopfleiste recorded on this page';
    text($('selection-status'),`${chosen.locator} · page ${r.page??'?'} · ready to parse`);
    text($('document-main'),chosen.mainText.text);text($('document-app'),chosen.apparatus.text);
    text($('corpus-context'),`${chosen.locator} · page ${r.page??'?'}\n${header}\nMain text source span: [${chosen.mainText.parentSpan.start}, ${chosen.mainText.parentSpan.end})\nApparatus source span: [${chosen.apparatus.parentSpan.start}, ${chosen.apparatus.parentSpan.end})`);$('document-preview').hidden=false;
  }catch(e){text($('selection-status'),e.message);}canParse();
}
$('corpus-record').addEventListener('change',chooseRecord);
function beginProfile(){profile=undefined;resetCorpus();fields.forEach(updateFile);text($('edition-name'),'No active profile');invalidate();canParse();}
function selectProfile(raw){
  const r=loadSyntaxProfile(raw);
  if(r.status==='failed'){profile=undefined;text($('profile-status'),r.diagnostics.map(describe).join('; '));text($('edition-name'),'Invalid profile');$('settings').open=true;}
  else{profile=r.profile;text($('edition-name'),$('profile').value==='genesis'?`Göttingen Genesis · draft ${profile.version}`:`${profile.id} · ${profile.version}`);text($('profile-status'),`${profile.status} profile · reference data not resolved`);
    const framing=profile.grammar.framing,boundary=profile.lexicalRules.find(r=>r.id===framing?.boundaryRuleId);
    text($('framing-info'),boundary?`Structural framing follows the profile's ${JSON.stringify(boundary.match.value)} boundary convention${framing.boundaryContext==='padding-or-edge'?' with whitespace/edge context':''}, outside configured guards. A syntax boundary is not a verified semantic variation unit.`:'This profile treats input as one entry.');}
  fields.forEach(updateFile);refreshCorpus();canParse();
}
async function builtin(){const epoch=++profileEpoch;beginProfile();text($('profile-status'),'Loading profile…');try{const response=await fetch('../profiles/drafts/genesis.json',{cache:'no-store'});if(!response.ok)throw Error(`HTTP ${response.status}`);const raw=await response.text();if(epoch===profileEpoch)selectProfile(raw);}catch(e){if(epoch===profileEpoch)text($('profile-status'),`Cannot load built-in profile: ${e.message}`);}finally{if(epoch===profileEpoch){$('profile').disabled=false;$('example').disabled=false;}}}
$('profile').addEventListener('change',()=>{profileEpoch++;beginProfile();$('custom-wrap').hidden=$('profile').value!=='custom';if($('profile').value==='genesis')builtin();else{text($('profile-status'),'Choose a local profile JSON file.');$('custom').value='';}});
$('custom').addEventListener('change',async()=>{const file=$('custom').files[0];if(!file)return;const epoch=++profileEpoch;beginProfile();if(file.size>MAX_BYTES){text($('profile-status'),'Profile exceeds the local preview size limit.');return;}try{const raw=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());if(epoch===profileEpoch)selectProfile(raw);}catch(e){if(epoch===profileEpoch)text($('profile-status'),`Cannot load profile: ${e.message}`);}});
$('locator').addEventListener('input',invalidate);
$('example').addEventListener('click',()=>{fields.forEach(detach);fields.forEach(f=>f.synthetic=true);fields[0].text.value='λόγος ἀγαθός φωνή';fields[1].text.value='λόγος ἀγαθός] ῥῆμα 11 22; φωνή 33 | φωνή] ἦχος 44 |';$('locator').value='Synthetic demonstration';setMode('manual');if($('profile').value!=='genesis'||!profile){$('profile').value='genesis';$('custom-wrap').hidden=true;builtin();}});
function tree(node,doc){const li=element('li');li.append(element('strong',node.rule),document.createTextNode(` [${node.span.start}, ${node.span.end})`));if(node.children.length){const ul=element('ul');for(const child of node.children){if(child.kind==='node')ul.append(tree(child.node,doc));else ul.append(element('li',`${JSON.stringify(sourceText(doc,child.span))} [${child.span.start}, ${child.span.end})`,'leaf'));}li.append(ul);}return li;}
function tokenTable(target,tokens){const table=element('table'),head=element('thead'),row=element('tr');for(const title of ['#','Raw token','Kind / lexical rule','UTF-16 span','Comparison'])row.append(element('th',title));head.append(row);table.append(head);const body=element('tbody');tokens.forEach((t,i)=>{const tr=element('tr');[String(i+1),JSON.stringify(t.raw),`${t.kind} / ${t.ruleId??'—'}`,`[${t.span.start}, ${t.span.end})`,JSON.stringify(t.comparison?.map(c=>c.text).join('')??t.raw)].forEach((value,j)=>tr.append(element('td',value,j===1||j===4?'raw-token':undefined)));body.append(tr);});table.append(body);target.replaceChildren(table);}
function prepareTable(target,tokens){const details=target.closest('details');target.replaceChildren();let rendered=false;function show(){if(details.open&&!rendered){tokenTable(target,tokens);rendered=true;}}details.ontoggle=show;show();}
function render(run){const a=run.apparatus; $('result').hidden=false;text($('run-status'),run.status==='complete'?'Syntax matched':run.status==='partial'?'Partial syntax':'Failed');$('run-status').dataset.state=run.status;const counts={matched:0,ambiguous:0,unmatched:0,incomplete:0};for(const f of a.fragments)if(Object.hasOwn(counts,f.status))counts[f.status]++;text($('summary'),`${counts.matched} matched · ${counts.ambiguous} ambiguous · ${counts.unmatched} unsupported · ${counts.incomplete} incomplete · ${a.steps} search steps · not semantic validation`);if(a.source.parentSpan)text($('summary'),$('summary').textContent+` · Original apparatus offset ${a.source.parentSpan.start} (add to displayed spans)`);text($('raw-app'),a.source.text);text($('raw-main'),run.mainText.text);const container=$('fragments');container.replaceChildren();$('selected').hidden=true;const buttons=[];
  function inspect(f,index){buttons.forEach((b,i)=>b.setAttribute('aria-pressed',String(i===index)));$('selected').hidden=false;text($('fragment-title'),`Fragment ${index+1} · ${f.status} · [${f.span.start}, ${f.span.end})`);text($('fragment-raw'),sourceText(a.source,f.span));const trees=$('trees');trees.replaceChildren();if(!f.candidates.length)trees.append(element('p','No syntax tree selected. Original source and raw tokens are retained.','hint'));f.candidates.forEach((candidate,i)=>{const box=element('div',undefined,'candidate');box.append(element('strong',`Candidate ${i+1} of ${f.candidates.length}`));const ul=element('ul',undefined,'tree');ul.append(tree(candidate,a.source));box.append(ul);trees.append(box);});}
  a.fragments.forEach((f,i)=>{const b=element('button',undefined,'fragment');b.type='button';b.dataset.state=f.status;b.setAttribute('aria-pressed','false');b.append(element('span',f.status,'state'),element('span',sourceText(a.source,f.span)||'(empty)'));b.addEventListener('click',()=>inspect(f,i));buttons.push(b);container.append(b);});if(a.fragments.length)inspect(a.fragments[0],0);else container.append(element('p','No syntax fragments.','hint'));
  const diags=$('diagnostics');diags.replaceChildren();if(!run.diagnostics.length)diags.append(element('p','No diagnostics in the supported syntax slice.','hint'));for(const d of run.diagnostics)diags.append(element('div',describe(d),`diagnostic ${d.severity}`));text($('app-count'),`(${a.tokens.length})`);text($('main-count'),`(${run.mainTokens.tokens.length})`);prepareTable($('app-tokens'),a.tokens);prepareTable($('main-tokens'),run.mainTokens.tokens);
}
$('parse').addEventListener('click',()=>{
  if($('parse').disabled||!profile)return;invalidate();const revision=`browser-run-${++runNumber}`;
  try{
    const inputs=mode==='documents'?[{status:'complete',source:corpus.selection.mainText},{status:'complete',source:corpus.selection.apparatus}]:fields.map(f=>ingest(f,revision));
    if(inputs.some(r=>r.status==='failed')){text($('input-status'),inputs.filter(r=>r.status==='failed').flatMap(r=>r.diagnostics.map(d=>`${r.metadata.role}: ${describe(d)}`)).join('; '));text($('run-status'),'Input rejected');$('run-status').dataset.state='failed';return;}
    if(inputs.some(r=>r.source.text.length>MAX_TEXT)){text($('input-status'),`Preview limit: ${MAX_TEXT} UTF-16 code units per source. Original inputs unchanged.`);return;}
    const run=runWorkbench(inputs[0].source,inputs[1].source,profile);render(run);
    text($('run-metadata'),[`${profile.id} · ${profile.version}`, ...(mode==='documents'?[`Apparatus page: ${corpus.selection.record.page??'unknown'}`]:[]), ...inputs.map(({source:s})=>`${s.role}: ${s.provenance.origin}${s.provenance.locator?' · '+s.provenance.locator:''}${s.parentSpan?' · parent span ['+s.parentSpan.start+', '+s.parentSpan.end+')':''}`)].join('\n'));
    text($('diagnostic-count'),`(${run.diagnostics.length})`);$('diagnostic-panel').open=run.diagnostics.some(d=>d.severity==='error');
  }catch(e){$('result').hidden=true;text($('input-status'),`Unexpected processing error: ${e.message}`);text($('run-status'),'Failed');$('run-status').dataset.state='failed';}
});
fields.forEach(updateFile);setMode('documents');builtin();
