// An anchor with exactly 3, 4, 6, or 8 hex digits can look like a color.
const hexColor = /#(?:[\da-f]{8}|[\da-f]{6}|[\da-f]{4}|[\da-f]{3})(?!\w)/i;
const colorFunction = /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/i;
const gradientFunction = /\b(?:repeating-)?(?:linear|radial|conic)-gradient\(/i;
const length = /(?<![\w.-])([+-]?(?:\d*\.\d+|\d+)(?:e[+-]?\d+)?)(?:px|rem|em|pt)(?![\w-])/gi;
const sizeInStyleText = /radius|shadow|font-size|\bfont\s*:/i;

export function isSizeProperty(property) {
  return /^(?:border[\w-]*radius|(?:box|text|drop)-?shadow|font-?size)$/i.test(property);
}

export function rawStyleValueHits(text, { checkLength = false, allowZeroLength = false } = {}) {
  const hits = [];
  if (hexColor.test(text) || colorFunction.test(text)) hits.push("rawColor");
  if (gradientFunction.test(text)) hits.push("rawGradient");
  if (checkLength) {
    for (const [, number] of text.matchAll(length)) {
      if (!allowZeroLength || Number(number) !== 0) {
        hits.push("rawSize");
        break;
      }
    }
  }
  return hits;
}

function propertyName(property) {
  if (property.type !== "Property") return undefined;
  const { key, computed } = property;
  if (key.type === "Identifier" && !computed) return key.name;
  if ((key.type === "Literal" || key.type === "StringLiteral") && typeof key.value === "string") {
    return key.value;
  }
  return undefined;
}

function isSizePropertyValue(node) {
  const property = node.parent;
  if (property?.type !== "Property" || property.value !== node) return false;
  const name = propertyName(property);
  return name !== undefined && isSizeProperty(name);
}

function isCustomPropertyStyle(value) {
  if (value?.type !== "JSXExpressionContainer") return false;
  const { expression } = value;
  return expression.type === "ObjectExpression" &&
    expression.properties.every((property) => propertyName(property)?.startsWith("--"));
}

export const noRawStyle = {
  meta: {
    type: "problem",
    schema: [],
    messages: {
      rawColor: "Set this color with var(--...) from app/src/ui/tokens.",
      rawGradient: "Set this gradient with var(--...) from app/src/ui/tokens.",
      rawSize: "Set this size with var(--...) from app/src/ui/tokens.",
      screenStyle: "Move this style to app/src/ui and use var(--...) from app/src/ui/tokens.",
      uiStyle: "Set only CSS custom properties inline and use var(--...) from app/src/ui/tokens.",
    },
  },
  create(context) {
    const filename = context.filename.replaceAll("\\", "/");
    const layer = /(?:^|\/)app\/src\/(app|ui)\//.exec(filename)?.[1];

    function checkText(node, text, checkLength) {
      if (typeof text !== "string") return;
      for (const messageId of rawStyleValueHits(text, { checkLength })) {
        context.report({ node, messageId });
      }
    }

    function checkLiteral(node) {
      if (typeof node.value === "string") {
        checkText(node, node.value, isSizePropertyValue(node) || sizeInStyleText.test(node.value));
      }
      if (typeof node.value === "number" && node.value !== 0) {
        const { parent } = node;
        const signed = parent?.type === "UnaryExpression" && ["+", "-"].includes(parent.operator);
        const value = signed ? parent : node;
        if (isSizePropertyValue(value)) context.report({ node: value, messageId: "rawSize" });
      }
    }

    return {
      Literal: checkLiteral,
      StringLiteral: checkLiteral,
      TemplateLiteral(node) {
        const checkLength = isSizePropertyValue(node) ||
          node.quasis.some(({ value }) => sizeInStyleText.test(value.cooked ?? ""));
        for (const element of node.quasis) {
          checkText(element, element.value.cooked, checkLength);
        }
      },
      JSXAttribute(node) {
        if (node.name.type !== "JSXIdentifier" || node.name.name !== "style") return;
        if (layer === "app") context.report({ node, messageId: "screenStyle" });
        if (layer === "ui" && !isCustomPropertyStyle(node.value)) {
          context.report({ node, messageId: "uiStyle" });
        }
      },
    };
  },
};
