"""Operator acceptance against an actual authorized HTTPS deployment.
No review is written unless --submit-test-review is explicitly supplied.
Requires Python Playwright and the selected browser; never disables TLS/CSP.
"""
import argparse
import os
import re
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('origin', help='Exact HTTPS origin (without trailing slash)')
parser.add_argument('--release-id', required=True, help='Expected RBM release ID, or standalone for no RBM metadata')
parser.add_argument('--browser', choices=['chromium', 'firefox', 'webkit'], default='chromium')
parser.add_argument('--executable', help='Optional installed executable for the selected browser')
parser.add_argument('--submit-test-review', action='store_true', help='Write one explicitly marked non-scholarly operator test record')
args = parser.parse_args()
u = urlsplit(args.origin)
if u.scheme != 'https' or not u.hostname or u.username or u.password or u.path or u.query or u.fragment or args.origin != f'https://{u.netloc}':
    parser.error('Supply an exact HTTPS origin without a path, credentials or trailing slash.')
if args.release_id != 'standalone' and not re.fullmatch(r'rbm-[A-Za-z0-9_-]{1,120}', args.release_id):
    parser.error('Supply the expected RBM release ID (or standalone).')
user, password = os.environ.get('ASTAGS_SMOKE_USER'), os.environ.get('ASTAGS_SMOKE_PASSWORD')
if (user is None) != (password is None):
    parser.error('Set both ASTAGS_SMOKE_USER and ASTAGS_SMOKE_PASSWORD for optional HTTP Basic authentication.')
credentials = {'username': user, 'password': password, 'origin': args.origin} if user is not None else None
expected_release = None if args.release_id == 'standalone' else args.release_id

with sync_playwright() as pw:
    browser = getattr(pw, args.browser).launch(headless=True, executable_path=args.executable)
    try:
        context = browser.new_context(viewport={'width': 1280, 'height': 900}, http_credentials=credentials)
        context.set_default_timeout(20000)
        # No body/edition excerpts are printed. Never follow a redirect to another origin.
        def get(path, status, headers=None):
            response = context.request.get(args.origin + path, headers=headers, max_redirects=0, timeout=20000)
            assert response.status == status, f'{path}: expected HTTP {status}, got {response.status}'
            return response
        health = get('/api/health', 200)
        assert health.json() == {'status': 'ok', 'application': 'astags', 'mode': 'hosted', 'releaseId': expected_release}, 'Unexpected active release identity'
        assert 'no-store' in health.headers.get('cache-control', '')
        html = get('/web/', 200)
        assert "frame-ancestors 'none'" in html.headers.get('content-security-policy', '')
        assert html.headers.get('strict-transport-security')
        for path in ['/api/corpora', '/.rbm-release.json', '/hosted-approval.json', '/shared/astags.env', '/shared/reviews/reviews.jsonl', '/test-input/maintext/gen.txt', '/reference-data/sources/genesis/manifest.json', '/benchmark-results/gen-diagnostics.json']:
            get(path, 404)
        get('/api/reviews', 405)
        get('/api/catalogue', 403)
        print('PASS: HTTPS, active release, security headers and denied private routes')
        page = context.new_page()
        problems = []
        # Do not log full URLs, exception messages or response bodies: they may contain private data.
        page.on('pageerror', lambda _: problems.append('Uncaught browser error'))
        page.on('console', lambda message: problems.append('CSP violation') if message.type == 'error' and re.search(r'Content Security Policy|CSP', message.text, re.I) else None)
        page.on('requestfailed', lambda _: problems.append('Browser request failed'))
        page.on('response', lambda response: problems.append(f'Browser HTTP {response.status}') if response.status >= 400 else None)
        page.goto(args.origin + '/web/', wait_until='load')
        assert urlsplit(page.url).netloc == u.netloc and page.url.startswith(args.origin + '/'), 'Unexpected browser origin'
        assert page.evaluate('isSecureContext'), 'Browser does not consider the page secure'
        el = page.locator
        expect(el('body')).to_have_attribute('data-hosted', 'true')
        expect(el('#welcome-open')).to_be_enabled(timeout=30000)
        el('#header-about').click(); expect(el('#about-dialog')).to_be_visible()
        expect(el('#about-close')).to_have_accessible_name('Close About ASTAGS')
        expect(el('#about-dialog')).to_contain_text('Using ASTAGS')
        page.keyboard.press('Escape'); expect(el('#about-dialog')).to_be_hidden(); expect(el('#header-about')).to_be_focused()
        el('#welcome-open').click(); expect(el('#library-load')).to_be_enabled(timeout=30000)
        el('#library-load').click(); expect(el('#result')).to_be_visible(timeout=60000)
        expect(el('#result-heading')).to_contain_text('Genesis')
        expect(el('#review-passage')).to_be_visible()
        original = el('#raw-app').text_content()
        assert original and el('#tagged-app').text_content() == original, 'Apparatus display does not preserve source'
        # All six views, stable workspace geometry, keyboard tab navigation.
        for width, height in [(1280, 900), (390, 650)]:
            page.set_viewport_size({'width': width, 'height': height})
            geometry = lambda: el('#workspace-results').evaluate('e=>{const r=e.getBoundingClientRect();return {x:r.x+scrollX,y:r.y+scrollY,width:r.width}}')
            anchor = geometry()
            for name in ['tagged', 'interpretation', 'source', 'diagnostics', 'syntax', 'tokens']:
                el(f'#{name}-tab').click(); expect(el(f'#{name}-view')).to_be_visible()
                box = geometry()
                assert all(abs(box[key] - anchor[key]) <= 1 for key in ['x', 'y', 'width']), 'Workspace geometry changed between result views'
            el('#tokens-tab').focus(); page.keyboard.press('Home'); expect(el('#tagged-tab')).to_be_focused()
            expect(el('#tagged-tab')).to_have_attribute('aria-selected', 'true')
        page.set_viewport_size({'width': 1280, 'height': 900})
        tags = el('#tagged-app .semantic-tag')
        if tags.count():
            tags.first.focus(); page.keyboard.press('Enter'); expect(el('#clear-inspector')).to_be_enabled()
        # Use the passage-level action even if the approved sample begins with unrecognized notation.
        el('#review-passage').click(); expect(el('#review-dialog')).to_be_visible()
        expect(el('#review-close')).to_have_accessible_name('Close review note')
        el('#review-assessment').select_option('observation')
        if args.submit_test_review:
            el('#review-note').fill('OPERATOR DEPLOYMENT SMOKE TEST — not a scholarly assessment.')
            el('#review-submit').click(); expect(el('#review-status')).to_contain_text('Review saved. Reference:', timeout=35000)
            # This reference is safe to retain and lets the maintainer find the test record.
            print(el('#review-status').inner_text())
        el('#review-close').click(); expect(el('#review-dialog')).to_be_hidden()
        # Verify a real export downloads without writing to a permanent destination.
        el('.export-menu summary').click()
        with page.expect_download() as downloaded:
            el('#export-run').click()
        download = downloaded.value
        assert download.failure() is None and download.suggested_filename.endswith('.json')
        download.delete()
        # Verify hidden local controls and browser-only manual excerpts.
        el('#workspace-input-tab').click(); expect(el('#individual-files')).to_be_hidden()
        el('#mode-manual').check(); expect(el('#main-file')).to_be_hidden()
        el('#main-text').fill('λόγος'); el('#apparatus').fill('λόγος] ῥῆμα 11'); el('#parse').click()
        expect(el('#result')).to_be_visible(); expect(el('#review-passage')).to_be_hidden()
        assert not problems, problems
        print(f'PASS: {args.browser} actual HTTPS researcher workflow (review write: {args.submit_test_review})')
    finally:
        browser.close()
