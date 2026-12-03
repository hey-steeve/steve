import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { generateDemoExport } from "./generate-demo-export.ts";
import { parseAppleDate, parseHealthExport } from "./parse-export.ts";
import type { HealthImportError, ImportedRecord } from "./parse-export.ts";

const STEPS = "HKQuantityTypeIdentifierStepCount";
const D = "2028-03-01 10:00:00 +0000";

function rec(attrs: string): string {
  return `<Record ${attrs}/>`;
}
const good = (extra = "") =>
  rec(`type="${STEPS}" sourceName="s" unit="count" startDate="${D}" endDate="${D}" value="10"${extra}`);
const doc = (body: string, head = "") => `<?xml version="1.0"?>\n${head}<HealthData locale="en_US">\n${body}\n</HealthData>\n`;

function fail(xml: string, options?: Parameters<typeof parseHealthExport>[1]): HealthImportError {
  const result = parseHealthExport(xml, options);
  if (result.ok) throw new Error("expected an error");
  return result.error;
}
function pass(xml: string): readonly ImportedRecord[] {
  const result = parseHealthExport(xml);
  if (!result.ok) throw new Error(`expected ok, got ${JSON.stringify(result.error)}`);
  return result.value;
}

describe("round trip", () => {
  const clock = { now: () => new Date("2028-03-10T12:00:00Z") };
  const fromGenerator = generateDemoExport(clock);
  const fixture = readFileSync(new URL("../fixtures/demo-export.xml", import.meta.url), "utf8");

  it.each([
    ["generator", fromGenerator],
    ["fixture", fixture],
  ])("parses the %s output", (_name, xml) => {
    const records = pass(xml);
    const lines = [...xml.matchAll(/<Record [^>]*\/>/g)];
    expect(records).toHaveLength(lines.length);
    expect(records).toHaveLength(42 * 2 + 21);
    records.forEach((r, i) => {
      const line = lines[i]?.[0] ?? "";
      const attr = (name: string) => new RegExp(` ${name}="([^"]*)"`).exec(line)?.[1] ?? "";
      expect(r.type).toBe(attr("type"));
      expect(r.unit).toBe(attr("unit"));
      expect(r.value).toBe(Number(attr("value")));
      expect(r.startDate.getTime()).toBe(parseAppleDate(attr("startDate"))?.getTime());
      expect(r.endDate.getTime()).toBe(parseAppleDate(attr("endDate"))?.getTime());
    });
    expect(records[0]?.startDate.toISOString()).toBe("2028-01-29T00:00:00.000Z");
  });

  it("generator and fixture agree", () => {
    expect(pass(fromGenerator)).toEqual(pass(fixture));
  });
});

describe("real Apple shape", () => {
  it("accepts DOCTYPE with internal subset, comments, nested children, other elements", () => {
    const head = `<!DOCTYPE HealthData [\n<!-- a ' quote -->\n<!ELEMENT HealthData (ExportDate,Me,(Record)*)>\n<!ATTLIST Record type CDATA #REQUIRED>\n<!ENTITY q "a > ] b">\n]>\n`;
    const body = [
      "<!-- note -->",
      '<ExportDate value="2028-03-01 10:00:00 +0000"/>',
      '<Me a="b"/>',
      `<Record type="${STEPS}" sourceName="s" unit="count" startDate="${D}" endDate="${D}" value="1">`,
      '<MetadataEntry key="k" value="v"/><HeartRateVariabilityMetadataList><InstantaneousBeatsPerMinute bpm="60" time="x"/></HeartRateVariabilityMetadataList>',
      "</Record>",
      `<Correlation type="c">${good()}</Correlation>`,
      '<Workout workoutActivityType="x"><WorkoutEvent type="y"/></Workout>',
      '<ActivitySummary dateComponents="2028-03-01"/>',
      good(),
    ].join("\n");
    const records = pass(doc(body, head));
    expect(records.map((r) => r.value)).toEqual([1, 10]);
  });

  it("decodes the five entities and numeric references in sourceName", () => {
    const xml = doc(rec(`type="${STEPS}" sourceName="a&amp;b&lt;&gt;&quot;&apos;&#65;&#x42;" unit="count" startDate="${D}" endDate="${D}" value="1"`));
    expect(pass(xml)[0]?.sourceName).toBe(`a&b<>"'AB`);
  });

  it("reads __proto__ and constructor as ordinary attribute names", () => {
    const xml = doc(good(' __proto__="x" constructor="y"'));
    expect(pass(xml)).toHaveLength(1);
  });

  it("accepts single-quoted values and applies the offset", () => {
    const xml = doc(`<Record type='${STEPS}' sourceName='s' unit='count' startDate='2028-03-01 10:00:00 +0130' endDate='2028-03-01 10:00:00 +0130' value='1.5e1'/>`);
    expect(pass(xml)[0]?.startDate.toISOString()).toBe("2028-03-01T08:30:00.000Z");
    expect(pass(xml)[0]?.value).toBe(15);
  });
});

describe("record errors", () => {
  const withAttrs = (attrs: string) => fail(doc(good() + rec(attrs)));
  const base = `sourceName="s" startDate="${D}" endDate="${D}"`;

  it("unknown record type, with type and index", () => {
    expect(withAttrs(`type="HKQuantityTypeIdentifierHeartRate" unit="count/min" ${base} value="60"`)).toEqual({
      kind: "unknown-record-type",
      type: "HKQuantityTypeIdentifierHeartRate",
      index: 1,
    });
  });
  it("missing unit", () => {
    expect(withAttrs(`type="${STEPS}" ${base} value="1"`)).toEqual({ kind: "missing-unit", index: 1 });
  });
  it("unit not allowed", () => {
    expect(withAttrs(`type="${STEPS}" unit="kg" ${base} value="1"`)).toEqual({ kind: "unit-not-allowed", unit: "kg", index: 1 });
  });
  it.each(["", "abc", "NaN", "Infinity", "-1", "1e999", "0x10"])("invalid step value %j", (value) => {
    expect(withAttrs(`type="${STEPS}" unit="count" ${base} value="${value}"`).kind).toBe("invalid-value");
  });
  it("weight must be > 0, accepts lb", () => {
    const mass = (unit: string, value: string) =>
      doc(rec(`type="HKQuantityTypeIdentifierBodyMass" unit="${unit}" ${base} value="${value}"`));
    expect(fail(mass("kg", "0")).kind).toBe("invalid-value");
    expect(pass(mass("lb", "150"))[0]?.unit).toBe("lb");
  });
  it("end before start is invalid-date", () => {
    const e = "2028-02-29 10:00:00 +0000";
    expect(fail(doc(rec(`type="${STEPS}" unit="count" sourceName="s" startDate="${D}" endDate="${e}" value="1"`))).kind).toBe("invalid-date");
  });
});

describe("dates (BC-89)", () => {
  it.each([
    "2025-02-29 00:00:00 +0000",
    "2026-02-30 00:00:00 +0000",
    "2026-04-31 00:00:00 +0000",
    "2026-13-01 00:00:00 +0000",
    "2026-01-01 24:00:00 +0000",
    "2026-01-01 00:00:00 +00:00",
    "2026-01-01T00:00:00+0000",
    "26-01-01 00:00:00 +0000",
    "",
  ])("rejects %j", (text) => {
    expect(parseAppleDate(text)).toBeUndefined();
  });
  it("accepts a leap day and applies offsets", () => {
    expect(parseAppleDate("2028-02-29 12:00:00 +0000")?.toISOString()).toBe("2028-02-29T12:00:00.000Z");
    expect(parseAppleDate("2028-03-01 00:30:00 +0100")?.toISOString()).toBe("2028-02-29T23:30:00.000Z");
    expect(parseAppleDate("2028-02-29 23:30:00 -0100")?.toISOString()).toBe("2028-03-01T00:30:00.000Z");
  });
  it("reports invalid-date in a document", () => {
    const xml = doc(rec(`type="${STEPS}" unit="count" sourceName="s" startDate="2025-02-29 00:00:00 +0000" endDate="2025-02-29 00:00:00 +0000" value="1"`));
    expect(fail(xml)).toEqual({ kind: "invalid-date", index: 0 });
  });
});

describe("XML bug classes", () => {
  it("XXE: external entity is forbidden-markup, never read", () => {
    const head = '<!DOCTYPE HealthData [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>\n';
    expect(fail(doc(good(' extra="&xxe;"'), head)).kind).toBe("forbidden-markup");
    expect(readFileSync(new URL("./parse-export.ts", import.meta.url), "utf8")).not.toMatch(/from "node:/);
  });

  it("billion laughs: forbidden-markup in bounded time", () => {
    const lols = ['<!ENTITY lol0 "lol">'];
    for (let i = 1; i <= 9; i += 1) {
      lols.push(`<!ENTITY lol${i} "${`&lol${i - 1};`.repeat(10)}">`);
    }
    const xml = doc(good(' extra="&lol9;"'), `<!DOCTYPE HealthData [${lols.join("")}]>\n`);
    const started = performance.now();
    const error = fail(xml);
    expect(performance.now() - started).toBeLessThan(200);
    expect(error.kind).toBe("forbidden-markup");
  });

  it("unknown entity and invalid numeric references", () => {
    expect(fail(doc(good(' a="&nbsp;"'))).kind).toBe("forbidden-markup");
    for (const ref of ["&#0;", "&#x1;", "&#xD800;", "&#x110000;", "&#99999999999;", "&;", "&amp", "&#;"]) {
      expect(fail(doc(good(` a="${ref}"`))).kind).toBe("malformed-xml");
    }
    expect(pass(doc(good(' a="&#x10FFFF;&#9;"')))).toHaveLength(1);
  });

  it("too-large: maxBytes and maxRecords", () => {
    const xml = doc(good() + good() + good());
    expect(fail(xml, { maxBytes: 50 })).toEqual({ kind: "too-large", limit: "maxBytes" });
    expect(fail(xml, { maxRecords: 2 })).toEqual({ kind: "too-large", limit: "maxRecords" });
    expect(parseHealthExport(xml, { maxRecords: 3 }).ok).toBe(true);
  });

  it("maxRecords stops before reading a bad later record", () => {
    const xml = doc(good() + good() + rec('type="x"'));
    expect(fail(xml, { maxRecords: 2 }).kind).toBe("too-large");
  });

  it("control characters that are not XML Chars", () => {
    for (const bad of ["\x0b", "\x00", "\x1f", "\ud800", "￾"]) {
      const error = fail(doc(good(` a="x${bad}y"`)));
      expect(error.kind).toBe("malformed-xml");
      expect(error).toHaveProperty("position");
      expect(error).toHaveProperty("line");
    }
    expect(fail(`<HealthData>\n\n\x0b</HealthData>`)).toMatchObject({ kind: "malformed-xml", line: 3 });
  });

  it.each([
    ["unterminated tag", '<HealthData><Record type="x"'],
    ["unterminated comment", "<HealthData><!-- x</HealthData>"],
    ["unterminated DOCTYPE", "<!DOCTYPE HealthData [<!ENTITY a 'b'>"],
    ["mismatched close", "<HealthData><A></B></HealthData>"],
    ["missing close", "<HealthData><A></A>"],
    ["missing root", '<?xml version="1.0"?>'],
    ["empty", ""],
    ["two roots", "<HealthData/><HealthData/>"],
    ["wrong root", "<Other/>"],
    ["text in element", "<HealthData>hello</HealthData>"],
    ["text after root", "<HealthData/>junk"],
    ["duplicate attribute", '<HealthData a="1" a="2"/>'],
    ["< in attribute", '<HealthData a="<"/>'],
    ["unquoted attribute", "<HealthData a=1/>"],
    ["no space between attributes", '<HealthData a="1"b="2"/>'],
    ["CDATA", "<HealthData><![CDATA[x]]></HealthData>"],
    ["DOCTYPE after root", "<HealthData/><!DOCTYPE HealthData>"],
    ["close without open", "</HealthData>"],
  ])("malformed: %s", (_name, xml) => {
    expect(fail(xml).kind).toBe("malformed-xml");
  });

  it("never throws on odd input", () => {
    for (const xml of ["<", "<<", "&", "<!", "<!--", "<a b", "\u0000", "<HealthData a='"]) {
      expect(parseHealthExport(xml).ok).toBe(false);
    }
  });
});
