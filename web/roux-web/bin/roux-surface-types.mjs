#!/usr/bin/env node
// Writes each surface's types: `roux-surface-types [--check | --json] [file.surface.json...]`, every one under src/
// when no file is named; `--json` writes nothing and prints every problem as data, for `go tool roux check`. All the
// logic is runSurfaceTypes in the built package; this file only gives it the real file system and the exit code.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import { runSurfaceTypes } from "../dist/a2ui/index.js";

const io = {
  read: (path) => {
    try {
      return readFileSync(path, "utf8");
    } catch (error) {
      if (error.code === "ENOENT") return undefined;
      throw error;
    }
  },
  list: (dir) => {
    try {
      return readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => join(entry.parentPath, entry.name));
    } catch (error) {
      if (error.code === "ENOENT") return [];
      throw error;
    }
  },
  write: (path, text) => writeFileSync(path, text),
  log: (line) => process.stdout.write(`${line}\n`),
  error: (line) => process.stderr.write(`${line}\n`),
};

process.exitCode = runSurfaceTypes(process.argv.slice(2), io);
