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

// 1. Verify consistent versions across package.json, tauri.conf.json, and Cargo.toml
const pkgJson = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const tauriConf = JSON.parse(fs.readFileSync(path.join(rootDir, 'src-tauri', 'tauri.conf.json'), 'utf8'));
const cargoToml = fs.readFileSync(path.join(rootDir, 'src-tauri', 'Cargo.toml'), 'utf8');
const cargoVerMatch = cargoToml.match(/^\s*version\s*=\s*"([^"]+)"/m);
const cargoVersion = cargoVerMatch ? cargoVerMatch[1] : '';
const appVersion = tauriConf.version || '2.0.0';

if (pkgJson.version !== appVersion || cargoVersion !== appVersion) {
  throw new Error(
    `[sync-web] Version mismatch! package.json=${pkgJson.version}, tauri.conf.json=${appVersion}, Cargo.toml=${cargoVersion}`
  );
}

// 2. Build React + TypeScript v2 frontend directly into app-web/ using Vite
const viteBin = path.join(rootDir, 'node_modules', 'vite', 'bin', 'vite.js');
execFileSync(process.execPath, [viteBin, 'build'], {
  cwd: rootDir,
  stdio: 'inherit',
});

// 3. Copy static offline assets (fonts, icons, manifest)
for (const dir of ['fonts', 'icons']) {
  const src = path.join(rootDir, dir);
  if (fs.existsSync(src)) {
    copyRecursive(src, path.join(outDir, dir));
  }
}
fs.copyFileSync(path.join(rootDir, 'manifest.webmanifest'), path.join(outDir, 'manifest.webmanifest'));

// 4. Copy native runtime modules (Tauri/Android bridge, Supabase E2EE engine, GitHub Releases updater)
for (const mod of ['native-bridge.js', 'supabase-sync.js', 'app-updater.js']) {
  const dst = path.join(outDir, mod);
  fs.copyFileSync(path.join(rootDir, 'src-native', mod), dst);
  execFileSync(process.execPath, ['--check', dst], { stdio: 'pipe' });
}

// 5. Stamp version & build timestamp into app-web/index.html
const now = new Date();
const pad = (n) => String(n).padStart(2, '0');
const buildStamp =
  `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-` +
  `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;

const htmlPath = path.join(outDir, 'index.html');
let html = fs.readFileSync(htmlPath, 'utf8');
html = html.replace(/__MJ_VERSION__/g, appVersion).replace(/__MJ_BUILD__/g, buildStamp);
fs.writeFileSync(htmlPath, html, 'utf8');

console.log(`[sync-web] Built & verified MyJournal 2.0 (v${appVersion}, build ${buildStamp}) -> app-web/`);
