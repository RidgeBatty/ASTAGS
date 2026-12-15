"""Optional Playwright browser acceptance test (not a runtime dependency).
Run npm run build first. Default: test a running npm start server. --offline:
exercise the actual DOM and compiled ES modules in memory with only profile, edition-evidence
and corpus-library fetch mocked; this does not verify HTTP/CSP integration. Requires Python Playwright.
"""
import argparse
import base64
import hashlib
import subprocess
import json
import os
import re
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument('--url', default='http://127.0.0.1:8765/')
parser.add_argument('--offline', action='store_true')
parser.add_argument('--hosted-only', action='store_true', help='Run only the offline hosted-mode smoke test')
parser.add_argument('--require-evidence', action='store_true', help='Fail if the private Genesis evidence collection is absent')
parser.add_argument('--chromium', default=os.environ.get('ASTAGS_CHROMIUM'), help='Optional installed Chromium executable (or ASTAGS_CHROMIUM)')
args = parser.parse_args()
if args.hosted_only and not args.offline:
    parser.error("--hosted-only requires --offline")

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=args.chromium, headless=True)
    page = browser.new_page(viewport={'width': 1280, 'height': 900})
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    evidence_dir = ROOT/'reference-data/sources/genesis'
    evidence = None
    if (evidence_dir/'manifest.json').is_file():
        manifest = (evidence_dir/'manifest.json').read_text(encoding='utf-8')
        declarations = json.loads(manifest)
        evidence = {'manifest': manifest, 'files': {d['file']:(evidence_dir/d['file']).read_text(encoding='utf-8') for d in declarations['sourceDocuments'] + declarations['evidenceFiles']}}
    if args.require_evidence and not evidence:
        raise RuntimeError('Required Genesis evidence collection is missing')
    def load_app(page, hosted=False):
        if args.offline:
            html = (ROOT / 'web/index.html').read_text(encoding='utf-8')
            if hosted: html=html.replace('<body>', '<body data-hosted="true">')
            html = html.replace('<link rel="stylesheet" href="./style.css">', '').replace('<script type="module" src="./app.js"></script>', '')
            # Serve the exact authored marks as data URIs only in the offline harness.
            for name in ['astags-mark.svg', 'astags-mark-mono.svg']:
                data = base64.b64encode((ROOT/'web/assets'/name).read_bytes()).decode()
                html = html.replace('./assets/'+name, 'data:image/svg+xml;base64,'+data)
            page.set_content(html)
            # about:blank has no Web Crypto subtle API. Hash the exact supplied
            # bytes with Python in this offline harness, not a hardcoded digest.
            page.expose_function('offlineSha256', lambda values: list(hashlib.sha256(bytes(values)).digest()))
            page.add_style_tag(content=(ROOT / 'web/style.css').read_text(encoding='utf-8'))
            modules = {p.name: p.read_text(encoding='utf-8') for p in (ROOT / 'dist/core').glob('*.js')}
            # Synthetic library fixture, plus real Genesis data when privately installed.
            local_main = ROOT/'test-input/maintext/gen.txt'
            local_app = ROOT/'test-input/apparatus/gen.txt'
            pair = {'main': local_main.read_bytes() if local_main.is_file() else 'Gen. 1:1 λόγος\n'.encode(),
                    'app': local_app.read_bytes() if local_app.is_file() else '[Vol. I, p. 75]\n#1 #1 λόγος] ῥῆμα 11\n'.encode()}
            page.evaluate('''async ({modules, app, annotations, presentation, profile, references, structuralRoles, availabilityConfig, pair, revisions, evidence}) => {
              const urls = new Map();
              function moduleUrl(name) {
                if (urls.has(name)) return urls.get(name);
                const code = modules[name].replace(/(['"])\\.\\/([a-z-]+\\.js)\\1/g, (_,q,file) => q+moduleUrl(file)+q);
                const url = URL.createObjectURL(new Blob([code], {type:'text/javascript'}));
                urls.set(name,url); return url;
              }
              globalThis.evidenceRequests = 0;
              globalThis.reviewRequests=[];
              if(!crypto.subtle)Object.defineProperty(crypto,'subtle',{value:{digest:async (algorithm,bytes)=>{if(algorithm!=='SHA-256')throw Error('Unexpected digest algorithm');return Uint8Array.from(await globalThis.offlineSha256(Array.from(bytes))).buffer;}}});
              // Offline DOM uses about:blank rather than the secure loopback origin.
              if(!crypto.randomUUID)crypto.randomUUID=()=>{const b=crypto.getRandomValues(new Uint8Array(16));b[6]=(b[6]&15)|64;b[8]=(b[8]&63)|128;const h=[...b].map(x=>x.toString(16).padStart(2,'0')).join('');return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`;};
              globalThis.fetch = async (path,options) => {
                if(document.body.dataset.hosted==='true'&&path.startsWith('/api/')&&(options.headers['X-ASTAGS-Request']!=='1'||options.headers['X-ASTAGS-Local']))throw Error('Invalid hosted request header');
                if(path==='/api/reviews'){
                  if(options.method!=='POST'||options.headers[document.body.dataset.hosted==='true'?'X-ASTAGS-Request':'X-ASTAGS-Local']!=='1')throw Error('Invalid review request');
                  const payload=JSON.parse(options.body);globalThis.reviewRequests.push(payload);
                  if(globalThis.failReview)return Response.json({error:'Review storage unavailable.'},{status:503});
                  return Response.json({id:'c7c34de1-57f8-4978-84c6-877df776b599',submittedAt:'2026-01-01T00:00:00.000Z'},{status:201});
                }
                if (path === '/api/edition-evidence?edition=svtg-genesis-1974') {
                  globalThis.evidenceRequests++;
                  if(globalThis.failEvidence === 'invalid') return Response.json({manifest:'{}', files:{}});
                  if(globalThis.failEvidence || !evidence) return new Response('Missing',{status:404});
                  return Response.json(globalThis.evidenceOverride ?? evidence);
                }
                if (path === '../profiles/drafts/genesis.json') {
                  if(globalThis.failBindings){const altered=JSON.parse(profile);altered.evidenceBindings.entries[0].references[0].recordId='missing-binding-record';return new Response(JSON.stringify(altered));}
                  return new Response(profile);
                }
                if (path === '../profiles/drafts/genesis-references.json') return new Response(references);
                if (path === '../profiles/drafts/genesis-structural-roles.json') return new Response(structuralRoles);
                if (path === '../profiles/drafts/genesis-availability.json') return new Response(availabilityConfig);
                if(path==='/api/catalogue'){
                  if(globalThis.failCatalogue)return new Response('Unavailable',{status:503});
                  return Response.json({corpora:[{id:'genesis-1974',title:'Genesis',edition:'Göttingen Septuagint',editor:'John William Wevers',year:1974,profileId:'svtg-genesis-1974-profile',editionId:'svtg-genesis-1974',work:'Genesis',coverage:'Sample apparatus passages',available:!globalThis.missingCorpus,...(globalThis.missingCorpus?{reason:'Source files are not available.'}:{sourceNames:{main:'maintext/gen.txt',app:'apparatus/gen.txt'}})},{id:'isaiah',title:'Isaiah',edition:'Göttingen Septuagint',available:false,reason:'No supported edition profile.'}]});
                }
                if(path.startsWith('/api/catalogue-source?')){const params=new URLSearchParams(path.split('?')[1]);if(params.get('id')!=='genesis-1974')throw Error('Unexpected corpus ID');if(globalThis.failCorpusRead && params.get('role')==='app')return new Response('Missing',{status:404});return new Response(Uint8Array.from(atob(pair[params.get('role')]),x=>x.charCodeAt(0)),{headers:{'X-ASTAGS-SHA256':revisions[params.get('role')]}});}
                throw Error('Unexpected offline request: '+path);
              };
              const annotationUrl = URL.createObjectURL(new Blob([annotations.replace('../dist/core/structural-roles.js', moduleUrl('structural-roles.js'))], {type:'text/javascript'}));
              const presentationUrl = URL.createObjectURL(new Blob([presentation], {type:'text/javascript'}));
              const code = app.replace('../dist/core/index.js', moduleUrl('index.js')).replace('./annotations.js', annotationUrl).replace('./presentation.js', presentationUrl);
              await import(URL.createObjectURL(new Blob([code], {type:'text/javascript'})));
            }''', {'modules': modules, 'app': (ROOT/'web/app.js').read_text(encoding='utf-8'), 'annotations': (ROOT/'web/annotations.js').read_text(encoding='utf-8'), 'presentation': (ROOT/'web/presentation.js').read_text(encoding='utf-8'), 'profile': (ROOT/'profiles/drafts/genesis.json').read_text(encoding='utf-8'), 'references': (ROOT/'profiles/drafts/genesis-references.json').read_text(encoding='utf-8'), 'structuralRoles': (ROOT/'profiles/drafts/genesis-structural-roles.json').read_text(encoding='utf-8'), 'availabilityConfig':(ROOT/'profiles/drafts/genesis-availability.json').read_text(encoding='utf-8'), 'pair':{key:base64.b64encode(value).decode() for key,value in pair.items()}, 'revisions':{key:hashlib.sha256(value).hexdigest() for key,value in pair.items()}, 'evidence':evidence})
        else:
            page.goto(args.url)
    def new_page():
        p = browser.new_page(viewport={'width': 1280, 'height': 900})
        p.on('pageerror', lambda error: errors.append(str(error)))
        load_app(p)
        return p

    if args.offline:
        hosted_page=browser.new_page(viewport={'width':1280,'height':900})
        hosted_page.on('pageerror', lambda error: errors.append(str(error)))
        load_app(hosted_page, hosted=True); he=hosted_page.locator
        expect(he('#welcome-open')).to_be_enabled();he('#welcome-open').click()
        expect(he('#library-load')).to_be_enabled();he('#library-load').click()
        expect(he('#result-heading')).to_have_text('Genesis 1:1');expect(he('#review-passage')).to_be_visible()
        he('#review-passage').click();he('#review-assessment').select_option('observation');he('#review-note').fill('Hosted integration fixture');he('#review-submit').click();expect(he('#review-status')).to_contain_text('Review saved. Reference:');he('#review-close').click()
        assert hosted_page.evaluate('globalThis.reviewRequests.length')==1
        he('#workspace-input-tab').click();expect(he('#individual-files')).to_be_hidden()
        he('#settings summary').first.click();expect(he('#profile')).to_be_disabled();assert he('#profile option[value=custom]').count()==0
        he('#mode-manual').check();expect(he('#manual-panel')).to_be_visible();expect(he('#main-file')).to_be_hidden();expect(he('#app-file')).to_be_hidden()
        expect(he('#manual-panel .hint').first).to_contain_text('not submitted for review')
        he('#main-text').fill('λόγος');he('#apparatus').fill('λόγος] ῥῆμα 11');he('#parse').click();expect(he('#review-passage')).to_be_hidden()
        assert not errors,errors
        hosted_page.close();print('PASS: hosted-mode browser UI, fixed profile, no file pickers, hosted request header and catalogue-only review workflow')
        if args.hosted_only:
            browser.close();raise SystemExit(0)

    load_app(page)
    el = page.locator
    expect(el('#welcome')).to_be_visible()
    expect(el('#research-workspace')).to_be_hidden()
    expect(el('#welcome-open')).to_be_enabled()
    expect(el('#welcome-example')).to_be_enabled()
    expect(el('#welcome-heading')).to_have_text('ASTAGS')
    expect(el('.welcome-expansion')).to_have_text('Automated Semantic Tagging of the Göttingen Septuagint Apparatus')
    expect(el('#welcome-status')).to_have_attribute('data-state', 'neutral' if evidence else 'partial')
    assert el('.welcome-mark').evaluate('(img)=>img.complete && img.naturalWidth>0')
    assert el('.brand-mark').evaluate('(img)=>img.complete && img.naturalWidth>0')
    # About is available before entering the workspace and returns focus to its opener.
    page.set_viewport_size({'width':390,'height':650})
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    el('#header-about').click()
    expect(el('#about-dialog')).to_be_visible()
    expect(el('#about-close')).to_be_focused()
    expect(el('#about-close')).to_have_accessible_name('Close About ASTAGS')
    expect(el('#about-close svg')).to_have_count(1)
    expect(el('.citation-text')).to_contain_text('Tuukka Kauhanen and Hannu Kalavainen')
    expect(el('#about-dialog')).to_contain_text('Josi Purhonen')
    expect(el('#about-dialog')).not_to_contain_text('JobPurho')
    expect(el('#about-dialog')).not_to_contain_text('GitHub')
    expect(el('#about-dialog')).not_to_contain_text('Job Purho')
    expect(el('#about-dialog')).not_to_contain_text('Kauhanen, Tuukka')
    expect(el('#about-dialog')).to_contain_text('Apparatus II is displayed as source text')
    expect(el('#about-dialog')).to_contain_text('Using ASTAGS')
    expect(el('#about-dialog')).to_contain_text('Review notes and privacy')
    expect(el('#about-dialog')).to_contain_text('not publicly displayed')
    assert el('#about-dialog').bounding_box()['height']<=650
    assert el('.about-body').evaluate('(body)=>body.scrollHeight>body.clientHeight')
    page.keyboard.press('Escape')
    expect(el('#about-dialog')).to_be_hidden()
    expect(el('#header-about')).to_be_focused()
    expect(el('#welcome')).to_be_visible()
    page.set_viewport_size({'width':1280,'height':900})
    if args.offline or (ROOT/'test-input/maintext/gen.txt').is_file() and (ROOT/'test-input/apparatus/gen.txt').is_file():
        el('#welcome-open').click()
        expect(el('#library-load')).to_be_enabled()
        expect(el('#library-close')).to_have_accessible_name('Close corpus catalogue')
        expect(el('#library-close svg')).to_have_count(1)
        el('#library-close').click()
        expect(el('#welcome-open')).to_be_focused()
        expect(el('#welcome')).to_be_visible()
        expect(el('#research-workspace')).to_be_hidden()
        if args.offline:
            page.evaluate('globalThis.failCorpusRead=true')
            el('#welcome-open').click();expect(el('#library-load')).to_be_enabled();el('#library-load').click()
            expect(el('#library-status')).to_contain_text('Previous corpus unchanged')
            page.keyboard.press('Escape');expect(el('#welcome')).to_be_visible()
            page.evaluate('globalThis.failCorpusRead=false')
        el('#welcome-open').click();expect(el('#library-load')).to_be_enabled();el('#library-load').click()
        expect(el('#welcome')).to_be_hidden()
        expect(el('#research-workspace')).to_be_visible()
        expect(el('#tagged-view')).to_be_visible()
        expect(el('#result-heading')).to_be_focused()
        # P06 UI refinement: compare actual boxes, not only CSS declarations.
        # Every workspace tab and result view shares the same shell and top origin.
        def shell_geometry(panel):
            page.evaluate('window.scrollTo(0,0)')
            return page.evaluate("""panel=>Object.fromEntries(['.top-inner','.workspace-bar','#passage-navigation',panel].map((s,i)=>{
              const r=document.querySelector(s).getBoundingClientRect();return [i,[r.x,r.y,r.width]];
            }))""",panel)
        for width,height in [(1920,900),(1280,650),(390,650)]:
            page.set_viewport_size({'width':width,'height':height})
            baseline=shell_geometry('#workspace-results')
            for tab in ['interpretation','source','diagnostics','syntax','tokens','tagged']:
                el(f'#{tab}-tab').click()
                assert shell_geometry('#workspace-results')==baseline,(width,tab,shell_geometry('#workspace-results'),baseline)
            el('#workspace-input-tab').click()
            assert shell_geometry('#workspace-input')==baseline,(width,'Sources',shell_geometry('#workspace-input'),baseline)
            expect(el('#example')).to_be_visible()
            el('#workspace-results-tab').click()
            assert shell_geometry('#workspace-results')==baseline
            expect(el('#example')).to_be_hidden()
            assert page.evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth')
        page.set_viewport_size({'width':1280,'height':900})
        page.evaluate('window.scrollTo(0,0)')
        expect(el('#tagged-main')).not_to_contain_text('¶')
        expect(el('#raw-main')).to_contain_text('¶')
        print('PASS: stable workspace and result-view geometry at desktop, short desktop and mobile widths; paragraph marker remains in original source')
        before=el('#tagged-app').text_content()
        el('#header-about').click();expect(el('#about-dialog')).to_be_visible();el('#about-close').click()
        expect(el('#header-about')).to_be_focused()
        expect(el('#tagged-view')).to_be_visible()
        assert el('#tagged-app').text_content()==before
    page.close()
    page = new_page();el=page.locator
    el('#welcome-sources').click()
    expect(el('#welcome')).to_be_hidden()
    expect(el('#workspace-input')).to_be_visible()
    expect(el('#sources-heading')).to_be_focused()
    expect(el('#mode-documents')).to_be_checked()
    expect(el('#parse')).to_be_disabled()
    page.close()
    page = new_page();el=page.locator
    expect(el('#welcome-example')).to_be_enabled()
    el('#welcome-example').click()
    expect(el('#welcome')).to_be_hidden()
    expect(el('#workspace-input')).to_be_visible()
    expect(el('#mode-manual')).to_be_checked()
    expect(el('#parse')).to_be_enabled()
    expect(el('#sources-heading')).to_be_focused()
    print('PASS: welcome entry paths, icon assets, About focus and responsive scrolling, corpus cancellation/failure and preserved passage')
    el = page.locator
    el('#mode-documents').check()
    expect(el('#example')).to_be_enabled()
    build=json.loads((ROOT/'BUILD.json').read_text(encoding='utf-8'))
    expect(el('.top .release-stage')).to_have_text('Research beta')
    expect(el('.engine-version')).to_contain_text(f"Build {build['build']}")
    expect(el('.engine-version')).to_be_hidden()
    expect(el('#profile-status')).to_be_hidden()
    expect(el('#edition-status')).to_be_visible()
    expect(el('#edition-status')).to_have_attribute('data-state', 'neutral' if evidence else 'partial')
    expect(el('#parse')).to_have_text('Analyze apparatus')
    expect(el('#tagged-tab')).to_have_text('Annotated')
    expect(el('#interpretation-tab')).to_have_text('Readings')
    expect(el('#source-tab')).to_have_text('Source text')
    if evidence:
        expect(el('#profile-status')).to_contain_text('9 evidence catalogs · 746 records · 3 source documents (1048 paragraphs) loaded in memory; indexed for reference lookup')
        expect(el('#profile-status')).to_contain_text('128 draft operational reference bindings validated')
        expect(el('#profile-status')).to_contain_text('13 witness qualification definitions enabled for interpretation')
    else: expect(el('#profile-status')).to_contain_text('edition evidence unavailable')
    expect(el('#profile-status')).to_contain_text('structural terminal selectors validated')
    if args.offline: assert page.evaluate('globalThis.evidenceRequests') == 1
    expect(el('#mode-documents')).to_be_checked()
    expect(el('#parse')).to_be_disabled()
    assert el('#framing').count() == 0 and el('#corpus-select').count() == 0
    el('#example').click()
    expect(el('#mode-manual')).to_be_checked()
    expect(el('#parse')).to_be_enabled()
    el('#parse').click()
    expect(el('#summary')).to_contain_text('2 matched')
    expect(el('#run-metadata')).to_contain_text('bundled synthetic example')
    expect(el('#workspace-input')).to_be_hidden()
    expect(el('#tagged-view')).to_be_visible()
    expect(el('#syntax-view')).to_be_hidden()
    assert el('#tagged-app').text_content() == el('#raw-app').text_content()
    el('#tagged-main .semantic-tag').first.click()
    expect(el('#inspector-content')).to_contain_text('Main-text alignment · Resolved')
    expect(el('#tagged-app .semantic-tag.related').first).to_be_visible()
    el('#clear-inspector').click()
    assert el('#tagged-app .semantic-tag.related').count() == 0
    el('#workspace-input-tab').click()
    el('#apparatus').fill('βιβ|βλος γενεσεως')
    expect(el('#result')).to_be_hidden()
    el('#parse').click()
    expect(el('#summary')).to_contain_text('1 unsupported')
    assert el('.fragment[data-state=boundary]').count() == 0
    expect(el('#diagnostics')).to_contain_text('PARSE_BOUNDARY_UNCERTAIN')
    # P05: even unrecognized notation is navigable by exact source span.
    el('#diagnostics-tab').click()
    expect(el('.diagnostic-group')).not_to_have_count(0)
    finding=el('.diagnostic').filter(has_text='PARSE_BOUNDARY_UNCERTAIN').first
    expect(finding).to_be_visible()
    finding.locator('details summary').click()
    expect(finding).to_contain_text('PARSE_BOUNDARY_UNCERTAIN')
    link=finding.locator('.source-link')
    expect(link).to_have_count(1)
    raw=el('#raw-app').text_content()
    link.click()
    expect(el('#source-view')).to_be_visible()
    mark=el('#raw-app .source-highlight')
    expect(mark).to_have_count(1)
    start,end=map(int,[mark.get_attribute('data-start'),mark.get_attribute('data-end')])
    assert mark.text_content()==raw[start:end] # this fixture is BMP-only
    assert el('#raw-app').text_content()==raw
    expect(mark).to_be_focused()
    # The inline bar is now a recognized literal sign, but neither a confirmed
    # framing boundary nor a resolved semantic interpretation.
    expect(el('#source-inspect')).to_be_visible()
    el('#source-inspect').click()
    active=el('#tagged-app .semantic-tag.active-selection')
    expect(active).to_have_attribute('data-role','lexical')
    expect(active).to_have_text('|')
    expect(el('#inspector-content')).to_contain_text('meaning, attachment and scope')
    expect(el('#inspector-content')).to_contain_text('Overlapping tag · Uninterpreted source')
    el('#source-tab').click()
    el('#source-back').click()
    expect(el('#diagnostics-view')).to_be_visible()
    expect(link).to_be_focused()
    link.click()
    el('#source-clear').click()
    expect(el('#source-location')).to_be_hidden()
    assert el('#raw-app').text_content()==raw
    el('#syntax-tab').click()
    el('#fragment-source .source-link').click()
    expect(el('#raw-app .source-highlight')).to_have_count(1)
    el('#tokens-tab').click()
    el('#tokens-view details').first.locator('summary').click()
    el('#app-tokens tbody tr').first.locator('.source-link').click()
    expect(el('#raw-app .source-highlight')).to_have_count(1)
    assert el('#raw-app').text_content()==raw
    page.set_viewport_size({'width':390,'height':650})
    for tab in ['diagnostics-tab','syntax-tab','tokens-tab','source-tab','interpretation-tab']:
        el('#'+tab).click()
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), tab
    page.set_viewport_size({'width':1280,'height':900})

    # Mixed synthetic/manual provenance remains per field.
    expect(el('#run-metadata')).to_contain_text('apparatus: browser text field')
    # Build 70: punctuation is projected from matched grammar scope, not lexical shape.
    el('#workspace-input-tab').click()
    previous_main=el('#main-text').input_value()
    previous_app=el('#apparatus').input_value()
    el('#main-text').fill('α β γ')
    el('#apparatus').fill('α — γ] β 25-72-125')
    el('#parse').click()
    expect(el('#source-location')).to_be_hidden()
    expect(el('.source-highlight')).to_have_count(0)
    expect(el('#tagged-app')).to_have_text('α — γ] β 25-72-125')
    el('#tagged-app .semantic-tag').filter(has_text='α — γ').first.click()
    expect(el('#inspector-content')).to_contain_text('range-dash')
    expect(el('#inspector-content')).to_contain_text('Structural role')
    # P06: semantic role, uncertainty and exact source in the scholarly workspace.
    el('#workspace-input-tab').click()
    el('#main-text').fill('α')
    el('#apparatus').fill('α 25] β rell: cf Thack 174')
    el('#parse').click()
    expect(el('#tagged-view')).to_be_visible()
    expect(el('#tagged-app')).to_have_text('α 25] β rell: cf Thack 174')
    el('#tagged-app .semantic-tag').filter(has_text='rell').click()
    expect(el('#inspector-content')).to_contain_text('Remainder attestation')
    expect(el('#inspector-content')).to_contain_text('Remaining witnesses · Unresolved')
    expect(el('#export-interchange')).to_be_enabled()
    # P06g.4: inspect the actual parsed qualification, not an independent UI lookup.
    if evidence:
        el('#workspace-input-tab').click()
        el('#apparatus').fill('α] β 664c1')
        el('#parse').click()
        expect(el('#tagged-app')).to_have_text('α] β 664c1')
        expect(el('#run-metadata')).to_contain_text('Qualification evidence: bound')
        # P06g.6: speech bubble uses the semantic payload, not a second lookup.
        tooltip=el('#annotation-tooltip')
        tag=el('#tagged-app .semantic-tag').filter(has_text='c1')
        requests=page.evaluate('globalThis.evidenceRequests') if args.offline else None
        for width in (1280,390):
            page.set_viewport_size({'width':width,'height':900})
            tag.hover()
            expect(tooltip).to_be_visible()
            expect(tooltip).to_contain_text('First corrector.')
            expect(tooltip).to_contain_text('Reference evidence · provisional')
            expect(tooltip).to_contain_text('Candidate retained')
            expect(tooltip.locator('[data-catalog-file="specifications.json"][data-record-id="first-corrector"]')).to_have_count(1)
            expect(tooltip.locator('[data-original-file="LXXG-PENT Gen-Einleitung3.rtf"]')).to_have_count(1)
            expect(tooltip).to_contain_text('Printed pages: 65')
            expect(tooltip).not_to_contain_text('specifications.json#first-corrector')
            expect(tooltip).not_to_contain_text('LXXG-PENT Gen-Einleitung3.rtf')
            expect(tag).to_have_attribute('aria-describedby','annotation-tooltip')
            assert tag.get_attribute('title') is None
            assert el('#tagged-app').text_content()=='α] β 664c1'
            bounds=tooltip.bounding_box()
            assert bounds['x']>=0 and bounds['x']+bounds['width']<=width+1 and bounds['y']>=0 and bounds['y']+bounds['height']<=901, bounds
            # Move directly to the bubble; crossing the small gap must not dismiss it.
            tooltip.hover()
            page.wait_for_timeout(300)
            expect(tooltip).to_be_visible()
            page.keyboard.press('Escape')
            expect(tooltip).to_be_hidden()
            assert tag.get_attribute('aria-describedby') is None
            page.mouse.move(1,1)
        page.set_viewport_size({'width':1280,'height':900})
        if args.offline: assert page.evaluate('globalThis.evidenceRequests')==requests
        # Leaving before the hover delay, and touch pointer entry, must not pop a bubble.
        tag.hover();page.mouse.move(1,1);page.wait_for_timeout(450);expect(tooltip).to_be_hidden()
        tag.dispatch_event('pointerenter', {'pointerType':'touch'});page.wait_for_timeout(450);expect(tooltip).to_be_hidden()
        # Keyboard focus opens the same accessible description, Escape closes it.
        tag.focus();page.keyboard.press('Shift+Tab');page.keyboard.press('Tab')
        expect(tag).to_be_focused();expect(tooltip).to_be_visible()
        page.keyboard.press('Escape');expect(tooltip).to_be_hidden()
        # Move keyboard focus away before testing pointer-only dismissal.
        el('#tagged-tab').focus()
        # Bound parent witness uses its own catalogue record, never the qualification's evidence.
        el('#tagged-app .semantic-tag').filter(has_text='664').hover()
        expect(tooltip).to_contain_text('664 · minuscule')
        expect(tooltip.locator('[data-catalog-file="witness-evidence.json"][data-record-id="gr-witness-0271"]')).to_have_count(1)
        expect(tooltip.locator('[data-record-id="first-corrector"]')).to_have_count(0)
        tag.hover();expect(tooltip).to_contain_text('First corrector.')
        page.mouse.move(1,1);expect(tooltip).to_be_hidden()
        tag.hover();expect(tooltip).to_contain_text('First corrector.')
        tag.click();expect(tooltip).to_be_hidden()
        expect(el('#inspector-content')).to_contain_text('First corrector.')
        expect(el('#inspector-content')).to_contain_text('Reference evidence · provisional')
        expect(el('#inspector-content')).to_contain_text('Printed pages: 65')
        expect(el('#inspector-content')).to_contain_text('Candidate retained')
        expect(el('#inspector-content')).to_contain_text('specifications.json#first-corrector')
        expect(el('#inspector-content')).to_contain_text('LXXG-PENT Gen-Einleitung3.rtf')
        # P06g.7: follow the actual-use snapshot to its source paragraphs, not
        # the displayed notation. Exact text and typography are retained.
        original=json.loads(evidence['files']['introduction-3.json'])
        paragraphs={p['id']:p for p in original['paragraphs']}
        def check_excerpt(pid):
            excerpt=el('#inspector-content .inspector-item').first.locator('.reference-source-excerpt')
            assert excerpt.count()==1
            expect(excerpt.locator('summary')).to_contain_text('Original source excerpt (1 paragraph)')
            assert excerpt.get_attribute('open') is None
            excerpt.locator('summary').click()
            expect(excerpt.locator('.reference-paragraph-location')).to_contain_text(f'Printed page 65 · {pid}')
            quote=excerpt.locator('.reference-paragraph-text')
            expect(quote).to_be_visible()
            assert quote.text_content()==paragraphs[pid]['text']
            for style,tag_name in [('superscript','sup'),('subscript','sub'),('italic','i'),('bold','b'),('underline','u')]:
                assert quote.locator(tag_name).all_text_contents()==[r['text'] for r in paragraphs[pid]['runs'] if style in r['style']]
            return excerpt
        check_excerpt('p0203')
        assert el('#tagged-app').text_content()=='α] β 664c1'
        if args.offline: assert page.evaluate('globalThis.evidenceRequests')==requests
        # Selecting the parent witness does not inherit the qualification source.
        el('#tagged-app .semantic-tag').filter(has_text='664').click()
        expect(el('#inspector-content')).to_contain_text('664 · minuscule')
        expect(el('#inspector-content')).not_to_contain_text('first-corrector')
        manuscript_excerpt=el('#inspector-content .reference-source-excerpt')
        assert manuscript_excerpt.count()==1
        manuscript_excerpt.locator('summary').click()
        expect(manuscript_excerpt.locator('.reference-paragraph-location')).to_contain_text('Printed page 20 · p0271')
        tag.click();check_excerpt('p0203')
        el('#clear-inspector').click()
        assert el('#inspector-content .reference-source-excerpt').count()==0
        tag.click()
        expect(el('#export-interchange')).to_be_enabled()
        if el('.export-menu').get_attribute('open') is None: el('.export-menu summary').click()
        with page.expect_download() as downloaded:
            el('#export-run').click()
        result=json.loads(downloaded.value.path().read_text(encoding='utf-8'))
        assert result['run']['semantics']['qualificationEvidence']=='bound'
        qualification=result['run']['semantics']['entries'][0]['readings'][0]['attestations'][0]['qualifications'][0]
        assert qualification['referenceUse']['recordId']=='first-corrector' and qualification['referenceUse']['outcome']=='candidate-retained'
        q=qualification['meaning']
        assert q['state']=='unresolved' and 'specifications.json#first-corrector' in q['candidates'][0]['evidence'][0]['description']
        el('#workspace-input-tab').click();expect(tooltip).to_be_hidden()
        el('#apparatus').fill('α] β 664te');el('#parse').click()
        el('#tagged-app .semantic-tag').filter(has_text='te').hover()
        expect(tooltip).to_contain_text('Candidate withheld')
        expect(tooltip.locator('[data-catalog-file="specifications.json"][data-record-id="printed-text"]')).to_have_count(1)
        el('#source-tab').click();expect(tooltip).to_be_hidden()
        el('#tagged-tab').click()
        el('#tagged-app .semantic-tag').filter(has_text='te').click()
        expect(el('#inspector-content')).to_contain_text('Candidate withheld')
        check_excerpt('p0217')
        el('#workspace-input-tab').click()
        el('#apparatus').fill('α] β 664(mg)');el('#parse').click()
        page.set_viewport_size({'width':390,'height':900})
        el('#tagged-app .semantic-tag').filter(has_text='(mg)').click()
        excerpt=check_excerpt('p0213')
        assert excerpt.locator('sup').count()>0 and excerpt.locator('sub').count()>0
        assert page.evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth')
        page.set_viewport_size({'width':1280,'height':900})
        if args.offline: assert page.evaluate('globalThis.evidenceRequests')==requests
        expect(tooltip).to_be_hidden() # resizing dismisses the bubble

    # P06e: dense wrapped inline buttons must leave clearance for selection and
    # keyboard focus decoration, without changing the displayed source text.
    el('#workspace-input-tab').click()
    dense = 'α] ' + '; '.join(['β 125', 'γ 664', 'tr post δ 72', 'om β 82'] * 4)
    el('#main-text').fill('α β γ δ')
    el('#apparatus').fill(dense)
    el('#parse').click()
    expect(el('#tagged-app')).to_have_text(dense)
    for width in (1280, 390):
        page.set_viewport_size({'width':width,'height':900})
        tag=el('#tagged-app .semantic-tag').filter(has_text=re.compile(r'^tr$|^tr post δ$')).first
        tag.click()
        expect(tag).to_have_attribute('aria-pressed','true')
        expect(el('#inspector-content')).to_contain_text('Written operand (not aligned)')
        tag.focus()
        page.keyboard.press('Tab')
        page.keyboard.press('Shift+Tab')
        assert tag.evaluate("e => e.matches(':focus-visible')")
        # Browser geometry, not CSS string matching: row rectangles include the
        # native button border box. Leave at least 2+5 px for selected/focus rings.
        gaps=el('#tagged-app').evaluate('''root => {
          const rects=[...root.querySelectorAll('.semantic-tag')].map(e=>e.getBoundingClientRect()).sort((a,b)=>a.top-b.top);
          const rows=[];
          for(const r of rects){let row=rows.at(-1);if(!row||Math.abs(r.top-row.top)>1){rows.push({top:r.top,bottom:r.bottom});}else row.bottom=Math.max(row.bottom,r.bottom);}
          return rows.slice(1).map((r,i)=>r.top-rows[i].bottom);
        }''')
        assert len(gaps)>=1 and min(gaps)>=7, (width,gaps)
        print(f'PASS: wrapped apparatus at {width}px, minimum row gap {min(gaps):.1f}px')
        assert el('#tagged-app').text_content()==dense
    page.set_viewport_size({'width':1280,'height':900})
    # Restore the original manual draft before testing document-mode persistence.
    el('#workspace-input-tab').click()
    el('#main-text').fill(previous_main)
    el('#apparatus').fill(previous_app)
    el('#parse').click()
    # No stale parse on input/mode transition.
    el('#workspace-input-tab').click()
    el('#mode-documents').check()
    expect(el('#parse')).to_be_disabled()
    expect(el('#result')).to_be_hidden()
    # App-owned corpus chooser: both files, explicit roles, initial passage.
    # The HTTP variant needs the default private Genesis pair installed.
    if args.offline or (ROOT/'test-input/maintext/gen.txt').is_file() and (ROOT/'test-input/apparatus/gen.txt').is_file():
        expect(el('#individual-files')).not_to_have_attribute('open','')
        el('#open-corpus').click()
        expect(el('#corpus-dialog')).to_be_visible()
        expect(el('#library-load')).to_be_enabled()
        expect(el('#library-detail')).to_contain_text('Sample apparatus passages')
        expect(el('#library-detail')).to_contain_text('Apparatus II · Source text')
        expect(el('#library-folder')).to_have_count(0)
        expect(el('#library-book')).not_to_contain_text('maintext/gen.txt')
        expect(el('#library-refresh')).to_be_hidden()
        assert el('#corpus-dialog .dialog-body').evaluate('(d)=>d.scrollHeight <= d.clientHeight+1')
        el('input[name="catalogue-book"][value="isaiah"]').check()
        expect(el('#library-load')).to_be_disabled()
        expect(el('#library-detail')).to_contain_text('No supported edition profile')
        el('input[name="catalogue-book"][value="genesis-1974"]').check()
        expect(el('#library-load')).to_be_enabled()
        if args.offline:
            el('#library-close').click();page.evaluate('globalThis.failCatalogue=true')
            el('#open-corpus').click();expect(el('#library-status')).to_contain_text('HTTP 503');expect(el('#library-load')).to_be_disabled()
            page.evaluate('globalThis.failCatalogue=false;globalThis.missingCorpus=true');el('#library-refresh').click()
            expect(el('#library-detail')).to_contain_text('Source files are not available');expect(el('#library-load')).to_be_disabled()
            page.evaluate('globalThis.missingCorpus=false');el('#library-refresh').click();expect(el('#library-load')).to_be_enabled()
        el('#library-close').click()
        expect(el('#corpus-dialog')).to_be_hidden()
        expect(el('#parse')).to_be_disabled()
        el('#open-corpus').click();expect(el('#library-load')).to_be_enabled();el('#library-load').click()
        expect(el('#corpus-dialog')).to_be_hidden()
        expect(el('#corpus-title')).to_have_text('Genesis')
        expect(el('#corpus-chapter')).to_have_value('1')
        expect(el('#corpus-verse')).to_have_value('1')
        expect(el('#result-heading')).to_have_text('Genesis 1:1')
        expect(el('#tagged-view')).to_be_visible()
        expect(el('#summary')).to_contain_text('1 matched')
        expect(el('#export-interchange')).to_be_enabled()
        assert 'offset' not in el('#corpus-record').inner_text()
        expect(el('#review-passage')).to_be_visible()
        if args.offline:
            # Review one recognized annotation, exercise error/retry without losing the note.
            before_review=el('#tagged-app').text_content()
            el('#tagged-app [data-role=witness]').first.click()
            review_button=el('#inspector-content .review-action').first
            review_button.click();expect(el('#review-dialog')).to_be_visible()
            expect(el('#review-target-text')).to_have_text('664')
            expect(el('#review-close')).to_have_accessible_name('Close review note')
            expect(el('#review-close svg')).to_have_count(1)
            el('#review-assessment').select_option('incorrect');el('#review-submit').click()
            expect(el('#review-status')).to_contain_text('Add a note')
            el('#review-note').fill('Review the manuscript identification.');el('#review-correction').fill('Proposed interpretation');el('#review-initials').fill('TK')
            page.evaluate('globalThis.failReview=true');el('#review-submit').click();expect(el('#review-status')).to_contain_text('storage unavailable')
            expect(el('#review-note')).to_have_value('Review the manuscript identification.')
            page.evaluate('globalThis.failReview=false');el('#review-submit').click();expect(el('#review-status')).to_contain_text('Review saved. Reference:')
            requests=page.evaluate('globalThis.reviewRequests');assert requests[0]==requests[1]
            req=requests[1];assert req['target']['kind']=='annotation' and req['target']['text']=='664' and req['target']['semanticRole']=='witness'
            assert req['snapshot']['interpretation']['annotation']['role']=='witness'
            assert req['revisions']['app']==hashlib.sha256((ROOT/'test-input/apparatus/gen.txt').read_bytes()).hexdigest()
            expect(el('#review-close svg')).to_have_count(1)
            el('#review-close').click();expect(review_button).to_be_focused();assert el('#tagged-app').text_content()==before_review
            # Positive review of the entire passage; initials and free text remain optional.
            el('#review-passage').click();expect(el('#review-target-text')).to_have_text(before_review.strip())
            expect(el('#review-initials')).to_have_value('');el('#review-assessment').select_option('correct');el('#review-submit').click();expect(el('#review-status')).to_contain_text('Review saved');el('#review-close').click()
            assert page.evaluate('globalThis.reviewRequests.at(-1).target.kind')=='passage'
            el('#interpretation-tab').click();el('#semantic-entry .review-action').click();expect(el('#review-target-label')).to_have_text('Variation unit');el('#review-close').click()
            el('#semantic-entry .unit-source .source-link').click();expect(el('#review-source-location')).to_be_visible()
            el('#review-source-location').click();expect(el('#review-target-label')).to_have_text('Selected source location');el('#review-close').click()
            # Arbitrary selection (including a separator not assigned a semantic role).
            el('#source-clear').click()
            el('#raw-app').evaluate("root=>{const n=root.firstChild;const i=n.textContent.indexOf(']');const r=document.createRange();r.setStart(n,i);r.setEnd(n,i+1);const s=getSelection();s.removeAllRanges();s.addRange(r);}")
            expect(el('#review-selection')).to_be_enabled();el('#review-selection').click();expect(el('#review-target-text')).to_have_text(']')
            el('#review-assessment').select_option('observation');el('#review-note').fill('Check separator');el('#review-submit').click();expect(el('#review-status')).to_contain_text('Review saved');el('#review-close').click()
            assert page.evaluate('globalThis.reviewRequests.at(-1).target.kind')=='source-span'
            # M04-P02: source-anchored contextual-sign review on the catalogue corpus.
            el('#corpus-verse').select_option('31');el('#tagged-tab').click()
            arrow=el('#tagged-app [data-role=note][data-lexical-only=false]').filter(has_text=re.compile(r'^↓$'))
            arrow.click();el('#inspector-content .review-action').first.click()
            expect(el('#review-target-label')).to_have_text('Note / reference')
            expect(el('#review-target-text')).to_have_text('↓')
            el('#review-assessment').select_option('uncertain');el('#review-note').fill('Review the sign interpretation')
            el('#review-submit').click();expect(el('#review-status')).to_contain_text('Review saved');el('#review-close').click()
            req=page.evaluate('globalThis.reviewRequests.at(-1)')
            assert req['target']['semanticRole']=='note' and req['target']['text']=='↓'
            assert not req['snapshot']['interpretation']['annotation'].get('lexicalOnly',False)
            assert req['snapshot']['interpretation']['annotation']['entry'] is not None
            # M04-P05: hypotheses stay separate from the source and standard exports.
            el('#corpus-verse').select_option('6');el('#tagged-tab').click()
            recon=el('#reconstruction-analysis');expect(recon).to_be_visible()
            expect(recon.locator('.reconstruction-anomaly')).to_have_count(2)
            original=el('#raw-app').text_content()
            el('.export-menu summary').click()
            with page.expect_download() as downloaded: el('#export-run').click()
            el('.export-menu summary').click()
            before=Path(downloaded.value.path()).read_bytes()
            recon.get_by_role('button',name='Search delimiter alternatives').click()
            expect(recon.locator('.reconstruction-summary')).to_contain_text('54 unreviewed hypotheses',timeout=20000)
            expect(recon.locator('.reconstruction-summary')).to_contain_text('0 complete · 54 partial')
            expect(recon).to_contain_text('Search reached an analysis limit')
            select=recon.locator('#reconstruction-candidate');expect(select).to_have_value('')
            expect(select.locator('option')).to_have_count(55)
            select.select_option('0');expect(recon.locator('.reconstruction-ledger .reconstruction-edit')).to_have_count(2)
            assert recon.locator('.reconstruction-original').text_content()==original
            first_virtual=recon.locator('.reconstruction-virtual').text_content()
            assert first_virtual!=original
            assert recon.locator('.reconstruction-original del').count()==2
            recon.locator('.reconstruction-token').first.click();expect(recon.locator('.reconstruction-inspector')).to_contain_text('of 54 retained hypotheses')
            expect(recon.locator('.reconstruction-inspector')).to_contain_text('entire edit ledger')
            recon.locator('.reconstruction-inspector .source-link').click();expect(el('#source-location')).to_be_visible()
            el('#source-back').click();expect(recon).to_be_visible()
            select.select_option('1');expect(recon.locator('.reconstruction-virtual ins')).to_have_count(1)
            assert recon.locator('.reconstruction-virtual').text_content()!=first_virtual
            recon.get_by_role('button',name='Review this hypothesis').click()
            expect(el('#review-target-label')).to_contain_text('Unreviewed reconstruction hypothesis')
            expect(el('#review-category')).to_have_value('source');expect(el('#review-assessment')).to_have_value('uncertain')
            el('#review-note').fill('Compare this delimiter hypothesis against the printed edition.')
            el('#review-submit').click();expect(el('#review-status')).to_contain_text('Review saved');el('#review-close').click()
            req=page.evaluate('globalThis.reviewRequests.at(-1)');snapshot=req['snapshot']['interpretation']['reconstruction']
            assert req['target']['kind']=='source-span' and req['target']['text']==original
            assert snapshot['status']=='unreviewed-hypothesis' and snapshot['candidate']['reviewStatus']=='unreviewed'
            assert snapshot['candidate']['virtualText']==recon.locator('.reconstruction-virtual').text_content()
            assert snapshot['search']['status']=='truncated' and len(snapshot['candidate']['edits'])==2
            assert el('#tagged-app').text_content()==original==el('#raw-app').text_content()
            el('.export-menu summary').click()
            with page.expect_download() as downloaded: el('#export-run').click()
            el('.export-menu summary').click()
            assert Path(downloaded.value.path()).read_bytes()==before
            el('#corpus-verse').select_option('1');expect(recon).to_be_hidden()
            # M04-P06: explicit ordinal counterfactual, occurrence ledgers and exact source navigation.
            el('#corpus-verse').select_option('2');el('#tagged-tab').click()
            alignment=el('#alignment-analysis');expect(alignment).to_be_visible()
            ordinary=el('#tagged-main').text_content();main_original=el('#raw-main').text_content()
            el('.export-menu summary').click()
            with page.expect_download() as downloaded: el('#export-run').click()
            el('.export-menu summary').click()
            before=Path(downloaded.value.path()).read_bytes()
            alignment.get_by_role('button',name='Compare main-text candidates').click()
            expect(alignment.locator('.alignment-summary')).to_contain_text('conditional ordinal hypotheses')
            select=alignment.locator('#alignment-entry');expect(select).to_have_value('')
            options=select.locator('option').all_text_contents()
            label=next(x for x in options if 'καί 2o◠3o' in x and 'conditional ordinal' in x)
            select.select_option(label=label)
            hypothesis=alignment.locator('.alignment-hypothesis');expect(hypothesis).to_be_visible()
            expect(hypothesis.locator('.alignment-main-preview').first.locator('mark')).to_have_count(2)
            assert hypothesis.locator('.alignment-main-preview').first.text_content()==main_original
            expect(hypothesis).to_contain_text('Dependent reading target')
            expect(alignment.locator('.alignment-endpoint').first).to_contain_text('Exact written comparison · 0 occurrences')
            expect(alignment.locator('.alignment-endpoint').first).to_contain_text('Configured word comparison')
            hypothesis.get_by_role('button',name=re.compile('Locate candidate lemma target 1')).click()
            expect(el('#source-location')).to_be_visible();expect(el('#raw-main mark')).to_have_text('καὶ')
            el('#source-back').click();expect(hypothesis).to_be_visible()
            alignment.get_by_role('button',name='Review this alignment').click()
            expect(el('#review-target-label')).to_contain_text('Unreviewed alignment')
            expect(el('#review-category')).to_have_value('lemma');expect(el('#review-assessment')).to_have_value('uncertain')
            el('#review-note').fill('Check ordinal counting and both repeated anchors in the printed edition.')
            el('#review-submit').click();expect(el('#review-status')).to_contain_text('Review saved');el('#review-close').click()
            req=page.evaluate('globalThis.reviewRequests.at(-1)');snapshot=req['snapshot']['interpretation']['alignment']
            assert req['target']['kind']=='variation-unit' and 'καί 2o◠3o' in req['target']['text']
            assert snapshot['status']=='unreviewed-candidates' and snapshot['ordinalHypothesis']['status']=='unreviewed-hypothesis'
            assert len(snapshot['ordinalHypothesis']['target']['segments'])==2 and len(snapshot['ordinalHypothesis']['readingTargets'])==1
            assert snapshot['review']['priorState']=='unresolved' and snapshot['scope']=='asserted-complete-passage'
            assert el('#tagged-main').text_content()==ordinary
            el('.export-menu summary').click()
            with page.expect_download() as downloaded: el('#export-run').click()
            el('.export-menu summary').click()
            assert Path(downloaded.value.path()).read_bytes()==before
            el('#corpus-verse').select_option('1');expect(alignment).to_be_hidden()
            # M04-P07: source-linked draft header/extent evidence stays out of exports.
            witness=el('#witness-analysis');expect(witness).to_be_visible()
            expect(el('#profile-status')).to_contain_text('123 draft passage extent assertions validated')
            el('.export-menu summary').click()
            with page.expect_download() as downloaded: el('#export-run').click()
            el('.export-menu summary').click()
            before=Path(downloaded.value.path()).read_bytes()
            witness.get_by_role('button',name='Review witness evidence').click()
            expect(witness).to_contain_text('Passage-specific availability candidates')
            expect(witness).to_contain_text('Possible exclusions reflect draft extent restrictions only')
            expect(witness.locator('#witness-member')).to_be_visible()
            expect(witness.locator('#witness-member option').first).to_contain_text('Possible exclusion')
            detail=witness.locator('.witness-detail').filter(has=page.locator('.reference-source-excerpt')).first
            expect(detail).to_be_visible();detail.locator('.reference-source-excerpt summary').first.click()
            expect(detail.locator('.reference-paragraph').first).to_be_visible()
            detail.get_by_role('button',name='Add witness review note').click()
            expect(el('#review-target-label')).to_contain_text('Witness availability review')
            expect(el('#review-category')).to_have_value('witness');expect(el('#review-assessment')).to_have_value('uncertain')
            el('#review-note').fill('Compare the draft extent assertion with the edition introduction.')
            el('#review-submit').click();expect(el('#review-status')).to_contain_text('Review saved');el('#review-close').click()
            req=page.evaluate('globalThis.reviewRequests.at(-1)');snapshot=req['snapshot']['interpretation']['witnessReview']
            assert req['target']['kind']=='passage' and req['target']['text']==el('#raw-app').text_content()
            assert snapshot['kind']=='passage-member' and snapshot['authority']=='draft-conditional-review'
            assert snapshot['member']['disposition']=='conditionally-ineligible' and snapshot['assertions']
            el('.export-menu summary').click()
            with page.expect_download() as downloaded: el('#export-run').click()
            el('.export-menu summary').click()
            assert Path(downloaded.value.path()).read_bytes()==before
            el('#corpus-verse').select_option('2')
            expect(witness.get_by_role('button',name='Review witness evidence')).to_have_attribute('aria-expanded','false')
            el('#corpus-verse').select_option('1')
            # The actual authored payload (including bound semantic evidence) must
            # also pass the real API. Use a disposable journal, never production notes.
            subprocess.run(['node',str(ROOT/'tests/review-browser.integration.mjs')],input=json.dumps(page.evaluate('globalThis.reviewRequests'),ensure_ascii=False),encoding='utf-8',check=True,timeout=45)
            page.set_viewport_size({'width':390,'height':650})
            el('#review-passage').click();expect(el('#review-dialog')).to_be_visible()
            assert el('#review-dialog').bounding_box()['height']<=650
            assert el('#review-dialog .review-body').evaluate('(d)=>d.scrollHeight>d.clientHeight')
            assert el('#review-submit').bounding_box()['y']+el('#review-submit').bounding_box()['height']<=650
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
            el('#review-dialog').press('Escape');expect(el('#review-dialog')).to_be_hidden()
            page.set_viewport_size({'width':1280,'height':900})
            el('#tagged-tab').click()
            before=el('#tagged-app').text_content();page.evaluate('globalThis.failCorpusRead=true')
            el('#navigation-open').click();expect(el('#library-load')).to_be_enabled();el('#library-load').click()
            expect(el('#library-status')).to_contain_text('Previous corpus unchanged')
            el('#corpus-dialog').press('Escape');expect(el('#corpus-dialog')).to_be_hidden()
            expect(el('#tagged-view')).to_be_visible()
            assert el('#tagged-app').text_content()==before
            page.evaluate('globalThis.failCorpusRead=false')
        page.set_viewport_size({'width':390,'height':420});el('#navigation-open').click();expect(el('#library-load')).to_be_enabled()
        assert el('#corpus-dialog').bounding_box()['width']<=390
        assert el('#corpus-dialog').bounding_box()['height']<=420
        assert el('#corpus-dialog .dialog-body').evaluate('(d)=>d.scrollHeight > d.clientHeight')
        assert el('#library-load').bounding_box()['y']+el('#library-load').bounding_box()['height']<=420
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        el('#library-close').click();page.set_viewport_size({'width':1280,'height':900})
    el('#workspace-input-tab').click()
    if el('#individual-files').get_attribute('open') is None: el('#individual-files summary').click()
    # Individual files also auto-open the first paired passage.
    el('#corpus-main').set_input_files({'name':'main.txt','mimeType':'text/plain','buffer':'Gen. 1:1 λόγος\n'.encode()})
    el('#corpus-app').set_input_files({'name':'app.txt','mimeType':'text/plain','buffer':'[Vol. I, p. 75]\n#1 #1 λόγος] ῥῆμα 11\n'.encode()})
    expect(el('#corpus-status')).to_contain_text('1 single-verse records')
    expect(el('#result-heading')).to_have_text('Genesis 1:1')
    expect(el('#summary')).to_contain_text('1 matched')
    expect(el('#next-passage')).to_be_disabled()
    expect(el('#review-passage')).to_be_hidden()
    el('#workspace-input-tab').click()
    # Actual private files if installed, no data is sent to any server.
    corpus = ROOT / 'test-input'
    if (corpus/'maintext/gen.txt').is_file() and (corpus/'apparatus/gen.txt').is_file():
        el('#corpus-main').set_input_files(corpus/'maintext/gen.txt')
        # Replacement of one file may immediately select the compatible passage.
        el('#workspace-input-tab').click()
        el('#corpus-app').set_input_files(corpus/'apparatus/gen.txt')
        expect(el('#corpus-status')).to_contain_text('62 single-verse records')
        expect(el('#result-heading')).to_have_text('Genesis 1:1')
        expect(el('#summary')).to_contain_text('1 matched')
        expect(el('#tagged-view')).to_be_visible()
        assert el('#tagged-app').text_content() == el('#raw-app').text_content()
        assert '¶' in el('#raw-main').text_content()
        assert el('#tagged-main').text_content() == re.sub(r'^[ \t]*¶+[ \t]*', '', el('#raw-main').text_content(), flags=re.M).replace('¶','')
        expect(el('#tagged-app [data-role=citation]')).to_have_text('Ios I 27')
        expect(el('#tagged-app [data-role=witness]')).to_have_text('664')
        el('#tagged-app [data-role=citation]').click()
        expect(el('#inspector-content')).to_contain_text('Author identity · Unresolved')
        expect(el('#inspector-content')).to_contain_text('27 (unit unverified)')
        expect(el('#tagged-main .semantic-tag.related')).to_have_count(1)
        el('#tagged-app [data-role=note]').click()
        expect(el('#inspector-content')).to_contain_text('Meaning · Ambiguous')
        el('#tagged-main .semantic-tag').click()
        expect(el('#tagged-app [data-role=lemma].related')).to_have_count(1)
        el('#inspector-content button').filter(has_text='View variation unit').click()
        expect(el('#interpretation-view')).to_be_visible()
        expect(el('#semantic-entry')).to_contain_text('josephus')
        expect(el('#semantic-entry')).to_contain_text('664')
        expect(el('#semantic-entry')).to_contain_text('original [20, 28)')
        expect(el('#semantic-entry')).to_contain_text('Ambiguous')
        # P05: navigate a resolved main-text target to the exact original span,
        # then into the corresponding annotation without guessing from its text.
        mainraw=el('#raw-main').text_content()
        el('#semantic-entry .target-links .source-link').first.click()
        expect(el('#source-view')).to_be_visible()
        expect(el('#source-location-detail')).to_contain_text('original [')
        expect(el('#raw-main .source-highlight')).to_have_count(1)
        assert el('#raw-main').text_content()==mainraw
        el('#source-inspect').click()
        expect(el('#tagged-view')).to_be_visible()
        expect(el('#tagged-main .semantic-tag.active-selection')).to_have_count(1)
        expect(el('#inspector-content')).to_contain_text('Main text link')
        el('#interpretation-tab').click()
        el('.export-menu summary').click()
        with page.expect_download() as downloaded:
            el('#export-run').click()
        export = json.loads(downloaded.value.path().read_text(encoding='utf-8'))
        assert export['format'] == 'astags-diagnostic-run'
        assert export['context']['passage']['verse'] == '1'
        assert export['run']['semantics']['entries'][0]['readings'][1]['citations'][0]['ranges'][1]['value'] == '27'
        assert export['run']['syntax']['apparatus']['source']['parentSpan']['start'] == 1474
        assert export['context']['kopfleiste']['text'].startswith('MSS:')
        expect(el('#export-interchange')).to_be_enabled()
        expect(el('#interchange-status')).to_contain_text('not scholarly verification')
        with page.expect_download() as downloaded:
            el('#export-interchange').click()
        assert downloaded.value.suggested_filename.endswith('-interchange.json')
        interchange = json.loads(downloaded.value.path().read_text(encoding='utf-8'))
        assert interchange['format'] == 'astags-interchange' and interchange['semanticStatus'] == 'partial'
        assert interchange['entries'] == export['run']['semantics']['entries']
        assert interchange['sources'][1]['parentSpan']['start'] == 1474
        assert 'run' not in interchange
        el('.export-menu summary').click()
        el('#syntax-tab').click()
        expect(el('#syntax-view')).to_be_visible()
        expect(el('#interpretation-view')).to_be_hidden()
        expect(el('#fragment-title')).to_contain_text('original [1474, 1516)')
        el('#syntax-tab').press('ArrowLeft')
        expect(el('#diagnostics-view')).to_be_visible()
        el('#tokens-tab').click()
        el('#tokens-view details').first.locator('summary').click()
        expect(el('#app-tokens')).to_contain_text('original [1474, 1482)')
        el('#source-tab').click()
        expect(el('#raw-app')).to_contain_text('Ios I 27')
        # Navigation stays in the Original view; no extra parse click.
        el('#next-passage').click()
        expect(el('#corpus-verse')).to_have_value('2')
        expect(el('#result-heading')).to_have_text('Genesis 1:2')
        expect(el('#source-view')).to_be_visible()
        expect(el('#raw-app')).to_contain_text('τῆς] του 125')
        el('#previous-passage').click()
        expect(el('#source-view')).to_be_visible()
        expect(el('#result-heading')).to_have_text('Genesis 1:1')
        el('#tagged-tab').click()
        # P06c: show provisional syntax on the damaged verse, never semantic links.
        el('#corpus-verse').select_option('6')
        expect(el('#result-heading')).to_have_text('Genesis 1:6')
        expect(el('#tagged-coverage')).to_contain_text('5 provisional units')
        expect(el('#tagged-notice')).to_contain_text('boundaries are unconfirmed')
        assert el('#tagged-app').text_content()==el('#raw-app').text_content()
        assert el('#tagged-main [data-provisional=true]').count()==0
        candidate=el('#tagged-app [data-provisional=true][data-role=citation]').filter(has_text='Eus VIII 1.383')
        expect(candidate).to_have_count(1)
        candidate.hover()
        expect(el('#annotation-tooltip')).to_contain_text('Provisional syntax only')
        expect(el('#annotation-tooltip')).not_to_contain_text('Reference evidence')
        candidate.click()
        expect(el('#annotation-tooltip')).to_be_hidden()
        expect(el('#inspector-content')).to_contain_text('Provisional grammar role')
        expect(el('#inspector-content')).to_contain_text('not established')
        assert el('#inspector-content button').filter(has_text='View variation unit').count()==0
        expect(el('#export-interchange')).to_be_enabled()
        el('#syntax-tab').click()
        el('#fragments button[data-state=unmatched]').click()
        expect(el('#trees')).to_contain_text('Alternative framing — provisional syntax only')
        el('#tagged-tab').click()
        # M04-P02: the source-local Philo alternative now has a contextual
        # note; its arrow is attached to the reading, not semantically resolved.
        el('#corpus-verse').select_option('31')
        expect(el('#result-heading')).to_have_text('Genesis 1:31')
        arrow=el('#tagged-app [data-role=note][data-lexical-only=false]').filter(has_text=re.compile(r'^↓$'))
        expect(arrow).to_have_count(1)
        arrow.scroll_into_view_if_needed();arrow.click()
        expect(el('#inspector-content')).to_contain_text('Meaning · Ambiguous')
        expect(el('#inspector-content')).to_contain_text('metobelus')
        expect(el('#inspector-content')).to_contain_text('apparatus-II-reference')
        assert el('#tagged-app').text_content()==el('#raw-app').text_content()
        assert el('#inspector-content button').filter(has_text='View variation unit').count()==1
        expect(el('#tagged-app .semantic-tag[aria-pressed=true]')).to_have_count(1)
        local=el('#tagged-app [data-role=note]').filter(has_text='GHP')
        expect(local).to_have_count(1);local.click()
        expect(el('#inspector-content')).to_contain_text('Meaning · Unresolved')
        expect(el('#inspector-content')).to_contain_text('local-patristic-source-alternative')
        # Individual-file input is deliberately not eligible for persisted reviews.
        expect(el('#inspector-content .review-action')).to_have_count(0)
        # P06b: identify the preceding page, but never stitch an orphaned entry.
        el('#corpus-verse').select_option('29')
        expect(el('#result-heading')).to_have_text('Genesis 1:29')
        continuation=el('#corpus-record option').filter(has_text='continuation candidate from p. 81')
        expect(continuation).to_have_count(1)
        continuation_value=continuation.get_attribute('value')
        el('#corpus-record').select_option(value=continuation_value)
        expect(el('#tagged-notice')).to_contain_text('Continuation candidate from page 81')
        expect(el('#tagged-notice')).to_contain_text('Source parts remain separate')
        expect(el('#tagged-app')).to_contain_text('παντα rell')
        assert el('#tagged-app').text_content()==el('#raw-app').text_content()
        expect(el('#tagged-header-state')).to_contain_text('availability not interpreted')
        # M04-P04: optional joined analysis, with both page coordinates and
        # no change to the original record or its existing review/export scope.
        panel=el('#continuation-analysis')
        expect(panel).to_be_visible()
        expect(panel.locator('.continuation-piece')).to_have_count(2)
        expect(panel).to_contain_text('Page 81')
        expect(panel).to_contain_text('Page 82')
        expect(panel).to_contain_text('πᾶν')
        expect(panel).to_contain_text('παντα rell')
        original=el('#tagged-app').text_content()
        panel.get_by_role('button',name='Analyze as one unit').click()
        expect(panel.locator('.continuation-output')).to_be_visible()
        expect(panel.locator('.continuation-output')).to_contain_text('No main-text alignment or Kopfleiste inference')
        tag=panel.locator('.continuation-output .semantic-tag[data-role=variant]').filter(has_text='παντα').first
        expect(tag).to_be_visible();tag.click()
        expect(panel.locator('.continuation-inspector')).to_contain_text('Original source [')
        expect(panel.locator('.continuation-inspector')).to_contain_text('Page 82')
        expect(panel.locator('.continuation-output .review-action')).to_have_count(0)
        assert el('#tagged-app').text_content()==original==el('#raw-app').text_content()
        panel.get_by_role('button',name='Open record').click()
        expect(el('#corpus-record')).not_to_have_value(continuation_value)
        expect(panel).to_be_visible()
        expect(panel.get_by_role('button',name='Analyze as one unit')).to_be_visible()
        el('#corpus-verse').select_option('1')
        expect(panel).to_be_hidden()
        expect(el('#result-heading')).to_have_text('Genesis 1:1')
        # Syntax-only Apparatus II remains diagnostic-only, with an explicit reason.
        expect(el('#apparatus-sections [data-section="2"]')).to_contain_text('source only')
        el('#apparatus-sections [data-section="2"]').click()
        expect(el('#run-status')).to_have_text('Source only')
        expect(el('#run-status')).to_have_attribute('data-state','neutral')
        expect(el('#tagged-notice')).to_contain_text('Source only')
        assert el('#tagged-app .semantic-tag').count() == 0
        expect(el('#export-interchange')).to_be_disabled()
        expect(el('#export-run')).to_be_enabled()
        expect(el('#interchange-status')).to_contain_text('Interchange unavailable')
        el('#diagnostics-tab').click()
        expect(el('#diagnostics')).to_contain_text('diagnostic-only')
        # A blank selector and invalid replacement must clear stale results.
        el('#corpus-verse').select_option('')
        expect(el('#parse')).to_be_disabled()
        expect(el('#document-preview')).to_be_hidden()
        expect(el('#result')).to_be_hidden()
        expect(el('#export-interchange')).to_be_disabled()
        el('#corpus-verse').select_option('2')
        el('#workspace-input-tab').click()
        el('#corpus-app').set_input_files({'name':'invalid.txt','mimeType':'text/plain','buffer':b'\xff'})
        expect(el('#corpus-app-info')).to_contain_text('INGEST_INVALID_UTF8')
        expect(el('#parse')).to_be_disabled()
        expect(el('#document-preview')).to_be_hidden()
        print('PASS: auto navigation, tags, source links, Original view persistence, exports and invalid replacement')
    else:
        print('SKIP: private Genesis files absent')
    # Multiple records of one section are separate source parts, including
    # inherited continuation candidates. Missing verses are not fabricated.
    if el('#workspace-input').is_hidden(): el('#workspace-input-tab').click()
    if el('#individual-files').get_attribute('open') is None: el('#individual-files summary').click()
    el('#corpus-main').set_input_files({'name':'parts-main.txt','mimeType':'text/plain','buffer':'Gen. 1:1 α β\nGen. 1:3 γ\nGen. 2:1 δ\n'.encode()})
    if el('#workspace-input').is_hidden(): el('#workspace-input-tab').click()
    el('#corpus-app').set_input_files({'name':'parts-app.txt','mimeType':'text/plain','buffer':'[Vol. I, p. 75]\n#1 #1 α] ε 125\nβ] ζ 125\n#3 γ] η 125\n#2 #1 δ] θ 125\n'.encode()})
    expect(el('#result-heading')).to_have_text('Genesis 1:1')
    expect(el('#record-choice')).to_be_visible()
    expect(el('#corpus-record option').nth(1)).to_contain_text('Part 1 of 2')
    expect(el('#corpus-record option').nth(2)).to_contain_text('continuation candidate')
    el('#corpus-record').select_option(index=2)
    expect(el('#result-locator')).to_contain_text('Continuation candidate')
    expect(el('#raw-app')).to_contain_text('β] ζ 125')
    el('#next-passage').click();expect(el('#result-heading')).to_have_text('Genesis 1:3')
    expect(el('#record-choice')).to_be_hidden()
    el('#next-passage').click();expect(el('#result-heading')).to_have_text('Genesis 2:1')
    expect(el('#next-passage')).to_be_disabled()
    el('#corpus-chapter').select_option('1');expect(el('#result-heading')).to_have_text('Genesis 1:1')
    el('#workspace-input-tab').click()
    el('#mode-manual').check()
    expect(el('#apparatus')).to_have_value('βιβ|βλος γενεσεως')
    expect(el('#parse')).to_be_enabled()
    el('#app-file').set_input_files({'name':'excerpt.txt','mimeType':'text/plain','buffer':'λόγος] ῥῆμα 11\r\n'.encode()})
    expect(el('#apparatus')).to_have_attribute('readonly','')
    el('#parse').click()
    el('#interpretation-tab').click()
    expect(el('#summary')).to_contain_text('1 matched')
    expect(el('#run-metadata')).to_contain_text('local file: excerpt.txt')
    el('#workspace-input-tab').click()
    el('#app-clear').click()
    expect(el('#parse')).to_be_disabled()
    el('#settings summary').click()
    if args.offline: assert page.evaluate('globalThis.evidenceRequests') == 1 # no reads on parsing/navigation
    el('#profile').select_option('custom')
    expect(el('#parse')).to_be_disabled()
    el('#custom').set_input_files({'name':'bad.json','mimeType':'application/json','buffer':b'{}'})
    expect(el('#edition-name')).to_have_text('Invalid profile')
    expect(el('#edition-status')).to_have_attribute('data-state','failed')
    el('#custom').set_input_files({'name':'too-big.json','mimeType':'application/json','buffer':b' ' * (512 * 1024 + 1)})
    expect(el('#profile-status')).to_contain_text('Profile exceeds 524288 bytes')
    expect(el('#parse')).to_be_disabled()
    el('#custom').set_input_files(ROOT/'profiles/drafts/genesis.json')
    expect(el('#profile-status')).to_contain_text('draft profile')
    expect(el('#profile-status')).to_contain_text('no edition evidence configured')
    el('#apparatus').fill('λόγος] ῥῆμα 11')
    expect(el('#parse')).to_be_enabled()
    el('#parse').click()
    el('#interpretation-tab').click()
    expect(el('#summary')).to_contain_text('1 matched')
    # Partial parse export and result invalidation.
    el('#workspace-input-tab').click()
    el('#apparatus').fill('λόγος] ῥῆμα 11; φωνή XYZ')
    expect(el('#workspace-results-tab')).to_be_disabled()
    el('#parse').click()
    el('#interpretation-tab').click()
    expect(el('#semantic-entry')).to_contain_text('Unsupported readings')
    raw=el('#raw-app').text_content()
    el('#semantic-entry .reading-heading .source-link').first.click()
    expect(el('#source-view')).to_be_visible()
    expect(el('#raw-app .source-highlight')).to_contain_text('ῥῆμα 11')
    assert el('#raw-app').text_content()==raw
    el('#interpretation-tab').click()
    el('#semantic-entry .unsupported-readings .source-link').first.click()
    expect(el('#raw-app .source-highlight')).to_have_count(1)
    assert el('#raw-app').text_content()==raw
    el('#interpretation-tab').click()

    if el('.export-menu').get_attribute('open') is None: el('.export-menu summary').click()
    with page.expect_download() as downloaded:
        el('#export-run').click()
    partial = json.loads(downloaded.value.path().read_text(encoding='utf-8'))
    assert partial['run']['syntax']['apparatus']['fragments'][0]['status'] == 'unmatched'
    assert len(partial['run']['semantics']['entries'][0]['readings']) == 1
    expect(el('#export-interchange')).to_be_enabled()
    if el('.export-menu').get_attribute('open') is None: el('.export-menu summary').click()
    with page.expect_download() as downloaded:
        el('#export-interchange').click()
    interchange = json.loads(downloaded.value.path().read_text(encoding='utf-8'))
    assert interchange['fragments'][0]['status'] == 'unmatched'
    assert interchange['entries'][0]['unsupported']
    # New P06 linked witness notation is compact and not presented as positive attestations.
    el('#workspace-input-tab').click()
    el('#apparatus').fill('λόγος] ῥῆμα C-25 72-82 125')
    el('#parse').click()
    el('#interpretation-tab').click()
    expect(el('#summary')).to_contain_text('1 matched')
    linked = el('#semantic-entry details').filter(has_text='Linked witnesses').first
    expect(linked.locator(':scope > summary')).to_contain_text('C-25')
    assert linked.get_attribute('open') is None
    linked.locator(':scope > summary').click()
    expect(linked).to_contain_text('Siglum · C')
    expect(linked).to_contain_text('Membership / linked set')
    if el('.export-menu').get_attribute('open') is None: el('.export-menu summary').click()
    with page.expect_download() as downloaded:
        el('#export-run').click()
    exported = json.loads(downloaded.value.path().read_text(encoding='utf-8'))
    r = exported['run']['semantics']['entries'][0]['readings'][0]
    assert len(r['linkedAttestations']) == 2 and len(r['attestations']) == 1
    assert r['linkedAttestations'][0]['relation']['state'] == 'unresolved'
    # P06b: omission and implicit reading share the existing clean interpretation panel.
    el('#workspace-input-tab').click()
    el('#apparatus').fill('om λόγος 125')
    el('#parse').click()
    el('#interpretation-tab').click()
    expect(el('#summary')).to_contain_text('1 matched')
    expect(el('#semantic-entry')).to_contain_text('omission')
    expect(el('#semantic-entry')).to_contain_text('(no variant text)')
    el('#workspace-input-tab').click()
    el('#apparatus').fill('ῥῆμα 125')
    el('#parse').click()
    el('#interpretation-tab').click()
    expect(el('#semantic-entry')).to_contain_text('Implicit lemma')
    expect(el('#semantic-entry')).to_contain_text('Target not established')
    if el('.export-menu').get_attribute('open') is None: el('.export-menu summary').click()
    with page.expect_download() as downloaded:
        el('#export-run').click()
    implicit = json.loads(downloaded.value.path().read_text(encoding='utf-8'))
    e = implicit['run']['semantics']['entries'][0]
    assert e['lemma']['notation'] == 'implicit' and e['lemma']['target']['state'] == 'unresolved'
    assert e['readings'][0]['operation']['state'] == 'unresolved'
    # P05: an inferred/missing lemma can have a zero-width source anchor.
    # Switching views must dismiss the export overlay, not obscure source links.
    el('#diagnostics-tab').click()
    assert el('.export-menu').get_attribute('open') is None
    finding=el('.diagnostic').filter(has_text='SEM_LEMMA_UNRESOLVED').first
    finding.locator('.source-link').click()
    expect(el('#raw-app .source-anchor')).to_have_count(1)
    expect(el('#source-location-detail')).to_contain_text('position between characters')
    assert el('#raw-app').text_content()=='ῥῆμα 125'
    expect(el('#source-inspect')).to_be_hidden()
    el('#source-back').click()
    expect(finding.locator('.source-link')).to_be_focused()
    # M02-P02: inferred target is not described as missing in the workbench.
    el('#workspace-input-tab').click()
    el('#main-text').fill('α β γ δ')
    el('#apparatus').fill('α] ε 125 | γ β 125 | γ δ] ζ 125')
    el('#parse').click()
    el('#interpretation-tab').click()
    el('#semantic-select').select_option('1')
    expect(el('#semantic-entry')).to_contain_text('Inferred main-text target')
    expect(el('#semantic-entry')).to_contain_text('β γ')
    expect(el('#semantic-entry')).to_contain_text('transposition')
    # M02-P03: repeated anchors and the actual deletion stay in the existing interpretation card.
    el('#workspace-input-tab').click()
    el('#main-text').fill('α β α')
    el('#apparatus').fill('α 1o◠2o 125 = 𝔐')
    el('#parse').click()
    # M03-P04: the middle of three touching annotated runs must paint above
    # both neighbours, including the reported same-background case. Temporarily
    # use the lemma colors on the operator to simulate that case; no source or
    # parser change. Sample the actual Chromium-painted pixels on both sides.
    arc=el('#tagged-app .semantic-tag').filter(has_text=re.compile(r'^◠$'))
    color=arc.evaluate('''e => {
      const a=e.previousElementSibling,b=e.nextElementSibling;
      if(!a||!b||a.dataset.role!=='lemma'||b.dataset.role!=='lemma')throw Error('Missing adjacent lemma runs');
      const style=getComputedStyle(a);for(const v of ['--tag-bg','--tag-fg'])e.style.setProperty(v,style.getPropertyValue(v));
      return style.getPropertyValue('--tag-fg').trim();
    }''')
    arc.hover();page.keyboard.press('Escape')
    assert arc.evaluate('''e=>{const a=e.previousElementSibling.getBoundingClientRect(),b=e.nextElementSibling.getBoundingClientRect(),r=e.getBoundingClientRect();return Math.abs(a.right-r.left)<1&&Math.abs(b.left-r.right)<1&&[e.previousElementSibling,e.nextElementSibling].every(n=>Number(getComputedStyle(n).zIndex)<Number(getComputedStyle(e).zIndex));}''')
    bounds=arc.bounding_box()
    pixels=page.evaluate('''async ({png,r})=>{
      const bitmap=await createImageBitmap(new Blob([Uint8Array.from(atob(png),c=>c.charCodeAt(0))],{type:'image/png'}));
      const canvas=document.createElement('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height;
      const ctx=canvas.getContext('2d');ctx.drawImage(bitmap,0,0);
      const y=Math.round(r.y+5);return [Math.floor(r.x)-1,Math.ceil(r.x+r.width)].map(x=>Array.from(ctx.getImageData(x,y,1,1).data).slice(0,3));
    }''',{'png':base64.b64encode(page.screenshot()).decode(),'r':bounds})
    rgb=[int(color[i:i+2],16) for i in (1,3,5)]
    assert all(max(abs(a-b) for a,b in zip(pixel,rgb))<=20 for pixel in pixels),(pixels,rgb,bounds)
    arc.evaluate("e=>{e.style.removeProperty('--tag-bg');e.style.removeProperty('--tag-fg')}")
    arc.click();expect(arc).to_have_class(re.compile('active-selection'))
    expect(el('#tagged-main .semantic-tag.related')).to_have_count(2)
    arc.press('ArrowRight');expect(el('#tagged-app .semantic-tag').filter(has_text=re.compile('^2o$'))).to_be_focused()
    expect(arc).to_have_attribute('aria-pressed','true')
    page.keyboard.press('ArrowLeft')
    expect(arc).to_be_focused()
    page.set_viewport_size({'width':390,'height':900})
    el('#inspect-selection').click();expect(el('#inspector-heading')).to_be_focused()
    el('#return-to-selection').click();expect(arc).to_be_focused()
    expect(el('#tagged-app')).to_have_text('α 1o◠2o 125 = 𝔐')
    assert el('#tagged-app').text_content()==el('#raw-app').text_content()
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    el('#clear-inspector').click();expect(arc).to_be_focused();expect(arc).to_have_attribute('aria-pressed','false')
    expect(el('#inspect-selection')).to_be_hidden();expect(el('#return-to-selection')).to_be_hidden()
    page.set_viewport_size({'width':1280,'height':900})
    print('PASS: same-colour adjacent paint, selection persistence, keyboard navigation and mobile inspector round trip')
    el('#interpretation-tab').click()
    expect(el('#summary')).to_contain_text('1 matched')
    expect(el('#semantic-entry')).to_contain_text('homoioteleuton')
    expect(el('#semantic-entry')).to_contain_text('Operation target')
    expect(el('#semantic-entry')).to_contain_text('α β')
    agreement = el('#semantic-entry details').filter(has_text='Agreement').first
    expect(agreement.locator('summary')).to_contain_text('scope unresolved')
    assert agreement.get_attribute('open') is None
    if el('.export-menu').get_attribute('open') is None: el('.export-menu summary').click()
    with page.expect_download() as downloaded:
        el('#export-run').click()
    arc = json.loads(downloaded.value.path().read_text(encoding='utf-8'))
    e = arc['run']['semantics']['entries'][0]
    assert e['lemma']['target']['state'] == 'resolved'
    assert [(s['start'],s['end']) for s in e['lemma']['target']['selected']['value']['segments']] == [(0,1),(4,5)]
    assert [(s['start'],s['end']) for s in e['readings'][0]['target']['selected']['value']['segments']] == [(0,3)]
    assert e['readings'][0]['omissionCause']['selected']['value'] == 'homoioteleuton'
    assert e['readings'][0]['agreements'][0]['scope']['state'] == 'unresolved'
    # P06d: citation work details and qualifications stay within the interpretation card.
    el('#workspace-input-tab').click()
    el('#main-text').fill('λόγος')
    el('#apparatus').fill('λόγος] β BoK Eus VIII 1.383 2.67 Tht I 1992te IV 465 LatAug Gen ad litt III 18')
    el('#parse').click()
    el('#interpretation-tab').click()
    expect(el('#summary')).to_contain_text('1 matched')
    expect(el('#semantic-entry')).to_contain_text('Cited work/edition · Gen ad litt')
    expect(el('#semantic-entry')).to_contain_text('Citation qualification · te')
    if el('.export-menu').get_attribute('open') is None: el('.export-menu summary').click()
    with page.expect_download() as downloaded:
        el('#export-run').click()
    result = json.loads(downloaded.value.path().read_text(encoding='utf-8'))
    citations = result['run']['semantics']['entries'][0]['readings'][0]['citations']
    assert [x['value'] for x in citations[0]['ranges']] == ['VIII','1.383','2.67']
    assert [x['value'] for x in citations[1]['ranges']] == ['I','1992','IV','465']
    assert citations[1]['qualifications'][0]['meaning']['candidates'][0]['value'] == 'printed-text-reading'
    assert citations[2]['work']['state'] == 'unresolved'
    # P06e: lemma and counter evidence remain separate, collapsed, and exportable.
    el('#workspace-input-tab').click()
    el('#apparatus').fill('λόγος A] β La (sed hab Ambr passim ) Bo')
    el('#parse').click()
    el('#interpretation-tab').click()
    expect(el('#summary')).to_contain_text('1 matched')
    lemma = el('#semantic-entry details').filter(has_text='Lemma-side evidence').first
    counter = el('#semantic-entry details').filter(has_text='Counter-attestation').first
    assert lemma.get_attribute('open') is None and counter.get_attribute('open') is None
    counter.locator('summary').click()
    expect(counter).to_contain_text('Exception to preceding evidence · La')
    expect(counter).to_contain_text('Citation extent · passim')
    if el('.export-menu').get_attribute('open') is None: el('.export-menu summary').click()
    with page.expect_download() as downloaded:
        el('#export-run').click()
    result = json.loads(downloaded.value.path().read_text(encoding='utf-8'))
    e = result['run']['semantics']['entries'][0]
    r = e['readings'][0]
    assert len(e['lemmaEvidence']['attestations']) == 1
    assert len(r['attestations']) == 2 and not r['citations']
    assert r['counterEvidence'][0]['meaning']['selected']['value'] == 'lemma-support'
    assert len(r['counterEvidence'][0]['citations']) == 1
    el('#workspace-input-tab').click()
    el('#apparatus').fill('λόγος] -ον 125')
    el('#parse').click()
    el('#interpretation-tab').click()
    expect(el('#semantic-entry')).to_contain_text('notation only')
    expect(el('#semantic-entry')).to_contain_text('Full variant expansion')
    # P06f: nested readings, repeated work notation and version exclusions are collapsed.
    el('#workspace-input-tab').click()
    el('#apparatus').fill('λόγος] + β (-ον 125; -οι Ios I 27) γ A Aug Gen c Man I 24 Gen ad litt III 1 12 Aeth-P: cf 18')
    el('#parse').click()
    el('#interpretation-tab').click()
    expect(el('#summary')).to_contain_text('1 matched')
    nested = el('#semantic-entry details').filter(has_text='Nested alternatives').first
    repeated = el('#semantic-entry details').filter(has_text='Repeated work notation').first
    exclusion = el('#semantic-entry details').filter(has_text='Version exclusion').first
    assert nested.get_attribute('open') is None and repeated.get_attribute('open') is None and exclusion.get_attribute('open') is None
    nested.locator('summary').click()
    expect(nested).to_contain_text('Alternative 1')
    expect(nested).to_contain_text('Attachment scope')
    expect(nested).to_contain_text('Ios I 27')
    repeated.locator('summary').click()
    expect(repeated).to_contain_text('Gen ad litt III 1 12')
    exclusion.locator('summary').click()
    expect(exclusion).to_contain_text('Excluded member · P')
    if el('.export-menu').get_attribute('open') is None: el('.export-menu summary').click()
    with page.expect_download() as downloaded:
        el('#export-run').click()
    result = json.loads(downloaded.value.path().read_text(encoding='utf-8'))
    r = result['run']['semantics']['entries'][0]['readings'][0]
    assert len(r['attestations']) == 1 and len(r['subreadings']) == 2
    assert len(r['subreadings'][0]['attestations']) == 1 and len(r['subreadings'][1]['citations']) == 1
    assert len(r['citations'][0]['workContinuations']) == 1 and r['versionExclusions'][0]['memberIdentity']['state'] == 'unresolved'
    assert r['contextualNotes'][0]['reference']['state'] == 'unresolved'
    # Collapse details before narrow viewport check.
    nested.locator('summary').click(); repeated.locator('summary').click(); exclusion.locator('summary').click()
    # M02-P06f: a sign's witness is not exposed as a reading attestation.
    el('#workspace-input-tab').click()
    el('#main-text').fill('α β γ')
    el('#apparatus').fill('α] + (※ 125) β (γ (δ Ios I 27) 72) 664')
    el('#parse').click()
    el('#tagged-tab').click()
    sign = el('#tagged-app .semantic-tag').filter(has_text='※ 125')
    expect(sign).to_have_count(1)
    sign.click()
    expect(el('#tagged-app')).to_contain_text('※ 125')
    el('#interpretation-tab').click()
    expect(el('#summary')).to_contain_text('1 matched')
    if el('.export-menu').get_attribute('open') is None: el('.export-menu summary').click()
    with page.expect_download() as downloaded:
        el('#export-run').click()
    result = json.loads(downloaded.value.path().read_text(encoding='utf-8'))
    r = result['run']['semantics']['entries'][0]['readings'][0]
    assert len(r['attestations']) == 1 and len(r['contextualNotes']) == 1
    assert r['contextualNotes'][0]['meaning']['state'] == 'unresolved'
    assert len(r['subreadings']) == 1 and len(r['subreadings'][0]['subreadings']) == 1
    assert len(r['subreadings'][0]['subreadings'][0]['citations']) == 1
    # Build 55: exercise custom/profile-only and built-in/evidence-bound contexts.
    # The preceding custom-profile tests intentionally do not load edition evidence.
    for builtin in (False, True):
        el('#workspace-input-tab').click()
        if builtin:
            if el('#settings').get_attribute('open') is None: el('#settings summary').click()
            el('#profile').select_option('genesis')
            if evidence: expect(el('#profile-status')).to_contain_text('128 draft operational reference bindings validated')
            else: expect(el('#profile-status')).to_contain_text('edition evidence unavailable')
        el('#main-text').fill('α β γ δ')
        el('#apparatus').fill('α] β (+ γ U) δ Phil I 61.2 s UFL')
        expect(el('#parse')).to_be_enabled()
        el('#parse').click()
        el('#tagged-tab').click()
        note = el('#tagged-app .semantic-tag').filter(has_text='(+ γ U)')
        expect(note).to_have_count(1)
        note.click()
        expect(el('#tagged-app')).to_have_text('α] β (+ γ U) δ Phil I 61.2 s UFL')
        el('#interpretation-tab').click()
        expect(el('#summary')).to_contain_text('1 matched')
        expect(el('#run-metadata')).to_contain_text('Citation evidence: bound' if builtin and evidence else 'Citation evidence: profile-only')
        if el('.export-menu').get_attribute('open') is None: el('.export-menu summary').click()
        with page.expect_download() as downloaded:
            el('#export-run').click()
        result = json.loads(downloaded.value.path().read_text(encoding='utf-8'))
        r = result['run']['semantics']['entries'][0]['readings'][0]
        assert r['operation']['state'] == 'unresolved' and r['variantNotation']['expansion']['state'] == 'unresolved'
        assert r['attestations'] == [] and r['subreadings'] == []
        assert r['contextualNotes'][0]['meaning']['state'] == 'unresolved'
        assert len(r['citations']) == 1 and len(r['citations'][0]['ranges']) == 2
        uses = r['citations'][0].get('referenceUses', [])
        assert sorted(u['kind'] for u in uses) == (['author-definition', 'work-definition'] if builtin and evidence else [])
    # Responsive layout: no horizontal viewport overflow.
    page.set_viewport_size({'width': 390, 'height': 844})
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    if args.offline:
        # Missing and invalid bundles never leave stale loaded status or block the old parser.
        el('#workspace-input-tab').click()
        if el('#settings').get_attribute('open') is None: el('#settings summary').click()
        for failure,expected in [('missing','edition evidence unavailable'),('invalid','edition evidence rejected')]:
            page.evaluate('(failure)=>{globalThis.failEvidence=failure}',failure)
            el('#profile').select_option('custom')
            el('#profile').select_option('genesis')
            expect(el('#profile-status')).to_contain_text(expected)
            expect(el('#profile-status')).to_contain_text('reference bindings unavailable')
            expect(el('#edition-status')).to_have_attribute('data-state','partial')
            expect(el('#parse')).to_be_enabled()
            el('#parse').click()
            expect(el('#summary')).to_contain_text('1 matched')
            expect(el('#run-metadata')).to_contain_text('Qualification evidence: profile-only')
            el('#workspace-input-tab').click()
        page.evaluate('globalThis.failEvidence=null')
        el('#profile').select_option('custom');el('#profile').select_option('genesis')
        if evidence:
            expect(el('#profile-status')).to_contain_text('128 draft operational reference bindings validated')
            page.evaluate('globalThis.failBindings=true')
            el('#profile').select_option('custom');el('#profile').select_option('genesis')
            expect(el('#profile-status')).to_contain_text('reference bindings rejected: Evidence bindings: missing record')
            expect(el('#profile-status')).to_contain_text('746 records')
            expect(el('#parse')).to_be_enabled();el('#parse').click()
            expect(el('#summary')).to_contain_text('1 matched')
            expect(el('#run-metadata')).to_contain_text('Qualification evidence: profile-only')
            el('#workspace-input-tab').click()
            page.evaluate('globalThis.failBindings=false')
            el('#profile').select_option('custom');el('#profile').select_option('genesis')
            expect(el('#profile-status')).to_contain_text('128 draft operational reference bindings validated')
            # Missing evidence must never reuse the previous consumed payload.
            el('#apparatus').fill('α] β 664c1');el('#parse').click()
            el('#tagged-app .semantic-tag').filter(has_text='c1').hover()
            expect(el('#annotation-tooltip')).to_contain_text('Reference evidence')
            el('#workspace-input-tab').click();expect(el('#annotation-tooltip')).to_be_hidden()
            page.evaluate("globalThis.failEvidence='missing'")
            el('#profile').select_option('custom');el('#profile').select_option('genesis')
            expect(el('#profile-status')).to_contain_text('edition evidence unavailable')
            el('#parse').click()
            el('#tagged-app .semantic-tag').filter(has_text='c1').hover()
            expect(el('#annotation-tooltip')).to_contain_text('No linked reference evidence was used')
            expect(el('#annotation-tooltip')).not_to_contain_text('Reference evidence')
            expect(el('#annotation-tooltip').locator('[data-original-file]')).to_have_count(0)
            el('#tagged-app .semantic-tag').filter(has_text='c1').click()
            expect(el('#inspector-content')).to_contain_text('No linked reference evidence was used')
            assert el('#inspector-content .reference-source-excerpt').count()==0
    # P06g.8: a JSON-only change crosses the complete browser pipeline. The
    # fixture is a copy in memory, never a modification of private source files.
    if args.offline and evidence:
        import copy
        changed=copy.deepcopy(evidence)
        catalog=json.loads(changed['files']['specifications.json'])
        definition=next(r for r in catalog['records'] if r['id']=='first-corrector')
        definition['meaning']='Synthetic acceptance definition'
        definition['appliesTo']=['printed-edition']
        changed['files']['specifications.json']=json.dumps(catalog,ensure_ascii=False)
        source=json.loads(changed['files']['introduction-3.json'])
        paragraph=next(p for p in source['paragraphs'] if p['id']=='p0203')
        marker=' <synthetic-source-marker>'
        paragraph['text']+=marker
        paragraph['runs'].append({'text':marker,'style':['italic']})
        changed['files']['introduction-3.json']=json.dumps(source,ensure_ascii=False)
        page.set_viewport_size({'width':1280,'height':900})
        def activate(bundle):
            el('#workspace-input-tab').click()
            if el('#settings').get_attribute('open') is None: el('#settings summary').click()
            page.evaluate('(bundle)=>{globalThis.failEvidence=null;globalThis.evidenceOverride=bundle}',bundle)
            before=page.evaluate('globalThis.evidenceRequests')
            el('#profile').select_option('custom');el('#profile').select_option('genesis')
            expect(el('#profile-status')).to_contain_text('13 witness qualification definitions enabled for interpretation')
            assert page.evaluate('globalThis.evidenceRequests')==before+1
            return before+1
        def download(button):
            if el('.export-menu').get_attribute('open') is None: el('.export-menu summary').click()
            expect(el(button)).to_be_enabled()
            with page.expect_download() as downloaded: el(button).click()
            return downloaded.value.path().read_bytes()
        def observe(bundle,expected,outcome,excerpt_text):
            requests=activate(bundle)
            el('#main-text').fill('α');el('#apparatus').fill('α] β 664c1');el('#parse').click()
            tag=el('#tagged-app .semantic-tag').filter(has_text='c1')
            expect(el('#run-metadata')).to_contain_text('Qualification evidence: bound')
            tag.hover();expect(el('#annotation-tooltip')).to_contain_text(expected)
            expect(el('#annotation-tooltip')).to_contain_text('Candidate '+outcome)
            expect(el('#annotation-tooltip').locator('[data-catalog-file="specifications.json"][data-record-id="first-corrector"]')).to_have_count(1)
            expect(el('#annotation-tooltip').locator('[data-original-file="LXXG-PENT Gen-Einleitung3.rtf"]')).to_have_count(1)
            tag.click();expect(el('#inspector-content')).to_contain_text(expected)
            excerpt=el('#inspector-content .inspector-item').first.locator('.reference-source-excerpt');excerpt.locator('summary').click()
            quote=excerpt.locator('.reference-paragraph-text');expect(quote).to_be_visible()
            assert quote.text_content()==excerpt_text
            if bundle is not None:
                assert marker in quote.locator('i').all_text_contents()
                assert quote.locator('synthetic-source-marker').count()==0
            assert el('#tagged-app').text_content()=='α] β 664c1'
            raw=download('#export-interchange');doc=json.loads(raw)
            diagnostic=json.loads(download('#export-run'))
            q=doc['entries'][0]['readings'][0]['attestations'][0]['qualifications'][0]
            dq=diagnostic['run']['semantics']['entries'][0]['readings'][0]['attestations'][0]['qualifications'][0]
            assert q==dq and q['referenceUse']['definition']['meaning']==expected
            assert q['referenceUse']['outcome']=='candidate-'+outcome
            assert bool(q['meaning']['candidates'])==(outcome=='retained')
            assert doc['version']=='0.12' and marker not in raw.decode('utf-8')
            # Repeated export of the same invocation is byte-identical. Manual
            # reparses intentionally receive new source IDs; compare provenance.
            assert download('#export-interchange')==raw
            el('#reparse').click()
            again=json.loads(download('#export-interchange'))['entries'][0]['readings'][0]['attestations'][0]['qualifications'][0]
            def stable_meaning(value):
                # Manual run IDs are intentionally different; retain all other evidence.
                value=copy.deepcopy(value)
                for candidate in value.get('candidates',[]):
                    for ev in candidate.get('evidence',[]):
                        if 'span' in ev: ev['span']['source']['localId']='manual-run'
                return value
            assert again['referenceUse']==q['referenceUse'] and stable_meaning(again['meaning'])==stable_meaning(q['meaning'])
            assert page.evaluate('globalThis.evidenceRequests')==requests
            return q['referenceUse']
        original_text=next(p['text'] for p in json.loads(evidence['files']['introduction-3.json'])['paragraphs'] if p['id']=='p0203')
        initial=observe(None,'First corrector.','retained',original_text)
        updated=observe(changed,definition['meaning'],'withheld',paragraph['text'])
        assert updated['evidenceSha256']!=initial['evidenceSha256']
        restored=observe(None,'First corrector.','retained',original_text)
        assert restored==initial
        # P06h pass 2: one citation can consume two explicitly bound descriptions.
        requests=activate(None)
        expect(el('#profile-status')).to_contain_text('46 citation definitions enabled')
        el('#main-text').fill('α');el('#apparatus').fill('α] β Ios I 72');el('#parse').click()
        expect(el('#run-metadata')).to_contain_text('Citation evidence: bound')
        tag=el('#tagged-app .semantic-tag').filter(has_text='Ios')
        tag.hover();expect(el('#annotation-tooltip')).to_contain_text('Draft author catalogue description')
        expect(el('#annotation-tooltip')).to_contain_text('Draft default-work catalogue description')
        expect(el('#annotation-tooltip').locator('[data-record-id="greek-citation-0527"]').first).to_be_attached()
        tag.click();expect(el('#inspector-content')).to_contain_text('Draft default-work catalogue description')
        excerpts=el('#inspector-content .reference-source-excerpt');assert excerpts.count()==2
        for i in range(2):
            excerpts.nth(i).locator('summary').click()
            expect(excerpts.nth(i).locator('.reference-paragraph-text')).to_contain_text('Iosephus, Flavius')
        assert el('#tagged-app').text_content()=='α] β Ios I 72'
        doc=json.loads(download('#export-interchange'));diagnostic=json.loads(download('#export-run'))
        c=doc['entries'][0]['readings'][0]['citations'][0]
        dc=diagnostic['run']['semantics']['entries'][0]['readings'][0]['citations'][0]
        assert c==dc and [u['kind'] for u in c['referenceUses']]==['author-definition','work-definition']
        assert c['ranges'][-1]['value']=='72' and c['ranges'][-1]['unit']=='other'
        assert page.evaluate('globalThis.evidenceRequests')==requests
        print('PASS: citation author/default-work hover, exact excerpts and both exports')
        # Build 57: local version provenance is attached to the written siglum only.
        expect(el('#profile-status')).to_contain_text('21 version definitions enabled')
        el('#workspace-input-tab').click();el('#apparatus').fill('α] β BoK');el('#parse').click()
        expect(el('#run-metadata')).to_contain_text('Version evidence: bound')
        tag=el('#tagged-app .semantic-tag').filter(has_text=re.compile(r'^BoK$'))
        tag.hover();expect(el('#annotation-tooltip')).to_contain_text('Draft version/local-source definition')
        expect(el('#annotation-tooltip').locator('[data-record-id="version-source-0576"]').first).to_be_attached()
        tag.click();excerpt=el('#inspector-content .reference-source-excerpt');assert excerpt.count()==1
        excerpt.locator('summary').click();expect(excerpt.locator('.reference-paragraph-text')).to_contain_text('Papyrus Bodmer III')
        assert el('#tagged-app').text_content()=='α] β BoK'
        doc=json.loads(download('#export-interchange'));diagnostic=json.loads(download('#export-run'))
        w=doc['entries'][0]['readings'][0]['attestations'][0]
        dw=diagnostic['run']['semantics']['entries'][0]['readings'][0]['attestations'][0]
        assert w==dw and w['versionDefinition']['recordId']=='version-source-0576'
        assert w['versionDefinition']['status']=='draft'
        assert page.evaluate('globalThis.evidenceRequests')==requests
        print('PASS: version-local source tooltip, excerpt and both exports')
        # P06h pass 3: source definition follows only the written operator marker.
        expect(el('#profile-status')).to_contain_text('10 operation definitions enabled')
        el('#workspace-input-tab').click();el('#apparatus').fill('α] tr post β 125');el('#parse').click()
        expect(el('#run-metadata')).to_contain_text('Operation evidence: bound')
        tag=el('#tagged-app .semantic-tag[data-role="operator"]').filter(has_text=re.compile(r'^tr$'))
        tag.hover();expect(el('#annotation-tooltip')).to_contain_text('Draft operation definition')
        expect(el('#annotation-tooltip')).to_contain_text('transposuit')
        tag.click();excerpt=el('#inspector-content .reference-source-excerpt');assert excerpt.count()==1
        excerpt.locator('summary').click();expect(excerpt.locator('.reference-paragraph-text')).to_contain_text('transposuit')
        assert el('#tagged-app').text_content()=='α] tr post β 125'
        doc=json.loads(download('#export-interchange'));diagnostic=json.loads(download('#export-run'))
        r=doc['entries'][0]['readings'][0];dr=diagnostic['run']['semantics']['entries'][0]['readings'][0]
        assert r==dr and r['operationDefinition']['referenceUse']['definition']['rule']=='destination-transposition'
        assert r['target']['state']=='unresolved' and r['operationDefinition']['span']['end']-r['operationDefinition']['span']['start']==2
        assert page.evaluate('globalThis.evidenceRequests')==requests
        print('PASS: operation marker hover, exact excerpt, unresolved target and both exports')
        # Pass 4: compound definition belongs to the relation, not its individual sigla.
        expect(el('#profile-status')).to_contain_text('4 compound definitions enabled')
        el('#workspace-input-tab').click();el('#apparatus').fill('α] β 25-72-125');el('#parse').click()
        expect(el('#run-metadata')).to_contain_text('Compound evidence: bound')
        tag=el('#tagged-app .semantic-tag[data-role="relation"]').filter(has_text=re.compile(r'^-$')).first
        tag.hover();expect(el('#annotation-tooltip')).to_contain_text('Draft compound notation definition')
        expect(el('#annotation-tooltip')).to_contain_text('Links manuscripts belonging to a group.')
        expect(el('#annotation-tooltip')).to_contain_text('Linked relationship · Unresolved')
        tag.click();excerpt=el('#inspector-content .reference-source-excerpt');assert excerpt.count()==1
        excerpt.locator('summary').click();expect(excerpt.locator('.reference-paragraph-text')).to_be_visible()
        assert el('#tagged-app').text_content()=='α] β 25-72-125'
        doc=json.loads(download('#export-interchange'));diagnostic=json.loads(download('#export-run'))
        link=doc['entries'][0]['readings'][0]['linkedAttestations'][0];dl=diagnostic['run']['semantics']['entries'][0]['readings'][0]['linkedAttestations'][0]
        assert link==dl and link['compoundDefinition']['recordId']=='linked-witnesses'
        assert link['relation']['state']=='unresolved' and link['witnessSet']['state']=='unresolved'
        assert page.evaluate('globalThis.evidenceRequests')==requests
        print('PASS: compound relation tooltip, exact excerpt, unresolved membership and both exports')
        # Build 53: contextual uncertainty and relation-level qualified composition.
        for notation,marker,scope,record in [('31(vid)','(vid)','reading','uncertain-reading'),('31*vid','*vid','original-or-corrected-state','uncertain-hand')]:
            el('#workspace-input-tab').click();el('#apparatus').fill('α] β '+notation);el('#parse').click()
            tag=el('#tagged-app .semantic-tag[data-role="qualification"]').filter(has_text=re.compile('^'+re.escape(marker)+'$'))
            tag.hover();expect(el('#annotation-tooltip')).to_contain_text('Context: '+scope)
            expect(el('#annotation-tooltip').locator(f'[data-catalog-file="specifications.json"][data-record-id="{record}"]')).to_have_count(1)
            tag.click();excerpt=el('#inspector-content .reference-source-excerpt');assert excerpt.count()==1
            excerpt.locator('summary').click();expect(excerpt.locator('.reference-paragraph-text')).to_be_visible()
            doc=json.loads(download('#export-interchange'));diagnostic=json.loads(download('#export-run'))
            q=doc['entries'][0]['readings'][0]['attestations'][0]['qualifications'][0]
            assert q==diagnostic['run']['semantics']['entries'][0]['readings'][0]['attestations'][0]['qualifications'][0]
            assert q['referenceUse']['definition']['context']['uncertaintyScope']==scope and q['meaning']['state']=='unresolved'
        el('#workspace-input-tab').click();el('#apparatus').fill('α] β 25c-72');el('#parse').click()
        tag=el('#tagged-app .semantic-tag[data-role="relation"]').filter(has_text=re.compile(r'^-$')).first
        tag.hover();expect(el('#annotation-tooltip')).to_contain_text('Qualified manuscript link')
        tag.click();excerpt=el('#inspector-content .reference-source-excerpt');assert excerpt.count()==1
        excerpt.locator('summary').click();expect(excerpt.locator('.reference-paragraph-text')).to_be_visible()
        doc=json.loads(download('#export-interchange'));link=doc['entries'][0]['readings'][0]['linkedAttestations'][0]
        assert link['compoundDefinition']['definition']['qualifiedParts'] is True and link['relation']['state']=='unresolved'
        assert link['parts'][0]['qualifications'][0]['referenceUse']['recordId']=='later-correction'
        assert page.evaluate('globalThis.evidenceRequests')==requests
        print('PASS: Build 53 contextual uncertainty and qualified link tooltip, excerpt and export')
        print('PASS: JSON-only change and restoration through parser, tooltip, inspector and both exports')
    # Build 54: one invocation exercises every evidence category and both exports.
    # This block runs in both offline DOM and live HTTP browser modes.
    if evidence:
        from collections import Counter
        fixture=json.loads((ROOT/'tests/fixtures/reference-closure.json').read_text(encoding='utf-8'))
        kinds={row[1] for row in fixture['uses']}
        def uses(value):
            if isinstance(value,dict):
                if value.get('kind') in kinds and 'evidenceSha256' in value:
                    yield value
                else:
                    for child in value.values(): yield from uses(child)
            elif isinstance(value,list):
                for child in value: yield from uses(child)
        requests=page.evaluate('globalThis.evidenceRequests') if args.offline else None
        page.set_viewport_size({'width':1280,'height':900})
        paragraphs = {file:{p['id']:p for p in json.loads(text)['paragraphs']} for file,text in evidence['files'].items() if file.startswith('introduction-')}
        el('#workspace-input-tab').click();el('#mode-manual').check()
        el('#main-text').fill(fixture['mainText'])
        el('#apparatus').fill(fixture['apparatus'])
        el('#parse').click()
        assert el('#tagged-app').text_content() == fixture['apparatus']
        for name in ['Qualification','Manuscript','Citation','Operation','Compound']:
            expect(el('#run-metadata')).to_contain_text(name+' evidence: bound')
        if el('.export-menu').get_attribute('open') is None: el('.export-menu summary').click()
        def download(selector):
            if el('.export-menu').get_attribute('open') is None: el('.export-menu summary').click()
            with page.expect_download() as downloaded: el(selector).click()
            return downloaded.value.path().read_bytes()
        raw = download('#export-interchange')
        inter = json.loads(raw)
        diag = json.loads(download('#export-run'))
        assert inter['version']=='0.12' and inter['engine']==diag['engine']
        assert inter['engine']['version'].endswith(f"+build.{build['build']}")
        assert inter['entries']==diag['run']['semantics']['entries']
        actual = list(uses(inter['entries']))
        assert Counter((u['kind'],u['recordId'],u['outcome']) for u in actual)==Counter(tuple(row[1:]) for row in fixture['uses'])
        # Exact source paragraph and formatting checks across every evidence category.
        cases = [('operator','+','addition'),('relation','-','linked-witnesses'),('witness','664','gr-witness-0271'),('qualification','te','printed-text'),('citation','Ios I 72','greek-citation-0527'),('qualification','(vid)','uncertain-reading'),('qualification','*vid','uncertain-hand')]
        for role,marker,record in cases:
            tag = el(f'#tagged-app .semantic-tag[data-role="{role}"]').filter(has_text=re.compile('^'+re.escape(marker)+'$')).first
            # Expanding a previous source excerpt can scroll the document. Reset
            # the inspector and let scrolling settle before starting a new hover.
            if el('#clear-inspector').is_enabled(): el('#clear-inspector').click()
            page.mouse.move(1,1)
            tag.scroll_into_view_if_needed()
            page.wait_for_timeout(150)
            tag.hover()
            tooltip = el('#annotation-tooltip')
            expect(tooltip.locator(f'[data-record-id="{record}"]').first).to_be_attached()
            expect(tag).to_have_attribute('aria-describedby','annotation-tooltip')
            page.keyboard.press('Escape')
            expect(tooltip).to_be_hidden()
            tag.click()
            section = el('#inspector-content .inspector-item').first
            expect(section).to_contain_text(record)
            related = [u for u in actual if u['recordId']==record]
            excerpts = section.locator('.reference-source-excerpt')
            assert excerpts.count()==len(related), record
            for i,use in enumerate(related):
                excerpt=excerpts.nth(i);excerpt.locator('summary').click()
                quotes=excerpt.locator('.reference-paragraph-text')
                assert quotes.count()==len(use['paragraphIds'])
                for j,pid in enumerate(use['paragraphIds']):
                    paragraph=paragraphs[use['sourceFile']][pid]
                    quote=quotes.nth(j);expect(quote).to_be_visible()
                    assert quote.text_content()==paragraph['text']
                    assert json.dumps(paragraph['text'],ensure_ascii=False) not in raw.decode('utf-8')
                    for style,tag_name in [('superscript','sup'),('subscript','sub'),('italic','i'),('bold','b'),('underline','u')]:
                        assert quote.locator(tag_name).all_text_contents()==[r['text'] for r in paragraph['runs'] if style in r['style']]
        # Keyboard access uses the very same tooltip, not a separate lookup.
        tag=el('#tagged-app .semantic-tag[data-role="qualification"]').filter(has_text=re.compile(r'^\*vid$'))
        tag.focus();page.keyboard.press('Shift+Tab');page.keyboard.press('Tab')
        expect(tag).to_be_focused();expect(el('#annotation-tooltip').locator('[data-record-id="uncertain-hand"]').first).to_be_attached()
        page.keyboard.press('Escape');expect(el('#annotation-tooltip')).to_be_hidden()
        assert download('#export-interchange')==raw
        if args.offline: assert page.evaluate('globalThis.evidenceRequests')==requests
        print(f'PASS: combined evidence ({len(actual)} uses), exact excerpts, keyboard tooltip and both exports')
    touch=browser.new_page(viewport={'width':390,'height':760},has_touch=True,is_mobile=True)
    touch.on('pageerror', lambda error: errors.append(str(error)))
    load_app(touch); te=touch.locator
    te('#welcome-example').tap();te('#main-text').fill('α β α');te('#apparatus').fill('α 1o◠2o 125 = 𝔐');te('#parse').tap()
    tag=te('#tagged-app .semantic-tag').filter(has_text=re.compile('^◠$'))
    tag.tap();expect(te('#inspector-heading')).to_be_focused();expect(tag).to_have_attribute('aria-pressed','true');expect(te('#annotation-tooltip')).to_be_hidden()
    assert touch.evaluate('document.documentElement.scrollWidth <= innerWidth')
    te('#return-to-selection').tap();expect(tag).to_be_focused();expect(tag).to_have_attribute('aria-pressed','true')
    te('#clear-inspector').tap();expect(tag).to_be_focused();expect(tag).to_have_attribute('aria-pressed','false')
    touch.close()
    print('PASS: touch selection, inspector focus, return and clear')
    assert not errors, errors
    print('PASS: app-owned corpus library, workspace and result tabs, diagnostic download, recovery, mode isolation, bar diagnostics, custom profiles and mobile layout' + (' (offline DOM)' if args.offline else ' (HTTP browser)'))
    browser.close()
