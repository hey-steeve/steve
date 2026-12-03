import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterEach, expect, it } from "vitest";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const moduleUrl = pathToFileURL(
  path.join(path.dirname(fileURLToPath(import.meta.url)), "typecheck-projects.js"),
).href;
const loaded: unknown = await import(moduleUrl);

function featureProjects(root: string): readonly string[] {
  if (
    typeof loaded !== "object" ||
    loaded === null ||
    !("featureProjects" in loaded) ||
    typeof loaded.featureProjects !== "function"
  ) {
    throw new Error("featureProjects export is missing");
  }
  const result: unknown = loaded.featureProjects(root);
  if (!Array.isArray(result) || !result.every((item) => typeof item === "string")) {
    throw new Error("featureProjects must return string[]");
  }
  return result;
}

const temps: string[] = [];

afterEach(() => {
  for (const dir of temps.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function touch(file: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, "{}");
}

it("keeps only feature directories that hold a tsconfig.json, sorted", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "typecheck-projects-"));
  temps.push(tmp);
  touch(path.join(tmp, "features/c/tsconfig.json"));
  touch(path.join(tmp, "features/b/README.md"));
  touch(path.join(tmp, "features/a/tsconfig.json"));
  touch(path.join(tmp, "features/notes.md"));
  expect(featureProjects(tmp)).toEqual(["features/a", "features/c"]);
});

it("lists profile and skips the README-only vault in the real repo", () => {
  const projects = featureProjects(repoRoot);
  expect(projects).toContain("features/profile");
  expect(projects).not.toContain("features/vault");
});
