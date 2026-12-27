"""Rebuilds cad-viewer/ (the DWG and DXF viewer of the staff page) from tools/cad-viewer/viewer.js.
Needs Node.js. The parts are downloaded to a temporary folder, not into the website.
After a rebuild, raise viewer.js?v= in cad-viewer/index.html."""
import shutil, subprocess, tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = HERE.parent.parent / 'cad-viewer'
npm, npx = shutil.which('npm'), shutil.which('npx')
if not npm or not npx:
    raise SystemExit('Node.js is needed: https://nodejs.org')

with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as t:
    t = Path(t)
    for f in ('package.json', 'viewer.js'):
        shutil.copy(HERE / f, t / f)
    subprocess.run([npm, 'install', '--ignore-scripts', '--no-audit', '--no-fund', '--legacy-peer-deps'], cwd=t, check=True)
    subprocess.run([npx, 'esbuild', 'viewer.js', '--bundle', '--format=esm', '--minify', '--legal-comments=eof', '--outfile=out.js'], cwd=t, check=True)
    m = t / 'node_modules' / '@mlightcad'
    shutil.copy(t / 'out.js', OUT / 'viewer.js')
    for f in ('libredwg-parser-worker.js', 'libredwg-web.wasm'):
        shutil.copy(m / 'libredwg-converter' / 'dist' / f, OUT / f)
    shutil.copy(m / 'cad-simple-viewer' / 'dist' / 'mtext-renderer-worker.js', OUT / 'mtext-renderer-worker.js')
    shutil.copy(m / 'libredwg-converter' / 'LICENSE', OUT / 'LICENSE-libredwg.txt')
print('Done:', OUT)
