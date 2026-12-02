#!/usr/bin/env node
// The skill's shape follows Anthropic's skill-authoring best practices, checked rather than
// remembered:
//   - SKILL.md has a `name` (at most 64 characters: lowercase letters, digits, hyphens) and a
//     `description` (at most 1024 characters, third person: not "I ..." or "You ...");
//   - SKILL.md's body is under 500 lines;
//   - every file in references/ is linked from SKILL.md (one level deep), and every reference SKILL.md
//     names exists;
//   - a reference longer than 100 lines opens with `## Contents`: one item per `## ` heading of the
//     file, in order, each the heading's exact text, optionally followed by " — " and what it answers.
//     Agents often preview a long file with a partial read; the list shows them all it covers, and the
//     exact heading is what they search for to read one section;
//   - each size label in SKILL.md (`references/x.md` (~1,200 tokens)) is within 20% of the file's
//     bytes / 4, so the agent can choose a whole read or a search before opening it.
//
// Usage: node check-structure.mjs <skill directory>
// Exits 1 with one line per problem, naming the file and the fix; else prints
// "ok: <n> references, SKILL.md <lines> lines".
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

if (process.argv.length !== 3) {
  console.error("usage: node check-structure.mjs <skill directory>");
  process.exit(2);
}
const dir = process.argv[2];
const skillFile = join(dir, "SKILL.md");
if (!existsSync(skillFile)) {
  console.error(`no SKILL.md in ${dir}: pass the skill's directory`);
  process.exit(2);
}
const problems = [];
const skill = readFileSync(skillFile, "utf8");

// The frontmatter.
const front = /^---\n([\s\S]*?)\n---\n/.exec(skill);
if (front === null) {
  problems.push("SKILL.md: no frontmatter: start it with ---, name: and description:, then ---");
} else {
  const field = (key) => new RegExp(`^${key}:\\s*(.*)$`, "m").exec(front[1])?.[1].trim();
  const name = field("name");
  const description = field("description");
  if (name === undefined || name === "") problems.push("SKILL.md: no name in the frontmatter");
  else if (!/^[a-z0-9-]{1,64}$/.test(name))
    problems.push(`SKILL.md: name "${name}": use at most 64 lowercase letters, digits and hyphens`);
  if (description === undefined || description === "")
    problems.push("SKILL.md: no description: say what the skill does and when to use it");
  else {
    if (description.length > 1024)
      problems.push(`SKILL.md: description is ${description.length} characters: cut it to 1024`);
    if (/^(I|You|We)\b/.test(description))
      problems.push('SKILL.md: description starts in the first or second person: write it in the third ("Builds ...")');
  }
}

// The body's length.
const body = front === null ? skill : skill.slice(front[0].length);
const bodyLines = body.split("\n").length;
if (bodyLines >= 500)
  problems.push(`SKILL.md: body is ${bodyLines} lines: keep it under 500; move detail into references/`);

// One level deep: every reference linked from SKILL.md, every link a file.
const refDir = join(dir, "references");
const references = existsSync(refDir) && statSync(refDir).isDirectory()
  ? readdirSync(refDir).filter((f) => f.endsWith(".md")).sort()
  : [];
const linked = new Set([...skill.matchAll(/references\/([\w.-]+\.md)/g)].map((m) => m[1]));
for (const file of references)
  if (!linked.has(file))
    problems.push(`SKILL.md: references/${file} is not linked: add it to the index, saying when to read it`);
for (const file of linked)
  if (!references.includes(file)) problems.push(`SKILL.md: links references/${file}, which does not exist`);

// Size labels.
for (const m of skill.matchAll(/references\/([\w.-]+\.md)`?\s*\(~([\d,]+) tokens\)/g)) {
  const file = join(refDir, m[1]);
  if (!existsSync(file)) continue;
  const actual = Math.round(statSync(file).size / 4);
  const said = Number(m[2].replaceAll(",", ""));
  if (Math.abs(said - actual) > actual * 0.2)
    problems.push(`SKILL.md: references/${m[1]} says ~${m[2]} tokens, the file is ~${actual}: update the label`);
}

// Contents of long references.
for (const file of references) {
  const text = readFileSync(join(refDir, file), "utf8");
  const lines = text.split("\n");
  if (lines.length <= 100) continue;
  const headings = [];
  let inFence = false;
  for (const line of lines) {
    if (line.startsWith("```")) inFence = !inFence;
    else if (!inFence && line.startsWith("## ")) headings.push(line.slice(3).trim());
  }
  if (headings[0] !== "Contents") {
    problems.push(
      `references/${file}: ${lines.length} lines and no "## Contents" as its first section: add one item per ## heading`,
    );
    continue;
  }
  const start = lines.indexOf("## Contents") + 1;
  const items = [];
  for (const line of lines.slice(start)) {
    if (line.startsWith("#")) break;
    const item = /^- (.*)$/.exec(line);
    if (item !== null) items.push(item[1].split(" — ")[0].trim());
  }
  const want = headings.slice(1);
  if (items.join("\n") !== want.join("\n"))
    problems.push(
      `references/${file}: Contents lists [${items.join(" | ")}], the ## headings are [${want.join(" | ")}]: make them match, in order`,
    );
}

if (problems.length > 0) {
  for (const p of problems) console.log(p);
  process.exit(1);
}
console.log(`ok: ${references.length} references, SKILL.md ${bodyLines} lines`);
