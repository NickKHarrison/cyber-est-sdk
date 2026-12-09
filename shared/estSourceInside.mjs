// shared/estSourceInside.mjs — 1.1009 (the owner's decision of 2026-12-08: EST is an open format):
// **every new `.est` carries the source it was built from**, under `source/`, so anyone can ask their
// AI to keep developing it. The one rule for what goes there, shared by the app's builders
// (src/components/est/continue/sourceInside.ts: Make a plugin, Change it…, Convert, Keep developing,
// the playground, Save its .est file) and the kit's `est pack` (sdk/packages/tools/src/pack.mjs).
// Pure: no DOM, no Node, no store, no imports.
//
// The layout (since 1.969): each source file at `source/<its path>`, listed and hashed in est.json's
// `assets` like any other file and packed by the one packer, so the strict reader's rules are
// unchanged (EST-B011, EST-B013), the module is still there (never a source `.est`, EST-B017), and
// nothing under `source/` is compiled or served: the installer compiles only est.json's `module`, a
// window serves only its `ui.path`. Beside the files, **the source note** `source/BUILD.md`
// (`sourceNote`): the plugin, the language, the kit the sound imports (`est`, `sound1`, `sound2`…,
// read from the imports) and how to rebuild it, written from the files alone, so the same files give
// the same note and the same bundle hash.
//
// A plugin folder (`est pack`) puts in every file but build output and what can be made again
// (`folderPathIncluded`, then the folder's own `.gitignore` and `.estignore`, `ignoreMatcher`), a
// sampler's generated sample table (`isGeneratedSampleTable`: its WAVs and `tools/embed-samples.mjs`
// go in instead), within `SOURCE_FOLDER_LIMITS`. The limits, with their arithmetic: a bundle holds at
// most 512 entries and 64 MiB (src/audio/est/install/bundle.ts' `BUNDLE_MAX_ENTRIES`,
// `BUNDLE_MAX_BYTES`); the source may take 300 entries and 32 MiB of that, leaving the module, the
// window, the presets and est.json 212 entries and 32 MiB. The largest template folder's source is
// about 0.7 MB (sampler-as with its vendored kit, docs/releases/1.1009.md).
//
// 1.1010 (the licence): **every new plugin's source carries a licence, MIT by default**, as the file
// `source/LICENSE` (`withSourceLicence`): never an est.json field, so older Cyber builds and the strict
// reader are unchanged, and it is listed in `assets` like the rest of `source/`. Its holder is the maker as
// the plugin names itself (est.json's `vendor`), else "the plugin's maker"; there is no year, since a
// bundle never carries a wall-clock date (the same files give the same hash) and MIT's text needs none. A
// source that already has a licence file at its root (`licenceFileOf`: LICENSE, LICENCE, COPYING,
// UNLICENSE, with or without an extension) keeps its own: never overwritten. A plugin continued from
// someone else's keeps their licence and adds the new maker's notice below it (`withAddedNotice`), never
// replacing it. `licenceNameOf` reads a licence's name (an SPDX line, else the well-known texts) for the
// words "Source included · MIT".

export const SOURCE_DIR = 'source/';
/** The source note's name inside `source/`. */
export const SOURCE_NOTE_NAME = 'BUILD.md';
export const SOURCE_NOTE = `${SOURCE_DIR}${SOURCE_NOTE_NAME}`;
/** A plugin folder's own ignore list for what `est pack` puts inside (the `.gitignore` shape). */
export const SOURCE_IGNORE_FILE = '.estignore';

/** The licence file a source gets when it has none (`withSourceLicence`). */
export const SOURCE_LICENCE_NAME = 'LICENSE';
export const SOURCE_LICENCE = `${SOURCE_DIR}${SOURCE_LICENCE_NAME}`;
/** The holder a licence names when the plugin names no maker. */
export const NO_MAKER_HOLDER = 'the plugin\'s maker';

export const SOURCE_FOLDER_LIMITS = Object.freeze({ files: 300, bytes: 32 * 1024 * 1024 });

/** Whether a bundle's paths carry a source (a code file under `source/`). @param {Iterable<string>} paths */
export function hasSourceInside(paths) {
  for (const p of paths) if (p.startsWith(SOURCE_DIR) && /\.(ts|rs|c|cc|cpp|cxx|h|hpp)$/i.test(p) && !/\.d\.ts$/i.test(p)) return true;
  return false;
}

/** Folders that are build output, tools' caches or another tool's files: never inside. */
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'target', 'out', '.est-build', '.vscode', '.idea', '__MACOSX']);
/** Files that are made again from the rest, or the person's machine's own. */
const SKIP_FILES = new Set(['package-lock.json', 'npm-shrinkwrap.json', 'yarn.lock', 'pnpm-lock.yaml', 'bun.lockb', 'validation.json', '.DS_Store', 'Thumbs.db', 'desktop.ini']);
/** A built bundle, a module, a golden render (`est test` writes one again), a log. */
const SKIP_EXT = /\.(est|wasm|f32|log)$/i;
/** Cyber's own window library: added at every build, never the plugin's source. */
const UI_LIBRARY = 'ui/est-ui.js';
/** A segment the strict reader takes (shared/estStrictZip.mjs' SEGMENT). */
const SEGMENT = /^[A-Za-z0-9._-]+$/;

/**
 * Whether `path` (relative, `/`-separated) of a plugin folder goes inside by the built-in rule: not
 * build output, a lock file, a built bundle or module, Cyber's `ui/est-ui.js`, a dot-file but `.gitignore` (and
 * 1.1018 `.cargo/config.toml`), and only a path the strict reader takes inside `source/` (at most 255 characters).
 * @param {string} path
 */
export function folderPathIncluded(path) {
  if (typeof path !== 'string' || !path || path.includes('\\')) return false;
  // 1.1018: a Rust plugin's `.cargo/config.toml` holds its link flags (the exported, growable table, the
  // stack and memory limits EST needs): without it a rebuild from the source builds but is not an EST
  // module. Only that file (and its older name `config`): never `.cargo/credentials.toml`.
  if (CARGO_CONFIGS.has(path)) return true;
  const parts = path.split('/');
  const base = parts[parts.length - 1] ?? '';
  if (parts.some(s => !SEGMENT.test(s) || s === '.' || s === '..')) return false;
  if (parts.slice(0, -1).some(s => SKIP_DIRS.has(s) || s.startsWith('.'))) return false;
  if (SKIP_FILES.has(base) || SKIP_EXT.test(base) || path === UI_LIBRARY) return false;
  if (base.startsWith('.') && base !== '.gitignore') return false;
  return `${SOURCE_DIR}${path}`.length <= 255;
}

/** A Rust plugin's build settings: the only files under a dot-folder that go inside. */
const CARGO_CONFIGS = new Set(['.cargo/config.toml', '.cargo/config']);

/**
 * Whether a plugin folder's sub-folder `dir` (relative, `/`-separated) is walked for its source: a
 * folder whose files the rule could take (`folderPathIncluded`), and `.cargo` for its config alone.
 * @param {string} dir
 */
export function folderWalked(dir) {
  return dir === '.cargo' || folderPathIncluded(`${dir}/x`);
}

/**
 * A glob's regular expression body, `*` and `?` within a segment and `**` as git reads it (1.1018: a
 * leading `**` segment and a middle one also match no folder at all, so `**` + `/*.wav` takes a WAV at
 * the root and `a/**` + `/b` takes `a/b`; a trailing one takes everything inside).
 * @param {string} p
 */
function globBody(p) {
  const lit = (part) => part.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]');
  const segs = p.split('/');
  return segs.map((seg, i) => {
    const last = i === segs.length - 1;
    if (seg === '**') return last ? '.*' : '(?:.*/)?';
    return seg.split('**').map(lit).join('.*') + (last ? '' : '/');
  }).join('');
}

/** A `.gitignore`-shaped pattern as a test of a relative path, and whether it takes a path back (`!`). @param {string} line */
function patternOf(line) {
  let p = line.trim();
  if (!p || p.startsWith('#')) return null;
  const negate = p.startsWith('!');
  if (negate) p = p.slice(1);
  const dirOnly = p.endsWith('/');
  if (dirOnly) p = p.slice(0, -1);
  const anchored = p.includes('/');
  if (p.startsWith('/')) p = p.slice(1);
  if (!p) return null;
  const re = new RegExp(`^${globBody(p)}$`);
  /** @param {string} path */
  const test = (path) => {
    const parts = path.split('/');
    if (anchored) {
      // The pattern from the folder's root: the path itself, or a folder above it.
      for (let i = 1; i <= parts.length; i++) {
        const head = parts.slice(0, i).join('/');
        if (re.test(head) && (!dirOnly || i < parts.length)) return true;
      }
      return false;
    }
    // A bare name: any segment (a folder's only when it names a folder above the file).
    return parts.some((s, i) => re.test(s) && (!dirOnly || i < parts.length - 1));
  };
  return { test, negate };
}

/**
 * The folder's own ignore lists (`.gitignore`, `.estignore`: one pattern a line, `#` comments, a
 * trailing `/` a folder, a pattern with a `/` from the folder's root, `*`, `**` and `?`) as one test.
 * 1.1018: as git reads them, the last pattern that matches decides, so a `!` line takes back what an
 * earlier one left out (`*.wav`, then `!assets/*.wav`: a sampler's sounds stay in its source); a file in
 * a folder left out stays out, as in git (`readSourceFiles` never walks that folder).
 * @param {string[]} texts
 * @returns {(path: string) => boolean} whether `path` is ignored
 */
export function ignoreMatcher(texts) {
  const tests = texts.flatMap(t => String(t).split(/\r?\n/)).map(patternOf).filter(t => t !== null);
  return (path) => {
    let ignored = false;
    // Only a pattern that would change the answer is asked: the same as the last match deciding.
    for (const t of tests) if (t.negate === ignored && t.test(path)) ignored = !t.negate;
    return ignored;
  };
}

const GENERATED_SAMPLES = /^(?:\/\/!?|#)\s*Generated by tools\/embed-samples\.mjs/;

/**
 * A sampler's generated sample table (`tools/embed-samples.mjs` writes `assembly/samples.ts` or
 * `src/samples.rs` from samples.json and the WAVs): left out when the script that makes it again is in
 * the folder, so the source carries the sound files and the script, never the table twice as large.
 * @param {string} path @param {string} firstLine @param {ReadonlySet<string> | readonly string[]} paths the folder's paths
 */
export function isGeneratedSampleTable(path, firstLine, paths) {
  const has = (p) => (Array.isArray(paths) ? paths.includes(p) : /** @type {ReadonlySet<string>} */ (paths).has(p));
  return (path === 'assembly/samples.ts' || path === 'src/samples.rs') && GENERATED_SAMPLES.test(firstLine) && has('tools/embed-samples.mjs');
}

/**
 * The kits the sound imports: every bare module an AssemblyScript file names (`from "est"`,
 * `from "sound1"`), and a Rust crate's path dependencies' names; sorted, each once.
 * @param {Record<string, string>} texts path → text
 */
export function kitsOf(texts) {
  const out = new Set();
  for (const [p, t] of Object.entries(texts)) {
    if (/\.ts$/i.test(p) && !/\.d\.ts$/i.test(p) && !p.startsWith('ui/') && !p.startsWith('ui-app/')) {
      for (const m of String(t).matchAll(/\b(?:from|import)\s*["']([A-Za-z][A-Za-z0-9_-]*)(?:\/[^"']*)?["']/g)) out.add(m[1]);
    }
    if (p === 'Cargo.toml') {
      for (const m of String(t).matchAll(/^\s*([A-Za-z][A-Za-z0-9_-]*)\s*=\s*\{[^}\n]*\bpath\s*=/gm)) out.add(m[1]);
    }
  }
  return [...out].sort();
}

/** The language the sound is written in, from the files. @param {string[]} paths */
export function languageOf(paths) {
  if (paths.includes('Cargo.toml')) return 'Rust';
  if (paths.includes('est-build.json')) return 'C/C++';
  if (paths.some(p => p.startsWith('assembly/') && /\.ts$/i.test(p))) return 'AssemblyScript';
  return 'unknown';
}

/** Control, invisible and direction characters, read as spaces in text Cyber writes into a source. */
// eslint-disable-next-line no-control-regex
const UNSEEN = /[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g;
/** One line of plain text, cut to `n`. @param {unknown} v @param {number} n */
const plain = (v, n) => (typeof v === 'string' ? v.replace(UNSEEN, ' ').replace(/\s+/g, ' ').trim().slice(0, n) : '');

const factsOf = (manifest) => {
  try {
    const m = JSON.parse(String(manifest ?? '').replace(/^\uFEFF/, ''));
    const s = (v) => plain(typeof v === 'string' ? v.replace(/`/g, ' ') : v, 120);
    return { id: s(m?.id), version: s(m?.version), name: s(m?.name), vendor: s(m?.vendor) };
  } catch { return { id: '', version: '', name: '', vendor: '' }; }
};

/** A licence file at the source's root: LICENSE, LICENCE, COPYING or UNLICENSE, with or without an extension. */
const LICENCE_FILE_RE = /^(?:LICEN[CS]E|COPYING|UNLICENSE)(?:[.-][A-Za-z0-9.-]{1,20})?$/i;

/** Whether `path` (relative to the source's root) is a licence file at its root. @param {string} path */
export function isLicencePath(path) {
  return typeof path === 'string' && !path.includes('/') && LICENCE_FILE_RE.test(path);
}

/**
 * The root licence files a kept source and a pasted answer hold (upper case, plain, `.md` or `.txt`): the same
 * names as shared/estSources.mjs' path rule. @param {string} path
 */
export function isKeptLicencePath(path) {
  return typeof path === 'string' && /^(?:LICEN[CS]E|COPYING|UNLICENSE)(?:\.(?:md|txt))?$/.test(path);
}

/** The source's own licence file (at its root), or null; the first by name when there are several. @param {Iterable<string>} paths */
export function licenceFileOf(paths) {
  return [...paths].filter(isLicencePath).sort()[0] ?? null;
}

/** Who a new licence names: est.json's `vendor`, else "the plugin's maker". @param {string | undefined} manifest est.json's text */
export function licenceHolderOf(manifest) {
  return factsOf(manifest).vendor || NO_MAKER_HOLDER;
}

/** The MIT licence's text for `holder`, with no year (MIT's text needs none, and a bundle carries no date). @param {string} holder */
export function mitLicence(holder) {
  return [
    'MIT License',
    '',
    `Copyright (c) ${plain(holder, 120) || NO_MAKER_HOLDER}`,
    '',
    'Permission is hereby granted, free of charge, to any person obtaining a copy',
    'of this software and associated documentation files (the "Software"), to deal',
    'in the Software without restriction, including without limitation the rights',
    'to use, copy, modify, merge, publish, distribute, sublicense, and/or sell',
    'copies of the Software, and to permit persons to whom the Software is',
    'furnished to do so, subject to the following conditions:',
    '',
    'The above copyright notice and this permission notice shall be included in all',
    'copies or substantial portions of the Software.',
    '',
    'THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR',
    'IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,',
    'FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE',
    'AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER',
    'LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,',
    'OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE',
    'SOFTWARE.',
    '',
  ].join('\n');
}

/**
 * The source's text files with its licence: as they are when the source has a licence file at its root,
 * else with `LICENSE`, MIT, naming est.json's vendor (`licenceHolderOf`). Deterministic: the same files
 * give the same licence.
 * @param {Record<string, string>} texts path → text (est.json among them)
 * @param {string[]} [binaries] the source's other files, by path (a licence file among them counts)
 * @returns {Record<string, string>}
 */
export function withSourceLicence(texts, binaries = []) {
  if (licenceFileOf([...Object.keys(texts), ...binaries])) return texts;
  return { ...texts, [SOURCE_LICENCE_NAME]: mitLicence(licenceHolderOf(texts['est.json'])) };
}

/** The licences Cyber names by their texts: [name, the words that tell it]. Order matters (LGPL and AGPL before GPL, ISC before MIT). */
const KNOWN_LICENCES = [
  ['AGPL-3.0', /GNU AFFERO GENERAL PUBLIC LICENSE[\s\S]{0,200}Version 3/i],
  ['LGPL-3.0', /GNU LESSER GENERAL PUBLIC LICENSE[\s\S]{0,200}Version 3/i],
  ['LGPL-2.1', /GNU LESSER GENERAL PUBLIC LICENSE[\s\S]{0,200}Version 2\.1/i],
  ['GPL-3.0', /GNU GENERAL PUBLIC LICENSE[\s\S]{0,200}Version 3/i],
  ['GPL-2.0', /GNU GENERAL PUBLIC LICENSE[\s\S]{0,200}Version 2/i],
  ['MPL-2.0', /Mozilla Public License,? (?:Version|v\.?) ?2\.0/i],
  ['Apache-2.0', /Apache License,?\s+Version 2\.0/i],
  ['Unlicense', /This is free and unencumbered software released into the public domain/i],
  ['ISC', /Permission to use, copy, modify, and\/or distribute this software for any\s+purpose with or without fee is hereby granted/i],
  ['MIT', /Permission is hereby granted, free of charge, to any person obtaining a copy/i],
  ['BSD-3-Clause', /Redistribution and use in source and binary forms[\s\S]*Neither the name/i],
  ['BSD-2-Clause', /Redistribution and use in source and binary forms/i],
];

/**
 * A licence's name from its text: its `SPDX-License-Identifier:` line, else one of the well-known texts
 * (MIT, Apache-2.0, GPL-2.0/3.0, LGPL-2.1/3.0, AGPL-3.0, MPL-2.0, BSD-2/3-Clause, ISC, Unlicense), else
 * null ("its own licence"). Only ever a name from that list or an SPDX identifier's characters.
 * @param {string} text
 * @returns {string | null}
 */
export function licenceNameOf(text) {
  const t = String(text ?? '').slice(0, 64 * 1024);
  const spdx = /SPDX-License-Identifier:\s*([A-Za-z0-9.+-]{1,40})/.exec(t);
  if (spdx?.[1]) return spdx[1];
  for (const [name, re] of KNOWN_LICENCES) if (/** @type {RegExp} */ (re).test(t)) return /** @type {string} */ (name);
  return null;
}

/**
 * A continued plugin's licence: the original's text kept whole, the new maker's notice added below its
 * last copyright line (at its end when it has none), never replacing it, as MIT asks. Already there: as it is.
 * @param {string} text the original's licence
 * @param {{ holder: string, name: string, id: string }} by the new maker and the plugin they made from it
 */
export function withAddedNotice(text, by) {
  const holder = plain(by.holder, 120) || NO_MAKER_HOLDER;
  const id = plain(by.id, 120);
  const what = [plain(by.name, 120), id ? `(${id})` : ''].filter(Boolean).join(' ');
  const notice = `Copyright (c) ${holder}, for the changes made in ${what || 'this plugin'}`;
  const src = String(text ?? '');
  const lines = src.split('\n');
  if (lines.some(l => l.trim() === notice)) return src;
  let at = -1;
  lines.forEach((l, i) => { if (/^\s*(?:Copyright\b|\(c\)|\u00a9)/i.test(l)) at = i; });
  if (at < 0) return `${src.replace(/\s*$/, '')}\n\n${notice}\n`;
  lines.splice(at + 1, 0, notice);
  return lines.join('\n');
}

/**
 * 1.1011 (Source checked): what built the module, when the builder knows it: the compiler (`AssemblyScript
 * 0.28.20`) and each kit's files as a digest (`est` → the first 12 hex characters of a SHA-256 over the
 * kit's files, src/components/est/sourceCheck/buildFacts.ts). Written into the note as two lines
 * (`- Compiler:`, `- Kit files:`), read back by `readBuildFacts`, so a rebuild that differs can say "built
 * with a different compiler" or "another version of the kit" rather than "does not match".
 * @typedef {{ compiler?: string, kits?: Record<string, string> }} BuildFacts
 */

const COMPILER_LINE = /^- Compiler: (.{1,80})$/m;
const KITS_LINE = /^- Kit files: (.{1,400})$/m;
/** A kit name and its digest as the note writes them. */
const KIT_DIGEST = /`([A-Za-z][A-Za-z0-9_-]*)` ([0-9a-f]{12})/g;
// eslint-disable-next-line no-control-regex
const oneLine = (v) => String(v).replace(/[\u0000-\u001f\u007f`]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);

/** The build facts a note records (`sourceNote`'s two lines), or {} when it records none. @param {string} note @returns {BuildFacts} */
export function readBuildFacts(note) {
  const text = String(note ?? '');
  /** @type {BuildFacts} */
  const out = {};
  const c = COMPILER_LINE.exec(text);
  if (c) out.compiler = c[1].trim();
  const k = KITS_LINE.exec(text);
  if (k) {
    /** @type {Record<string, string>} */
    const kits = {};
    for (const m of k[1].matchAll(KIT_DIGEST)) kits[m[1]] = m[2];
    if (Object.keys(kits).length) out.kits = kits;
  }
  return out;
}

/** The note's build lines (none for no facts), in a fixed order. @param {BuildFacts | null | undefined} build */
function buildLines(build) {
  const lines = [];
  if (build?.compiler) lines.push(`- Compiler: ${oneLine(build.compiler)}`);
  const kits = Object.entries(build?.kits ?? {}).filter(([k, d]) => /^[A-Za-z][A-Za-z0-9_-]*$/.test(k) && /^[0-9a-f]{12}$/.test(d)).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  if (kits.length) lines.push(`- Kit files: ${kits.map(([k, d]) => `\`${k}\` ${d}`).join(', ')}`);
  return lines;
}

/**
 * The source note (`source/BUILD.md`): what an assistant needs to rebuild an exact copy, written from
 * the files alone (no date, no machine), so the same files give the same note.
 * @param {Record<string, string>} texts the source's text files, path → text (est.json among them)
 * @param {string[]} [binaries] the source's other files (sound files, pictures), by path
 * @param {BuildFacts | null} [build] 1.1011: what built the module, when the builder knows it (the same facts give the same note)
 */
export function sourceNote(texts, binaries = [], build = null) {
  const paths = [...Object.keys(texts), ...binaries].filter(p => p !== SOURCE_NOTE_NAME).sort();
  const f = factsOf(texts['est.json']);
  const kits = kitsOf(texts);
  const language = languageOf(paths);
  const sampler = paths.includes('tools/embed-samples.mjs');
  const app = paths.includes('package.json') && paths.some(p => p.startsWith('ui-app/'));
  const licenceFile = licenceFileOf(paths);
  const licenceName = licenceFile && licenceFile in texts ? licenceNameOf(texts[licenceFile] ?? '') : null;
  const lines = [
    '# Building this plugin',
    '',
    'EST plugins are open: this `.est` file carries the source it was built from, under `source/`, so anyone can keep developing it.',
    '',
    `- Plugin: ${f.name || 'unnamed'}${f.id ? ` (${f.id}` : ''}${f.version ? ` ${f.version}` : ''}${f.id ? ')' : ''}`,
    `- Language: ${language}`,
    `- Kit: ${kits.length ? kits.map(k => `\`${k}\``).join(', ') : 'none named'}${kits.some(k => /^sound\d+$/.test(k)) ? ' (a sound kit: its name is its version, and a kit never changes once published)' : ''}`,
    ...buildLines(build),
    `- Licence: ${licenceFile ? `${licenceName ?? 'its own'} (\`${licenceFile}\`)` : 'none named'}`,
    `- Files: ${paths.length}`,
    '',
    '## Rebuild it',
    '',
    '- In Cyber: open **Make a plugin** on Home and drop this `.est` file on it to keep developing it with your AI.',
    '- With the kit: copy the files under `source/` into a folder, then run `npx @cyber-est/cli pack` in that folder.',
    ...(language === 'AssemblyScript' ? ['  The module is compiled from `assembly/index.ts`; the window, when there is one, is `ui/` (Cyber adds `ui/est-ui.js` at every build).'] : []),
    ...(sampler ? ['  A sampler: run `node tools/embed-samples.mjs` first, which writes the sample table from `samples.json` and the sound files.'] : []),
    ...(app ? ['  The window is an app: run `npm install` and `npm run build:ui` first, which write `ui/`.'] : []),
    '',
    '## Files',
    '',
    ...paths.map(p => `- \`${p}\``),
    '',
  ];
  return lines.join('\n');
}
