import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { ESLint } from "eslint";
import { afterEach, expect, it } from "vitest";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const outbound =
  "app may import @steve/shared and features only through their package public index (@steve/<feature>), never a deep path.";
const temps: string[] = [];

afterEach(() => {
  for (const dir of temps.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const pluginUrl = pathToFileURL(
  path.join(path.dirname(fileURLToPath(import.meta.url)), "plugin.js"),
).href;

function writeConfig(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "feature-names-config-"));
  temps.push(dir);
  const file = path.join(dir, "eslint.config.mjs");
  fs.writeFileSync(
    file,
    `import steve from ${JSON.stringify(pluginUrl)};\nexport default [{ files: ["**/*.ts"], plugins: { steve }, rules: { "steve/feature-boundary": "error" } }];\n`,
  );
  return file;
}

async function report(root: string, source: string): Promise<string[]> {
  const eslint = new ESLint({
    cwd: root,
    overrideConfigFile: writeConfig(),
  });
  const results = await eslint.lintText(`import "${source}";\n`, {
    filePath: path.join(root, "app/src/page.ts"),
  });
  return results.flatMap((result) => result.messages.map((message) => message.message));
}

it("counts only directories with a tsconfig.json as feature public indexes", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "feature-names-"));
  temps.push(root);
  fs.writeFileSync(path.join(root, "pnpm-workspace.yaml"), "packages: []\n");
  fs.mkdirSync(path.join(root, "features/a"), { recursive: true });
  fs.writeFileSync(path.join(root, "features/a/tsconfig.json"), "{}\n");
  fs.mkdirSync(path.join(root, "features/b"), { recursive: true });
  fs.writeFileSync(path.join(root, "features/b/README.md"), "# b\n");
  expect(await report(root, "@steve/a")).toEqual([]);
  expect(await report(root, "@steve/b")).toEqual([outbound]);
});

it("accepts live features and reports removed ones in the real repo", async () => {
  expect(await report(repoRoot, "@steve/profile")).toEqual([]);
  for (const name of ["vault", "inbox"]) {
    expect(await report(repoRoot, ["@steve", name].join("/"))).toEqual([outbound]);
  }
});
