// External check, not part of `pnpm verify`. Validates an Apple Health export against the
// community RELAX NG schema with Jing. Needs Java and a Jing jar.
// Usage: JING_JAR=/path/jing.jar node tooling/healthkit-validate.mjs [export.xml]
// The schema repo has no license, so the schema is downloaded at run time and never committed.
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { realpathSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const SCHEMA_COMMIT = "fa4d8f1a57c3c338da2c8d4783c090361d3fc406";
export const SCHEMA_URL = `https://raw.githubusercontent.com/gemmaro/healthkit-schema/${SCHEMA_COMMIT}/healthkit.rnc`;
export const DEFAULT_EXPORT = path.join(repo, "features/health/fixtures/demo-export.xml");

export function parseArgs(argv) {
  if (argv.length > 1) return { ok: false, message: "usage: node tooling/healthkit-validate.mjs [export.xml]" };
  return { ok: true, file: path.resolve(argv[0] ?? DEFAULT_EXPORT) };
}

export function readSetup(env) {
  const jar = env.JING_JAR;
  if (jar === undefined || jar === "") {
    return { ok: false, message: "healthkit-validate: set JING_JAR to the path of jing.jar." };
  }
  const local = env.HEALTHKIT_RNC;
  return {
    ok: true,
    jar,
    java: env.JAVA === undefined || env.JAVA === "" ? "java" : env.JAVA,
    schemaPath: local === undefined || local === "" ? undefined : local,
  };
}

export function buildCommand({ java, jar, schema, file }) {
  return { file: java, args: ["-jar", jar, "-c", schema, file] };
}

// Jing exits 0 when valid and 1 when invalid. Any other outcome is a setup error.
export function exitCodeFor(code) {
  if (code === 0) return 0;
  return code === 1 ? 1 : 2;
}

function run(file, args) {
  return new Promise((resolve) => {
    execFile(file, args, { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 }, (error, stdout, stderr) => {
      const code = error === null ? 0 : typeof error.code === "number" ? error.code : -1;
      resolve({ code, output: `${stdout}${stderr}` });
    });
  });
}

function jarIsFile(jar) {
  try {
    return statSync(jar).isFile();
  } catch {
    return false;
  }
}

async function download(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`schema download failed: HTTP ${response.status}`);
  return response.text();
}

/** `deps` lets tests stub the process, the download and the output. */
export async function validate(argv, env, deps = {}) {
  const exec = deps.exec ?? run;
  const fetchSchema = deps.download ?? download;
  const jarExists = deps.jarExists ?? jarIsFile;
  const out = deps.stdout ?? ((text) => process.stdout.write(text));
  const err = deps.stderr ?? ((text) => process.stderr.write(text));

  const args = parseArgs(argv);
  if (!args.ok) {
    err(`${args.message}\n`);
    return 2;
  }
  const setup = readSetup(env);
  if (!setup.ok) {
    err(`${setup.message}\n`);
    return 2;
  }
  if (!jarExists(setup.jar)) {
    err(`healthkit-validate: JING_JAR does not point to a file (${setup.jar}). Set JING_JAR to the path of jing.jar.\n`);
    return 2;
  }
  let dir;
  try {
    let schema = setup.schemaPath;
    if (schema === undefined) {
      dir = await mkdtemp(path.join(tmpdir(), "healthkit-schema-"));
      schema = path.join(dir, "healthkit.rnc");
      await writeFile(schema, await fetchSchema(SCHEMA_URL));
    }
    const command = buildCommand({ java: setup.java, jar: setup.jar, schema, file: args.file });
    const result = await exec(command.file, command.args);
    const code = exitCodeFor(result.code);
    if (code === 0) out(`healthkit-validate: ${args.file} is valid.\n`);
    else {
      err(result.output);
      err(code === 1 ? "healthkit-validate: export is invalid.\n" : "healthkit-validate: Jing could not run. Check JAVA and JING_JAR.\n");
    }
    return code;
  } catch (error) {
    err(`healthkit-validate: ${error instanceof Error ? error.message : "unexpected error"}\n`);
    return 2;
  } finally {
    if (dir !== undefined) await rm(dir, { recursive: true, force: true });
  }
}

export function isEntryPoint(argv1, moduleUrl) {
  if (argv1 === undefined) return false;
  try {
    return realpathSync(argv1) === realpathSync(fileURLToPath(moduleUrl));
  } catch {
    return false;
  }
}

if (isEntryPoint(process.argv[1], import.meta.url)) process.exitCode = await validate(process.argv.slice(2), process.env);
