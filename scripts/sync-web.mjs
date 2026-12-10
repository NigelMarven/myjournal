import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const outDir = path.join(rootDir, 'app-web');

function copyRecursive(src, dst) {
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dst, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      copyRecursive(path.join(src, entry), path.join(dst, entry));
    }
  } else {
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
  }
}

function replaceExact(src, target, replacement, label) {
  const idx = src.indexOf(target);
  if (idx === -1) {
    throw new Error(`[sync-web] Anchor not found: ${label}`);
  }
  return src.slice(0, idx) + replacement + src.slice(idx + target.length);
}

function replaceBetween(src, startAnchor, endAnchor, replacement, label) {
  const sIdx = src.indexOf(startAnchor);
  if (sIdx === -1) throw new Error(`[sync-web] Start anchor not found: ${label}`);
  const eIdx = src.indexOf(endAnchor, sIdx);
  if (eIdx === -1) throw new Error(`[sync-web] End anchor not found: ${label}`);
  return src.slice(0, sIdx) + replacement + src.slice(eIdx);
}

fs.mkdirSync(outDir, { recursive: true });

// Read and verify consistent versions across package.json, tauri.conf.json, and Cargo.toml
const pkgJson = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const tauriConf = JSON.parse(fs.readFileSync(path.join(rootDir, 'src-tauri', 'tauri.conf.json'), 'utf8'));
const cargoToml = fs.readFileSync(path.join(rootDir, 'src-tauri', 'Cargo.toml'), 'utf8');
const cargoVerMatch = cargoToml.match(/^\s*version\s*=\s*"([^"]+)"/m);
const cargoVersion = cargoVerMatch ? cargoVerMatch[1] : '';
const appVersion = tauriConf.version || '1.0.0';

if (pkgJson.version !== appVersion || cargoVersion !== appVersion) {
  throw new Error(
    `[sync-web] Version mismatch! package.json=${pkgJson.version}, tauri.conf.json=${appVersion}, Cargo.toml=${cargoVersion}`
  );
}

// Copy static directories & files from original PWA
for (const dir of ['fonts', 'icons', 'vendor']) {
  const src = path.join(rootDir, dir);
  if (fs.existsSync(src)) {
    copyRecursive(src, path.join(outDir, dir));
  }
}

fs.copyFileSync(path.join(rootDir, 'manifest.webmanifest'), path.join(outDir, 'manifest.webmanifest'));

// Copy native modules into app-web/
for (const mod of ['native-bridge.js', 'supabase-sync.js', 'app-updater.js', 'settings-ui.js']) {
  fs.copyFileSync(path.join(rootDir, 'src-native', mod), path.join(outDir, mod));
}

// Surgically patch app-web/app.js (original root app.js remains untouched!)
let appJs = fs.readFileSync(path.join(rootDir, 'app.js'), 'utf8');

// 1. Dynamic version string
appJs = replaceExact(appJs, 'fe="1.0.0"', 'fe=window.MJ_APP_VERSION||"1.0.0"', 'version constant fe');

// 2. Ignore non-Supabase legacy sync state if any exists
appJs = replaceExact(
  appJs,
  'return e&&e.url&&e.uid?e:null',
  'return e&&e.url&&e.uid&&"supabase"===e.provider?e:null',
  'Ia.st loader'
);

// 3. Wire Va, Ua, _a, Ya, Ga, Ja, Xa to window.__MJ_SUPABASE (keeping Za and Pa intact!)
const syncAdapter = [
  'const __mjCtx={Ia,Ea,va,CHECK_MAGIC:wa,isOn:Wa,saveSt:Oa,setStatus:Ba,markDirty:Za,flatten:Na,importKey:$a,encryptText:Da,decryptText:ja,encryptBytes:Sa,decryptBytes:za,hashKey:La,hashRaw:ka,encodeUtf8:Ma,toBase64:Ca,plural:Ie,collectImages:Ft,isIdb:ct,idbGet:gt,idbPut:pt,makeThumb:vt,decodeImg:bt,bumpImages:it,scheduleSync:Ya};',
  'async function Va(e,t){return window.__MJ_SUPABASE.pull(e,t,__mjCtx)}',
  'async function Ua(){return window.__MJ_SUPABASE.push(__mjCtx)}',
  'async function _a(){return window.__MJ_SUPABASE.syncNow(__mjCtx)}',
  'function Ya(e=1500){clearTimeout(Ia.timer),Ia.timer=setTimeout(_a,e)}',
  'function Ga(){return window.__MJ_SUPABASE.connectRealtime(__mjCtx)}',
  'function Ja(){return window.__MJ_SUPABASE.disconnectRealtime(__mjCtx)}',
  'async function Xa(e){return window.__MJ_SUPABASE.authenticate(e,__mjCtx)}'
].join('');

appJs = replaceBetween(
  appJs,
  'const qa=e=>new Date(e).toISOString().replace("T"," ");async function Va(',
  'async function Qa(',
  syncAdapter,
  'Supabase sync transport'
);

// 4. Replace startup PocketBase token refresh with Supabase refreshSession
appJs = replaceBetween(
  appJs,
  'Wa()&&async function(){const e=Ia.st;',
  '.then((()=>{Wa()&&(Ga(),_a())}))',
  'Wa()&&async function(){const e=Ia.st;if(Wa()&&e.refreshToken&&(!e.expiresAt||Date.now()>=e.expiresAt))try{await window.__MJ_SUPABASE.refreshSession(e,__mjCtx)}catch(t){t&&t.auth&&(e.token="",e.refreshToken="",Oa(),Ja(),Ba("auth","Сессия истекла — войди заново"))}}()',
  'Startup token refresh'
);

// 5. Replace Settings sync modal (dl) and card (pl) + define UpdatesCard (__mjUpd)
const uiBridge = [
  'let __mjCachedUi=null;',
  'function __mjGetUi(){return __mjCachedUi||(__mjCachedUi=window.__MJ_UI.createComponents({sl,sn,un,pn,nn,Ta,Ia,Xa,Qa,Ya,Ja,Oa,Ba,rt,He,icons:{ce,oe,le,warn:$,dl:y}}))}',
  'function dl(e){const C=__mjGetUi().SupabaseSyncModal;return React.createElement(C,e)}',
  'function pl(e){const C=__mjGetUi().SupabaseSyncCard;return React.createElement(C,e)}',
  'function __mjUpd(e){const C=__mjGetUi().UpdatesCard;return React.createElement(C,e)}'
].join('');

appJs = replaceBetween(
  appJs,
  'function dl({onClose:e}){',
  'function gl(){',
  uiBridge,
  'Settings sync & updates UI'
);

// 6. Add Section 06 (UpdatesCard) right after Section 05 (SupabaseSyncCard)
appJs = replaceExact(
  appJs,
  'React.createElement(pl,{n:"05"})',
  'React.createElement(pl,{n:"05"}),React.createElement(__mjUpd,{n:"06"})',
  'Render UpdatesCard in System settings'
);

// 7. Update footer label
appJs = replaceExact(
  appJs,
  '"LOCAL + SERVER SYNC"',
  '"LOCAL + SUPABASE E2EE"',
  'Footer sync status label'
);

fs.writeFileSync(path.join(outDir, 'app.js'), appJs, 'utf8');

// Sanity check: ensure no legacy PocketBase sync calls leaked into native bundle
if (appJs.includes('/api/collections/')) {
  throw new Error('[sync-web] Legacy PocketBase endpoint still present in app-web/app.js');
}

// Syntax-verify every JS file in app-web/ using node --check
for (const jsFile of ['app.js', 'native-bridge.js', 'supabase-sync.js', 'app-updater.js', 'settings-ui.js']) {
  execFileSync(process.execPath, ['--check', path.join(outDir, jsFile)], { stdio: 'pipe' });
}

// Transform index.html for native Tauri shell (strict anchor matching)
let html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');

html = replaceExact(
  html,
  "window.CJ_BUILD = '",
  `window.MJ_APP_VERSION = '${appVersion}';\n  window.CJ_BUILD = '`,
  'index.html CJ_BUILD'
);

html = replaceExact(
  html,
  'padding-block: env(safe-area-inset-top, 0px) env(safe-area-inset-bottom, 0px);',
  'padding-block: var(--native-inset-top, env(safe-area-inset-top, 0px)) var(--native-inset-bottom, env(safe-area-inset-bottom, 0px));',
  'index.html safe-area padding'
);

html = replaceExact(
  html,
  '<script defer src="app.js"></script>',
  [
    '<script defer src="native-bridge.js"></script>',
    '<script defer src="supabase-sync.js"></script>',
    '<script defer src="app-updater.js"></script>',
    '<script defer src="settings-ui.js"></script>',
    '<script defer src="app.js"></script>'
  ].join('\n'),
  'index.html app.js script tag'
);

html = replaceExact(
  html,
  "if ('serviceWorker' in navigator) {",
  "if ('serviceWorker' in navigator && !window.__TAURI_INTERNALS__) {",
  'index.html serviceWorker guard'
);

fs.writeFileSync(path.join(outDir, 'index.html'), html, 'utf8');
console.log(`[sync-web] Synced & verified v${appVersion} (Supabase E2EE + GitHub Releases Updater) to app-web/`);
