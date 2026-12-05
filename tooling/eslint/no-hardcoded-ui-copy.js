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
const copyCalls = new Set(["alert", "confirm", "prompt", "toast"]);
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

function isCopyLiteral(node) {
  return node?.type === "Literal" && isCopyText(node.value);
}

function* literalCopyNodes(node) {
  if (isCopyLiteral(node)) yield node;
  if (node?.type === "TemplateLiteral") {
    for (const quasi of node.quasis) {
      if (isCopyText(quasi.value.cooked)) yield quasi;
    }
  }
}

function isConstAssertion(annotation) {
  return annotation.type === "TSTypeReference" &&
    annotation.typeName.type === "Identifier" && annotation.typeName.name === "const";
}

function* expressionCopyNodes(node, allowConstAssertion = false) {
  switch (node.type) {
    case "ConditionalExpression":
      yield* expressionCopyNodes(node.consequent, allowConstAssertion);
      yield* expressionCopyNodes(node.alternate, allowConstAssertion);
      break;
    case "LogicalExpression":
      // The left operand of && can only supply a falsy value.
      if (node.operator !== "&&") yield* expressionCopyNodes(node.left, allowConstAssertion);
      yield* expressionCopyNodes(node.right, allowConstAssertion);
      break;
    case "TSAsExpression":
      if (allowConstAssertion && isConstAssertion(node.typeAnnotation)) {
        yield* expressionCopyNodes(node.expression, allowConstAssertion);
      }
      break;
    default:
      yield* literalCopyNodes(node);
  }
}

function propertyName({ key, computed }) {
  if (key.type === "Identifier" && !computed) return key.name;
  if (key.type === "Literal" && typeof key.value === "string") return key.value;
  return undefined;
}

function isCopyCall(callee) {
  if (callee.type === "Identifier") return copyCalls.has(callee.name);
  return callee.type === "MemberExpression" && !callee.computed &&
    callee.object.type === "Identifier" && callee.object.name === "toast";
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
        if (isCopyText(node.value) && !isAllowedCopy(file, node.value)) {
          context.report({ node, messageId: "jsxText" });
        }
      },
      JSXExpressionContainer(node) {
        if (node.parent.type === "JSXElement" || node.parent.type === "JSXFragment") {
          report(expressionCopyNodes(node.expression, true), "jsxText");
        }
      },
      JSXAttribute({ name, value }) {
        if (name.type !== "JSXIdentifier" || !copyAttributes.has(name.name)) return;
        const expression = value?.type === "JSXExpressionContainer" ? value.expression : value;
        if (expression) report(expressionCopyNodes(expression), "jsxAttribute");
      },
      Property(node) {
        if (node.parent.type === "ObjectExpression" && copyProperties.has(propertyName(node))) {
          report(expressionCopyNodes(node.value), "property");
        }
      },
      CallExpression({ callee, arguments: [first] }) {
        if (isCopyCall(callee) && isCopyLiteral(first)) {
          context.report({ node: first, messageId: "call" });
        }
      },
    };
  },
};
