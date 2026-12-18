// @ts-check
// Compiles dist/src twice, as CommonJS (.js, .d.ts) and as ESM (.mjs, .d.mts), and makes every
// relative module specifier in the output name the file it loads: Node's ESM loader and
// `moduleResolution: node16` consumers don't guess extensions or directory indexes the way
// CommonJS `require` does. Run by scripts/build after dist/src is in place.
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..', '..');
const dist = path.join(root, 'dist');
const srcRoot = path.join(dist, 'src');
// tsc can't emit .mjs from .ts, so the ESM build goes to its own directory and is renamed into dist.
const esmOut = path.join(dist, '.esm');
const tsc = path.join(root, 'node_modules', '.bin', 'tsc');

/** @param {string[]} args */
function compile(args) {
  execFileSync(tsc, ['-p', path.join(root, 'tsconfig.build.json'), ...args], { cwd: root, stdio: 'inherit' });
}

/** @param {string} dir @returns {Generator<string>} */
function* walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (!entry.isDirectory()) yield file;
    else if (file !== srcRoot && file !== esmOut) yield* walk(file);
  }
}

// The forms tsc emits for a module specifier: `from '…'` (import and export), a bare `import '…'`,
// `import('…')` (dynamic imports and import types in .d.ts) and `require('…')`.
const SPECIFIER = /(\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|\bimport\s+)(['"])(\.\.?\/[^'"]*)\2/g;

/**
 * @param {string} file an emitted file under `outRoot`
 * @param {string} outRoot the directory that mirrors dist/src for this build
 * @param {'.js' | '.mjs'} ext
 */
function rewriteSpecifiers(file, outRoot, ext) {
  const sourceDir = path.join(srcRoot, path.relative(outRoot, path.dirname(file)));
  return fs.readFileSync(file, 'utf8').replace(SPECIFIER, (match, lead, quote, specifier) => {
    // src/internal/types.ts probes the user's node_modules for optional fetch types by exact
    // path. tsc-multi appended an extension to those too (`undici/index.d.ts.js`), so no
    // published version before this script could ever resolve them.
    if (/\.(mjs|cjs|json)$/.test(specifier) || specifier.includes('/node_modules/')) return match;
    const base = specifier.replace(/\.js$/, '');
    const target = path.join(sourceDir, base);
    let resolved;
    if (['.ts', '.js'].some((e) => fs.existsSync(target + e))) resolved = base + ext;
    else if (fs.existsSync(path.join(target, 'index.ts'))) resolved = `${base}/index${ext}`;
    else throw new Error(`${path.relative(root, file)}: cannot resolve '${specifier}' against dist/src`);
    return `${lead}${quote}${resolved}${quote}`;
  });
}

compile(['--module', 'commonjs']);
compile(['--module', 'esnext', '--outDir', esmOut]);

for (const file of walk(dist)) {
  if (/\.(js|d\.ts)$/.test(file) && !file.startsWith(path.join(dist, 'bin') + path.sep)) {
    fs.writeFileSync(file, rewriteSpecifiers(file, dist, '.js'));
  }
}

for (const file of walk(esmOut)) {
  const renamed = path
    .relative(esmOut, file)
    .replace(/\.js(\.map)?$/, '.mjs$1')
    .replace(/\.d\.ts(\.map)?$/, '.d.mts$1');
  const dest = path.join(dist, renamed);
  let text;
  if (file.endsWith('.map')) {
    const map = JSON.parse(fs.readFileSync(file, 'utf8'));
    map.file = path.basename(renamed, '.map');
    map.sources = map.sources.map((/** @type {string} */ s) =>
      path.relative(path.dirname(dest), path.resolve(path.dirname(file), s)),
    );
    text = JSON.stringify(map);
  } else {
    text = rewriteSpecifiers(file, esmOut, '.mjs')
      .replace(/^(\/\/# sourceMappingURL=.*)\.js\.map$/m, '$1.mjs.map')
      .replace(/^(\/\/# sourceMappingURL=.*)\.d\.ts\.map$/m, '$1.d.mts.map');
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, text);
}
fs.rmSync(esmOut, { recursive: true });
