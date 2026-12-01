/**
 * `est port` (1.805, "Bring your plugin"): reads a C or C++ source tree and reports what a port to
 * EST will meet. `scanPort` only reads; `commands/port.ts` writes the new folder from what it found.
 * 1.924: the scan itself is `src/audio/est/port/portScan.ts` (pure, shared with the app's Convert your
 * VST to EST); this file walks the folder and re-exports it, so nothing that imports `./port` changes.
 *
 * It **reads text and nothing else**: no file of the tree is run, compiled or included, no symbolic
 * link is followed (a link is listed as skipped, so nothing leads out of the tree), and every find
 * is a text pattern, so a find can be wrong. Each one is reported with its file and line for the
 * person, or their assistant, to check.
 *
 * The caps (`PORT_CAPS`), and why:
 * - `files` 2000 source files read and `entries` 20000 directory entries looked at: a plugin's DSP
 *   is tens of files; past this the tree is a framework checkout, and reading on only makes the
 *   report longer than anyone reads. What was left unread is counted and said.
 * - `fileBytes` 1 MiB a file: hand-written DSP source is a few hundred KiB at most; a larger file
 *   is generated data (a table, an embedded sample), and a pattern search of it finds nothing useful.
 * - `totalBytes` 32 MiB read in all, `copyBytes` 8 MiB and `copyFiles` 200 copied: the new folder
 *   stays small enough to read and to pack.
 * - `depth` 16 folders deep: deeper is a vendored dependency tree.
 * - `parameters` 64 found, `findings` 40 lines a kind (5 a file): the plan stays readable; the
 *   counts past the cap are said.
 * - `line` 160 characters of any source text quoted: one line of a report.
 *
 * Everything quoted from the tree (file names, lines, names) is untrusted text: `md` escapes it for
 * Markdown, `cComment` for a C++ comment, and names that reach est.json go through `plainName`.
 */
import { lstatSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
import { LICENCE_FILE, PORT_CAPS, SKIP_DIRS, fileRole, scanTree, type PortScan, type ReadTree, type TreeFile } from '../../../../src/audio/est/port/portScan';

export {
  PORT_CAPS, PORT_KINDS, cComment, layers, md, mdCode, oneLine, plainName, safeSegment, wordsOf,
  type PortClass, type PortFile, type PortFinding, type PortKind, type PortParameter, type PortScan, type PortSeen,
} from '../../../../src/audio/est/port/portScan';

// ---- Reading the tree ----

function walk(root: string, only: string | null): ReadTree {
  const files: TreeFile[] = [];
  const builds: { path: string; text: string }[] = [];
  const skipped: { path: string; why: string }[] = [];
  const licences: string[] = [];
  let entries = 0, total = 0, unread = 0;
  const visit = (dir: string, rel: string, depth: number) => {
    let names: string[];
    try { names = readdirSync(dir); } catch { skipped.push({ path: rel || '.', why: 'could not be read' }); return; }
    // Byte order, so the report is the same on every machine.
    names.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    for (const n of names) {
      if (only !== null && rel === '' && n !== only) continue;
      const path = rel ? `${rel}/${n}` : n;
      if (++entries > PORT_CAPS.entries) { unread++; continue; }
      let st;
      try { st = lstatSync(join(dir, n)); } catch { skipped.push({ path, why: 'could not be read' }); continue; }
      // Never followed: a link could lead anywhere, in the tree or out of it.
      if (st.isSymbolicLink()) { skipped.push({ path, why: 'a symbolic link (never followed)' }); continue; }
      if (st.isDirectory()) {
        if (SKIP_DIRS.has(n)) { skipped.push({ path, why: 'build output, an install or version control' }); continue; }
        if (depth >= PORT_CAPS.depth) { skipped.push({ path, why: `more than ${PORT_CAPS.depth} folders deep` }); continue; }
        visit(join(dir, n), path, depth + 1);
        continue;
      }
      if (!st.isFile()) { skipped.push({ path, why: 'not a file' }); continue; }
      if (LICENCE_FILE.test(n)) licences.push(path);
      const role = fileRole(n);
      if (role === 'objc') { skipped.push({ path, why: 'Objective-C: a native window or system code' }); continue; }
      if (!role) continue;
      const kind = role === 'build' ? null : role;
      if (st.size > PORT_CAPS.fileBytes) { if (kind) skipped.push({ path, why: `larger than ${PORT_CAPS.fileBytes >> 20} MiB (generated data, not read)` }); continue; }
      if (kind && files.length >= PORT_CAPS.files) { unread++; continue; }
      if (total + st.size > PORT_CAPS.totalBytes) { unread++; continue; }
      let text: string;
      try { text = readFileSync(join(dir, n)).toString('utf8'); } catch { skipped.push({ path, why: 'could not be read' }); continue; }
      total += st.size;
      if (kind) files.push({ path, text, bytes: st.size, kind });
      else builds.push({ path, text });
    }
  };
  visit(root, '', 0);
  return { files, builds, skipped, licences, unread };
}

/** Scan a folder (or one file) of C or C++ source. Reads only; throws when there is nothing to read. */
export function scanPort(source: string): PortScan {
  // The path the person named may itself be a link; nothing below it is followed.
  const real = realpathSync(source);
  const single = !lstatSync(real).isDirectory();
  const root = single ? dirname(real) : real;
  const only = single ? basename(real) : null;
  const name = single ? basename(real, extname(real)) : basename(real);
  const tree = walk(root, only);
  if (!tree.files.length) throw new Error(`no C or C++ source in ${source} (looked for .c .cc .cpp .cxx .h .hh .hpp .hxx .inc)`);
  return scanTree(name, tree);
}
