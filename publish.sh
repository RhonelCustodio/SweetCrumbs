#!/usr/bin/env bash
# Rebuilds and checks the Freebuff Sites bundle from the site sources.
#
#   ./publish.sh
#
# Then deploy the bundle with the Sites tool:
#   manifestPath  = freebuff-sites-build/manifest.json
#   environment   = preview first, then production
# Publishing is a separate, explicit step after that.
set -euo pipefail
cd "$(dirname "$0")"

out=freebuff-sites-build
rm -rf "$out"
mkdir -p "$out/assets"

cp index.html style.css script.js privacy.html refunds.html terms.html \
    favicon.svg favicon.ico "$out/assets/"
cp -r images downloads "$out/assets/"
cp sites/worker.js sites/manifest.json "$out/"

node --check "$out/worker.js"
node --check "$out/assets/script.js"

python3 - <<'PY'
import json, os, re, sys
from html.parser import HTMLParser

root = 'freebuff-sites-build/assets'
problems = []

# 1. Every relative src/href in the HTML must exist in the bundle.
html_files = [f for f in sorted(os.listdir(root)) if f.endswith('.html')]
for name in html_files:
    text = open(os.path.join(root, name)).read()
    for ref in sorted(set(re.findall(r'(?:src|href)="([^"#:]+)"', text))):
        if ref.startswith(('http', 'mailto', 'data:', '//')):
            continue
        # The platform serves /privacy for privacy.html, so a link without an
        # extension is satisfied by the matching page.
        target = os.path.join(root, ref.split('?')[0])
        if not os.path.exists(target) and not ref.endswith('.html'):
            target += '.html'
        if not os.path.exists(target):
            problems.append(f'{name}: missing {ref}')

# 2. Per page: no unclosed tags, unique ids, every #anchor resolves.
void = {'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link',
        'meta', 'source', 'track', 'wbr'}
for name in html_files:
    ids, anchors, stack = [], [], []

    class Check(HTMLParser):
        def handle_starttag(self, tag, attrs):
            a = dict(attrs)
            if 'id' in a:
                ids.append(a['id'])
            if tag == 'a' and a.get('href', '').startswith('#'):
                anchors.append(a['href'][1:])
            if tag not in void:
                stack.append(tag)

        def handle_endtag(self, tag):
            if tag in void:
                return
            if not stack or stack[-1] != tag:
                problems.append(f'{name}: </{tag}> closes {stack[-1:] or "nothing"}')
                return
            stack.pop()

    Check().feed(open(os.path.join(root, name)).read())
    if stack:
        problems.append(f'{name}: unclosed {stack}')
    if len(ids) != len(set(ids)):
        problems.append(f'{name}: duplicate ids')
    for anchor in anchors:
        if anchor not in ids:
            problems.append(f'{name}: #{anchor} has no target')

# 3. CSS braces.
css = open(os.path.join(root, 'style.css')).read()
if css.count('{') != css.count('}'):
    problems.append('style.css: unbalanced braces')

# 4. The sample PDF must be structurally intact.
pdf = open(os.path.join(root, 'downloads/bare-and-gloss-sample.pdf'), 'rb').read()
objs = {int(m.group(1)): m.start() for m in re.finditer(rb'(?m)^(\d+) 0 obj', pdf)}
for number, offset in objs.items():
    if not pdf[offset:].startswith(b'%d 0 obj' % number):
        problems.append(f'PDF: xref offset for object {number} is wrong')
startxref = int(pdf[pdf.rindex(b'startxref\n') + 10:].split(b'\n')[0])
if pdf[startxref:startxref + 4] != b'xref':
    problems.append('PDF: startxref does not point at the xref table')
if b'bareandgloss.example' in pdf:
    problems.append('PDF: still has the placeholder address')

# 5. The deploy manifest must parse and point at real files.
manifest_path = 'freebuff-sites-build/manifest.json'
manifest = json.load(open(manifest_path))
base = os.path.dirname(manifest_path)
for module in manifest.get('modules', []):
    if not os.path.exists(os.path.join(base, module['path'])):
        problems.append(f"manifest: missing module {module['path']}")
assets_dir = manifest.get('assetsDirectory', '').lstrip('./')
if not os.path.isdir(os.path.join(base, assets_dir)):
    problems.append('manifest: assetsDirectory is missing')

if problems:
    print('Bundle check failed:')
    for problem in problems:
        print(' -', problem)
    sys.exit(1)

print('Bundle ok:', len(html_files), 'pages,', css.count('{'),
      'CSS rules,', len(objs), 'PDF objects')
PY

echo "Built $out — deploy freebuff-sites-build/manifest.json with the Sites tool."
