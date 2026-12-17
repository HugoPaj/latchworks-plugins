#!/usr/bin/env node
// Writes marketplace.json from sources.json: each plug-in fetched at its pin (a git repository at
// a commit, or a folder of this repository), its manifest read, and its content hash taken as
// Latchworks takes it (core/plugins.ts `pluginTreeDigestText`: one `<sha256>  <path>` line per
// file, sorted by their bytes, the .git folder and the installer's record left out).
//
//   node scripts/pin.mjs                       write marketplace.json
//   node scripts/pin.mjs --check               fail when marketplace.json is not what sources.json gives
//   node scripts/pin.mjs --commit <sha>        pin every Latchworks entry at that commit, then write
//   node scripts/pin.mjs --fetch <id> <dir>    put a plug-in's folder, as pinned, in <dir> (for CI;
//                                              exit 3 when it is not pinned yet)
//
// Node 20 or later and git. No dependencies.

import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, lstatSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i < 0 ? undefined : (args[i + 1] ?? "");
};
const sourcesFile = resolve(flag("--sources") ?? join(root, "sources.json"));
const outFile = resolve(flag("--out") ?? join(root, "marketplace.json"));
const base = dirname(sourcesFile);
const LATCHWORKS = "https://github.com/HugoPaj/latchworks";
const MANIFEST = "latchworks-plugin.json";
const RECORD = ".latchworks-install.json";

const sha = (b) => createHash("sha256").update(b).digest("hex");

/** Every file under `dir` (forward slashes), the git folder and the installer's record left out; a link refused. */
function files(dir, rel = "", out = []) {
  for (const e of readdirSync(join(dir, rel), { withFileTypes: true })) {
    const p = rel ? `${rel}/${e.name}` : e.name;
    if (p === ".git" || p === RECORD) continue;
    if (lstatSync(join(dir, p)).isSymbolicLink()) throw new Error(`${p} is a symbolic link; a plug-in may not hold one.`);
    if (e.isDirectory()) files(dir, p, out);
    else out.push(p);
  }
  return out;
}

/** The plug-in folder's content hash, as `latchworks cli plugin check` prints it. */
export function treeSha256(dir) {
  const rows = files(dir).sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)));
  return sha(rows.map((p) => `${sha(readFileSync(join(dir, p)))}  ${p}\n`).join(""));
}

const git = (cwd, ...a) => execFileSync("git", ["-c", "core.autocrlf=false", "-c", "advice.detachedHead=false", ...a], { cwd, stdio: ["ignore", "pipe", "pipe"] }).toString().trim();

/** A plug-in's folder as pinned: a checkout at the commit (removed by `done`), or this repository's folder. */
function fetchPlugin(e) {
  if (e.git) {
    const tmp = mkdtempSync(join(tmpdir(), `pin-${e.id}-`));
    git(tmp, "init", "-q");
    try {
      git(tmp, "fetch", "-q", "--depth", "1", e.git, e.commit);
    } catch {
      git(tmp, "fetch", "-q", e.git);
    }
    git(tmp, "checkout", "-q", e.commit);
    const dir = e.path ? join(tmp, ...e.path.split("/")) : tmp;
    return { dir, done: () => rmSync(tmp, { recursive: true, force: true }) };
  }
  return { dir: join(base, ...e.path.split("/")), done: () => {} };
}

/** What a plug-in provides, by id: its PDKs' ids, its tools' (read from tool.json, else the source's own list), its skills and scripts. */
function providesOf(dir, m, e) {
  const p = {};
  const pdks = (m.provides.pdks ?? []).map((rel) => JSON.parse(readFileSync(join(dir, rel), "utf8")).id);
  if (pdks.length) p.pdks = pdks;
  const tools = (m.provides.tools ?? []).map((rel) => (existsSync(join(dir, rel)) ? JSON.parse(readFileSync(join(dir, rel), "utf8")).tool : null)).filter(Boolean);
  if (tools.length) p.tools = tools;
  for (const k of ["skills", "scripts"]) if (m.provides[k]?.length) p[k] = m.provides[k].map((x) => x.replace(/\/$/, "").split("/").pop());
  for (const [k, v] of Object.entries(e.provides ?? {})) p[k] = [...new Set([...(p[k] ?? []), ...v])];
  return p;
}

function entryOf(e) {
  const { dir, done } = fetchPlugin(e);
  try {
    const m = JSON.parse(readFileSync(join(dir, MANIFEST), "utf8"));
    if (m.id !== e.id) throw new Error(`${e.id}: its manifest's id is ${m.id}.`);
    const source = e.git ? { git: e.git, commit: e.commit, ...(e.path ? { path: e.path } : {}) } : { path: e.path };
    return {
      id: m.id,
      version: m.version,
      name: m.name,
      ...(m.description ? { description: m.description } : {}),
      publisher: m.publisher,
      license: m.license,
      source,
      sha256: treeSha256(dir),
      provides: providesOf(dir, m, e),
      requires: m.requires,
    };
  } finally {
    done();
  }
}

const sources = JSON.parse(readFileSync(sourcesFile, "utf8"));

const fetchAt = args.indexOf("--fetch");
if (fetchAt >= 0) {
  const [id, to] = [args[fetchAt + 1], args[fetchAt + 2]];
  const e = sources.plugins.find((x) => x.id === id);
  if (!e || !to) {
    console.error(`Usage: --fetch <id> <dir>; the ids are ${sources.plugins.map((x) => x.id).join(", ")}.`);
    process.exit(2);
  }
  if (e.git && !e.commit) {
    console.error(`${id} is not pinned yet: run node scripts/pin.mjs --commit <sha>.`);
    process.exit(3);
  }
  const { dir, done } = fetchPlugin(e);
  cpSync(dir, resolve(to), { recursive: true, filter: (s) => !s.split(/[\\/]/).includes(".git") });
  done();
  process.exit(0);
}

const commit = flag("--commit");
if (commit !== undefined) {
  if (!/^[0-9a-f]{40}$/.test(commit)) {
    console.error("--commit takes the full 40-character commit hash of HugoPaj/latchworks.");
    process.exit(2);
  }
  for (const e of sources.plugins) if (e.git === LATCHWORKS) e.commit = commit;
  writeFileSync(sourcesFile, JSON.stringify(sources, null, 2) + "\n");
}

const entries = [];
const skipped = [];
for (const e of sources.plugins) {
  if (e.git && !e.commit) {
    skipped.push(e.id);
    continue;
  }
  entries.push(entryOf(e));
}
const index = { format: "latchworks.marketplace/0", name: sources.name, description: sources.description, owner: sources.owner, plugins: entries };
const text = JSON.stringify(index, null, 2) + "\n";
if (skipped.length) console.error(`Not pinned yet, left out: ${skipped.join(", ")}. Pin them with --commit <sha> once the commit is on GitHub.`);
if (args.includes("--check")) {
  const now = existsSync(outFile) ? readFileSync(outFile, "utf8") : "";
  if (now !== text) {
    console.error(`marketplace.json is not what sources.json gives. Run node scripts/pin.mjs and commit the result.`);
    process.exit(1);
  }
  console.log(`marketplace.json matches: ${entries.map((x) => `${x.id} ${x.version}`).join(", ")}.`);
} else {
  writeFileSync(outFile, text);
  console.log(`Wrote ${outFile}: ${entries.map((x) => `${x.id} ${x.version} (${x.sha256.slice(0, 12)})`).join(", ")}.`);
}
