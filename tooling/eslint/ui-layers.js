import fs from "node:fs";
import path from "node:path";
import { uiLayersLegacy } from "./ui-layers-legacy.js";

const uiDirectory = "app/src/ui/";
const routeDirectory = "app/src/app/";
// The dev gallery previews components from every UI layer.
const galleryDirectory = "app/src/app/ui/";
const layers = ["tokens", "atoms", "molecules", "organisms", "templates"];
const routeLayers = new Set(["templates", "organisms"]);

function repoRoot(filename) {
  let dir = path.resolve(path.dirname(filename));
  for (;;) {
    if (fs.existsSync(path.join(dir, "pnpm-workspace.yaml"))) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) {
      return path.resolve();
    }
    dir = parent;
  }
}

function repoPath(root, filename) {
  return path.relative(root, filename).split(path.sep).join("/");
}

function resolveRelative(source, root, directory) {
  return source.startsWith(".")
    ? repoPath(root, path.resolve(directory, source))
    : null;
}

function uiLayer(file) {
  if (!file?.startsWith(uiDirectory)) {
    return null;
  }
  const [layer] = file.slice(uiDirectory.length).split("/", 1);
  return layers.includes(layer) ? layer : null;
}

function isFeatureSpecifier(source) {
  return (
    (source === "@steve" || source.startsWith("@steve/")) &&
    source !== "@steve/shared" &&
    !source.startsWith("@steve/shared/")
  );
}

function literalSource(node) {
  if (!node) {
    return null;
  }
  if (node.type === "Literal" && typeof node.value === "string") {
    return node.value;
  }
  if (
    node.type === "TemplateLiteral" &&
    node.expressions.length === 0 &&
    node.quasis.length === 1
  ) {
    const cooked = node.quasis[0].value.cooked;
    return typeof cooked === "string" ? cooked : null;
  }
  return null;
}

export default {
  meta: {
    type: "problem",
    schema: [],
    messages: {
      feature: "UI layers cannot import features. Found '{{source}}'.",
      higherLayer: "The ui/{{from}} layer cannot import the higher ui/{{to}} layer.",
      routeLayer: "Route files may import UI only from ui/templates and ui/organisms. Found ui/{{layer}}.",
    },
  },
  create(context) {
    const filename = context.filename ?? context.getFilename();
    const root = repoRoot(filename);
    const file = repoPath(root, filename);
    const directory = path.dirname(filename);
    const fromLayer = uiLayer(path.posix.dirname(file));
    const route = file.startsWith(routeDirectory) && !file.startsWith(galleryDirectory);
    if (!fromLayer && !route) {
      return {};
    }

    function checkSource(node) {
      const source = literalSource(node);
      if (source === null) {
        return;
      }

      const target = resolveRelative(source, root, directory);
      const toLayer = uiLayer(target);
      if (fromLayer && (isFeatureSpecifier(source) || target?.startsWith("features/"))) {
        context.report({ node, messageId: "feature", data: { source } });
      } else if (fromLayer && toLayer && layers.indexOf(toLayer) > layers.indexOf(fromLayer)) {
        context.report({ node, messageId: "higherLayer", data: { from: fromLayer, to: toLayer } });
      } else if (
        route &&
        toLayer &&
        !routeLayers.has(toLayer) &&
        !uiLayersLegacy.some((entry) => entry.file === file && entry.layer === toLayer)
      ) {
        context.report({ node, messageId: "routeLayer", data: { layer: toLayer } });
      }
    }

    function check(node) {
      checkSource(node.source);
    }

    return {
      ImportDeclaration: check,
      ExportAllDeclaration: check,
      ExportNamedDeclaration: check,
      ImportExpression: check,
      CallExpression(node) {
        if (node.callee.type === "Identifier" && node.callee.name === "require") {
          checkSource(node.arguments[0]);
        }
      },
      TSImportType: check,
    };
  },
};
