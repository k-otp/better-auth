import {
  copyFileSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative } from "node:path";

const source = ".cache/dts";
const dest = "dist";

const walk = (dir: string): void => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const from = join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(from);
      continue;
    }
    if (!entry.name.endsWith(".d.ts")) continue;
    const target = join(dest, relative(source, from));
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(from, target);
    // NodeNext resolves .cjs specifiers to the matching .d.cts declarations.
    const cjs = readFileSync(from, "utf8").replace(
      /(from "\.{1,2}\/[^"]+)\.js"/g,
      '$1.cjs"',
    );
    writeFileSync(`${target.slice(0, -5)}.d.cts`, cjs);
  }
};

walk(source);
