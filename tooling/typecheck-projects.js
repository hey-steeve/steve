import fs from "node:fs";
import path from "node:path";

export function featureProjects(root) {
  return fs
    .readdirSync(path.join(root, "features"), { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isDirectory() &&
        fs.existsSync(path.join(root, "features", entry.name, "tsconfig.json")),
    )
    .map((entry) => path.posix.join("features", entry.name))
    .sort();
}
