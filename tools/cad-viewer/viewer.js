/* The drawing viewer (cad-viewer/index.html): shows a DWG or DXF in the browser. Nothing is uploaded anywhere.
   The page that opens it, in a frame, sends { cad: 'open', name, data: ArrayBuffer } and hears { cad: 'ready' | 'shown' | 'failed' } back.
   After a change here run: python tools/cad-viewer/build.py */
import { AcApDocManager, AcApSettingManager, AcEdOpenMode } from '@mlightcad/cad-simple-viewer';
import { AcDbDatabaseConverterManager, AcDbFileType } from '@mlightcad/data-model';
import { AcDbLibreDwgConverter } from '@mlightcad/libredwg-converter';

const at = f => new URL(f, document.baseURI).href;
const tell = (cad, more) => { if (window.parent !== window) window.parent.postMessage({ cad, ...more }, location.origin); };

AcDbDatabaseConverterManager.instance.register(AcDbFileType.DWG, new AcDbLibreDwgConverter({
  convertByEntityType: false, useWorker: true, parserWorkerUrl: at('libredwg-parser-worker.js')
}));
AcApSettingManager.configure({
  storageKey: 'uas-cad-viewer',
  defaults: { isShowCommandLine: false, isShowShortCutToolbar: false, isShowEntityInfo: false, isShowLanguageSelector: false, isShowViewCubeCompass: false, hideTouchPointTutorial: true }
});

const tools = (...names) => names.map(preset => ({ preset }));
const manager = AcApDocManager.createInstance({
  container: document.getElementById('cad'),
  autoResize: true,
  baseUrl: 'https://cdn.jsdelivr.net/gh/mlightcad/cad-data@24ba5d4a6baa5574ea9bf4cca93c196ed4c666fb', // AutoCAD fonts; a fixed version
  webworkerFileUrls: { dwgParser: at('libredwg-parser-worker.js'), mtextRender: at('mtext-renderer-worker.js') },
  openFileProgressShowBrand: false,
  builtinOpenFileDialog: false,
  disableExport: true,
  entityHoverEnabled: false,
  simpleUi: {
    locale: 'en',
    dockPanel: { defaultOpen: false },
    // notes drawn here would be lost on closing, so only the tools for looking and measuring
    toolbar: { items: tools('select', 'pan', 'zoom', 'layer', 'layout', 'measure', 'find', 'switch-bg') },
    layouts: { phone: { toolbar: { items: tools('zoom', 'layer', 'layout', 'measure', 'find', 'switch-bg') } } }
  }
});

let failed = false;
const fail = x => { if (failed) return; failed = true; console.warn(x); tell('failed'); };
// a file that could be read only in part, or not at all, can come out as an empty drawing
const isEmpty = () => { const t = manager.curDocument.database.tables.blockTable; return ![...t.newIterator()].some(b => (b.isModelSapce || b.isPaperSapce) && !b.newIterator().next().done); };
manager.events.initialSceneReady.addEventListener(async () => {
  if (failed) return;
  try { if (isEmpty()) { fail('nothing in the drawing'); return; } } catch (x) { console.warn(x); }
  try { await manager.curView.zoomToSmartExtents(); } catch (x) { console.warn(x); } // ignores stray objects far from the drawing
  tell('shown');
});
manager.events.openFailed.addEventListener(e => fail(e.error || e.phase));

window.addEventListener('message', async e => {
  if (e.origin !== location.origin || e.source !== window.parent || !e.data || e.data.cad !== 'open') return;
  try {
    if (/\.dwg$/i.test(e.data.name) && !/^AC1\d/.test(String.fromCharCode(...new Uint8Array(e.data.data, 0, Math.min(6, e.data.data.byteLength))))) { fail('not a DWG file'); return; }
    if (!await manager.openDocument(e.data.name, e.data.data, { mode: AcEdOpenMode.Review })) fail('not opened');
  } catch (x) { fail(x); }
});
tell('ready');
