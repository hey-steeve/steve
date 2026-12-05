import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const copyAttributes = new Set([
  "aria-label",
  "aria-description",
  "aria-placeholder",
  "aria-roledescription",
  "aria-valuetext",
  "title",
  "alt",
  "placeholder",
  "label",
  "helperText",
  "description",
  "caption",
  "tooltip",
]);
const copyProperties = new Set([
  "label",
  "title",
  "description",
  "placeholder",
  "text",
  "message",
  "caption",
  "heading",
  "subtitle",
  "hint",
  "tooltip",
  "ariaLabel",
  "alt",
  "helperText",
  "emptyText",
  "errorMessage",
  "cta",
]);
const dialogCalls = new Set(["alert", "confirm", "prompt"]);
const dialogGlobals = new Set(["window", "globalThis", "self"]);
const copyMessage = "Put user-facing text in app/src/i18n/catalogs and read it with t(key).";

// Keep the English emergency label exemption after chat-page.tsx leaves the legacy list.
export const allowedCopy = [
  { path: "app/src/app/chat/chat-page.tsx", text: "Call" },
];

export function isCopyText(text) {
  return typeof text === "string" && /\p{L}/u.test(text.trim());
}

export function isAllowedCopy(file, text) {
  return allowedCopy.some((entry) => entry.path === file && entry.text === text.trim());
}

function* expressionCopyNodes(node) {
  switch (node.type) {
    case "Literal":
      if (isCopyText(node.value)) yield node;
      break;
    case "TemplateLiteral":
      for (const quasi of node.quasis) {
        if (isCopyText(quasi.value.cooked)) yield quasi;
      }
      for (const expression of node.expressions) yield* expressionCopyNodes(expression);
      break;
    case "ConditionalExpression":
      yield* expressionCopyNodes(node.consequent);
      yield* expressionCopyNodes(node.alternate);
      break;
    case "LogicalExpression":
      // The left operand of && can only supply a falsy value.
      if (node.operator !== "&&") yield* expressionCopyNodes(node.left);
      yield* expressionCopyNodes(node.right);
      break;
    case "TSAsExpression":
    case "TSSatisfiesExpression":
    case "TSTypeAssertion":
    case "TSNonNullExpression":
      yield* expressionCopyNodes(node.expression);
      break;
  }
}

function propertyName(key, computed) {
  if (key.type === "Identifier" && !computed) return key.name;
  if (key.type === "Literal" && typeof key.value === "string") return key.value;
  return undefined;
}

function isCopyCall(callee) {
  if (callee.type === "ChainExpression") return isCopyCall(callee.expression);
  if (callee.type === "Identifier") return callee.name === "toast" || dialogCalls.has(callee.name);
  if (callee.type !== "MemberExpression" || callee.object.type !== "Identifier") return false;
  const { object, property, computed } = callee;
  if (object.name === "toast") return !computed;
  return dialogGlobals.has(object.name) && dialogCalls.has(propertyName(property, computed));
}

function isStyleOrScript(element) {
  if (element.type !== "JSXElement") return false;
  const { name } = element.openingElement;
  return name.type === "JSXIdentifier" && (name.name === "style" || name.name === "script");
}

export const noHardcodedUiCopy = {
  meta: {
    type: "problem",
    schema: [],
    messages: {
      jsxText: copyMessage,
      jsxAttribute: copyMessage,
      property: copyMessage,
      call: copyMessage,
    },
  },
  create(context) {
    const filename = path.resolve(context.cwd, context.filename);
    const file = path.relative(root, filename).split(path.sep).join("/");

    function report(nodes, messageId) {
      for (const node of nodes) context.report({ node, messageId });
    }

    return {
      JSXText(node) {
        if (!isStyleOrScript(node.parent) && isCopyText(node.value) && !isAllowedCopy(file, node.value)) {
          context.report({ node, messageId: "jsxText" });
        }
      },
      JSXExpressionContainer(node) {
        const { parent } = node;
        if ((parent.type === "JSXElement" && !isStyleOrScript(parent)) || parent.type === "JSXFragment") {
          report(expressionCopyNodes(node.expression), "jsxText");
        }
      },
      JSXAttribute({ name, value }) {
        if (name.type !== "JSXIdentifier" || !copyAttributes.has(name.name)) return;
        const expression = value?.type === "JSXExpressionContainer" ? value.expression : value;
        if (expression) report(expressionCopyNodes(expression), "jsxAttribute");
      },
      Property(node) {
        if (node.parent.type === "ObjectExpression" && copyProperties.has(propertyName(node.key, node.computed))) {
          report(expressionCopyNodes(node.value), "property");
        }
      },
      CallExpression({ callee, arguments: [first] }) {
        if (first && isCopyCall(callee)) report(expressionCopyNodes(first), "call");
      },
    };
  },
};
