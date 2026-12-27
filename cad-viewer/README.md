# Drawing viewer

Opens DWG and DXF files in the browser for the staff page and the client portal (`open.js` is the pop-up). The files are read on the visitor's own device.
Source: `tools/cad-viewer/`. Rebuild: `python tools/cad-viewer/build.py`.

Made with:

- [cad-simple-viewer](https://github.com/mlightcad/mlightcad) and its parts, by mlightcad (MIT licence).
- `libredwg-parser-worker.js` and `libredwg-web.wasm`: [GNU LibreDWG](https://www.gnu.org/software/libredwg/) through
  [@mlightcad/libredwg-converter](https://www.npmjs.com/package/@mlightcad/libredwg-converter) 3.16.31, unchanged.
  GNU GPL version 3, see `LICENSE-libredwg.txt`. Source code: https://github.com/mlightcad/realdwg-web,
  https://github.com/mlightcad/libredwg-web and https://github.com/LibreDWG/libredwg.
