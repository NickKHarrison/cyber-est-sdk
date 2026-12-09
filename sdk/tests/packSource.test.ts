/**
 * 1.1009 (the owner's decision of 2026-12-08: EST is an open format): `est pack` puts the plugin folder's
 * source inside the `.est`, under `source/` with its note (shared/estSourceInside.mjs, `readSourceFiles`):
 * every file but build output, lock files, built bundles and modules, golden renders, Cyber's
 * `ui/est-ui.js` and what `.gitignore` and `.estignore` name; a sampler's generated sample table left to
 * its script. The validator's EST-B018 warns, never fails, on a bundle without it.
 */
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { scaffold } from '../packages/cli/src/scaffold';
import { findAsc, pack, readProject, readSourceFiles, validate, packDir } from '../packages/tools/src/index';
import { readStoredZip } from '../../src/audio/est/install/bundle';
import { repo } from './helpers';

const tmp = mkdtempSync(join(tmpdir(), 'est-pack-source-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const names = (bytes: Uint8Array) => readStoredZip(bytes).map(e => e.name);
const kb = (files: Record<string, Uint8Array>) => Math.round(Object.values(files).reduce((n, b) => n + b.length, 0) / 1024);

function made(template: string, name: string): string {
  const dir = join(tmp, name);
  scaffold({ template, dest: dir, templatesDir: repo('sdk/templates'), id: `com.example.${name}`, name: 'Source Test' });
  return dir;
}

describe('est pack puts the source inside (1.1009)', () => {
  it('a built effect: its source under source/ with the note, est.json lists and hashes it, the same bytes twice; EST-B018 passes, and warns without it', async () => {
    const dir = made('effect-as', 'src-fx');
    const project = readProject(dir);
    const built = spawnSync(findAsc(dir)!, project.build!.args, { cwd: dir, encoding: 'utf8' });
    expect(built.status, built.stderr).toBe(0);
    // Things that never go inside: a node_modules, a packed .est, a log, what .estignore names.
    mkdirSync(join(dir, 'node_modules', 'x'), { recursive: true });
    writeFileSync(join(dir, 'node_modules', 'x', 'index.js'), 'x');
    mkdirSync(join(dir, 'dist'), { recursive: true });
    writeFileSync(join(dir, 'dist', 'old.est'), 'x');
    writeFileSync(join(dir, 'notes.log'), 'x');
    writeFileSync(join(dir, 'big-sketch.wav'), 'x');
    writeFileSync(join(dir, '.estignore'), '# not needed to rebuild\nbig-*.wav\n');
    const p = pack(dir);
    const inside = names(p.bytes).filter(n => n.startsWith('source/'));
    expect(inside).toContain('source/BUILD.md');
    expect(inside).toContain('source/est.json');
    expect(inside).toContain('source/assembly/index.ts');
    expect(inside).toContain('source/asconfig.json');
    expect(inside.some(n => n.includes('node_modules') || n.endsWith('.est') || n.endsWith('.log') || n.endsWith('.wasm') || n.endsWith('.f32') || n.includes('big-sketch') || n.includes('.estignore'))).toBe(false);
    const assets = (p.manifest.assets as { path: string }[]).map(a => a.path);
    for (const n of inside) expect(assets).toContain(n);
    const note = new TextDecoder().decode(readStoredZip(p.bytes).find(e => e.name === 'source/BUILD.md')!.data);
    expect(note).toContain('- Language: AssemblyScript');
    expect(note).toMatch(/- Kit: `est`/);
    expect(note).toContain('npx @cyber-est/cli pack');
    expect(pack(dir).hash).toBe(p.hash);
    const v = await validate(p.bytes, { seconds: 1, behaviour: false, addChecks: false });
    expect(v.checks.find(c => c.rule === 'EST-B018')?.status).toBe('pass');
    // Without the source (as the repository's rebuilds of shipped bundles pack): a warning, never a failure.
    const bare = packDir(dir, { module: project.wasm });
    expect(names(bare.bytes).some(n => n.startsWith('source/'))).toBe(false);
    const w = await validate(bare.bytes, { seconds: 1, behaviour: false, addChecks: false });
    const b018 = w.checks.find(c => c.rule === 'EST-B018');
    expect(b018).toMatchObject({ status: 'warn', severity: 'warning' });
    expect(w.ok).toBe(true);
  }, 120_000);

  it('a sampler carries its sound files and embed-samples.mjs, never the generated sample table; sizes as the release file says', () => {
    const files = readSourceFiles(repo('sdk/templates/sampler-as'));
    const paths = Object.keys(files);
    expect(paths).toContain('source/tools/embed-samples.mjs');
    expect(paths).toContain('source/samples.json');
    expect(paths).toContain('source/assets/drone.wav');
    expect(paths).not.toContain('source/assembly/samples.ts');
    expect(paths.some(p => p.startsWith('source/test/') && p.endsWith('.f32'))).toBe(false);
    const note = new TextDecoder().decode(files['source/BUILD.md']);
    expect(note).toContain('node tools/embed-samples.mjs');
    // Measured for docs/releases/1.1009.md: the template's source (its kit is a path outside the folder here).
    expect(kb(files)).toBeLessThan(120);
    const rust = readSourceFiles(repo('sdk/templates/sampler-rust'));
    expect(Object.keys(rust)).not.toContain('source/src/samples.rs');
    expect(new TextDecoder().decode(rust['source/BUILD.md'])).toContain('- Language: Rust');
  });

  it('1.1018: a Rust folder carries .cargo/config.toml (its EST link flags), never another .cargo file', () => {
    const dir = join(tmp, 'rust-cargo');
    cpSync(repo('sdk/templates/effect-rust'), dir, { recursive: true, filter: (p) => !/[\\/]target([\\/]|$)/.test(p) });
    writeFileSync(join(dir, '.cargo', 'credentials.toml'), '[registry]\ntoken = "secret"\n');
    const files = readSourceFiles(dir);
    // Before: the dot-folder was never walked, so a rebuild from the source made a module with no
    // exported table and no memory limit (not an EST module).
    expect(new TextDecoder().decode(files['source/.cargo/config.toml'])).toContain('--export-table');
    expect(Object.keys(files)).not.toContain('source/.cargo/credentials.toml');
    expect(new TextDecoder().decode(files['source/BUILD.md'])).toContain('`.cargo/config.toml`');
  });

  it('1.1018: a .gitignore\'s `!` line keeps what it takes back (a sampler\'s own sounds)', () => {
    const dir = join(tmp, 'neg');
    mkdirSync(join(dir, 'assembly'), { recursive: true });
    mkdirSync(join(dir, 'assets'), { recursive: true });
    writeFileSync(join(dir, 'est.json'), '{}');
    writeFileSync(join(dir, 'assembly', 'index.ts'), '');
    writeFileSync(join(dir, '.gitignore'), '*.wav\n!assets/*.wav\n');
    writeFileSync(join(dir, 'bounce.wav'), new Uint8Array(8));
    writeFileSync(join(dir, 'assets', 'kick.wav'), new Uint8Array(8));
    const paths = Object.keys(readSourceFiles(dir));
    expect(paths).toContain('source/assets/kick.wav');
    expect(paths).not.toContain('source/bounce.wav');
  });

  it('a source past the limit is refused in words naming the largest files', () => {
    const dir = join(tmp, 'huge');
    mkdirSync(join(dir, 'assembly'), { recursive: true });
    writeFileSync(join(dir, 'est.json'), '{}');
    writeFileSync(join(dir, 'assembly', 'index.ts'), '');
    writeFileSync(join(dir, 'recording.wav'), new Uint8Array(33 * 1024 * 1024));
    expect(() => readSourceFiles(dir)).toThrow(/recording\.wav \(33\.0 MB\).*\.estignore/);
  });
});

// 1.1010: every new plugin's source carries a licence, MIT by default; a folder's own is kept.
describe('the licence inside (1.1010)', () => {
  it('a folder with no licence file gets source/LICENSE, MIT, naming est.json\'s vendor; the note names it', () => {
    const dir = made('effect-as', 'lic-mit');
    const files = readSourceFiles(dir);
    const lic = new TextDecoder().decode(files['source/LICENSE']);
    const vendor = (JSON.parse(new TextDecoder().decode(files['source/est.json'])) as { vendor?: string }).vendor;
    expect(lic).toContain('MIT License');
    expect(lic).toContain(`Copyright (c) ${vendor || 'the plugin\'s maker'}\n`);
    expect(new TextDecoder().decode(files['source/BUILD.md'])).toContain('- Licence: MIT (`LICENSE`)');
    // The same folder, the same licence (no date).
    expect(readSourceFiles(dir)['source/LICENSE']).toEqual(files['source/LICENSE']);
  });

  it('a folder\'s own licence file is kept as it is, and no second one is added', () => {
    const dir = made('effect-as', 'lic-own');
    writeFileSync(join(dir, 'COPYING'), 'SPDX-License-Identifier: GPL-3.0-only\nMy terms.\n');
    const files = readSourceFiles(dir);
    expect(files['source/LICENSE']).toBeUndefined();
    expect(new TextDecoder().decode(files['source/COPYING'])).toContain('My terms.');
    expect(new TextDecoder().decode(files['source/BUILD.md'])).toContain('- Licence: GPL-3.0-only (`COPYING`)');
  });
});
