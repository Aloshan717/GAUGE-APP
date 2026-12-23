// Every name a source file uses is declared or imported in it. The build doesn't say when an
// import is missing; the page just stays empty when that code runs.
import { readdirSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import babel from "@babel/core";
import traverseModule from "@babel/traverse";

const traverse = traverseModule.default || traverseModule;
const root = join(dirname(fileURLToPath(import.meta.url)), "../src");
const files = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : /\.jsx?$/.test(e.name) ? [join(dir, e.name)] : []));
const known = new Set([...Object.getOwnPropertyNames(globalThis), ..."window document navigator location history localStorage sessionStorage Image Audio AudioContext FileReader ResizeObserver IntersectionObserver MutationObserver matchMedia requestAnimationFrame cancelAnimationFrame getComputedStyle innerWidth innerHeight scrollTo devicePixelRatio HTMLElement createImageBitmap OffscreenCanvas indexedDB IDBKeyRange caches confirm alert Notification undefined arguments".split(" ")]);

export function undeclared(code, filename = "x.jsx") {
  const ast = babel.parseSync(code, { filename, babelrc: false, configFile: false, parserOpts: { sourceType: "module", plugins: ["jsx"] } });
  let out = [];
  traverse(ast, { Program(path) { path.scope.crawl(); out = Object.keys(path.scope.globals).filter((n) => !known.has(n)); } });
  return out;
}

let passed = 0, failed = 0;
const check = (name, bad) => { if (bad.length) { failed++; console.log(`✗ ${name}: ${bad.join(", ")}`); } else passed++; };
check("a missing import is noticed", undeclared('import { a } from "./a.js"; export const X = () => <b>{a(missing)}</b>;').join() === "missing" ? [] : ["not noticed"]);
check("a missing component is noticed", undeclared("export const X = () => <Gone />;").join() === "Gone" ? [] : ["not noticed"]);
for (const f of files(root)) check(f.slice(root.length + 1), undeclared(readFileSync(f, "utf8"), f));
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
