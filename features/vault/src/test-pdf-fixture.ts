import { deflateSync } from "node:zlib";
import { createHash } from "node:crypto";

const encoder = new TextEncoder();

function concatenate(parts: readonly Uint8Array[]): Uint8Array {
  const result = new Uint8Array(
    parts.reduce((total, part) => total + part.byteLength, 0),
  );
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.byteLength;
  }
  return result;
}

function escapePdfString(value: string): string {
  return value
    .replaceAll("\\", "\\\\")
    .replaceAll("(", "\\(")
    .replaceAll(")", "\\)");
}

export function syntheticPdf(
  pages: readonly string[],
  options: { readonly malformedMetadata?: boolean } = {},
): Uint8Array {
  const pageObjects = pages.map((_, index) => 4 + index * 2);
  const objects = new Map<number, string>();
  objects.set(1, "<< /Type /Catalog /Pages 2 0 R >>");
  objects.set(
    2,
    `<< /Type /Pages /Kids [${pageObjects.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`,
  );
  objects.set(3, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  pages.forEach((text, index) => {
    const pageId = pageObjects[index];
    if (pageId === undefined) {
      return;
    }
    const contentId = pageId + 1;
    const chunks = text.match(/[\s\S]{1,80}/g) ?? [""];
    const textCommands = chunks
      .map((chunk) => `(${escapePdfString(chunk)}) Tj 0 -14 Td`)
      .join(" ");
    const commands = `BT /F1 12 Tf 72 720 Td ${textCommands} ET`;
    objects.set(
      pageId,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentId} 0 R >>`,
    );
    objects.set(
      contentId,
      `<< /Length ${encoder.encode(commands).byteLength} >>\nstream\n${commands}\nendstream`,
    );
  });

  if (options.malformedMetadata === true) {
    const metadataId = objects.size + 1;
    const xmp = "<x:xmpmeta><unclosed";
    objects.set(
      1,
      `<< /Type /Catalog /Pages 2 0 R /Metadata ${metadataId} 0 R >>`,
    );
    objects.set(
      metadataId,
      `<< /Type /Metadata /Subtype /XML /Length ${xmp.length} >>\nstream\n${xmp}\nendstream`,
    );
  }

  let source = "%PDF-1.4\n% synthetic fixture\n";
  const offsets: number[] = [0];
  for (let id = 1; id <= objects.size; id += 1) {
    const body = objects.get(id);
    if (body === undefined) {
      throw new Error("PDF fixture has a missing object");
    }
    offsets[id] = encoder.encode(source).byteLength;
    source += `${id} 0 obj\n${body}\nendobj\n`;
  }
  const xrefOffset = encoder.encode(source).byteLength;
  source += `xref\n0 ${objects.size + 1}\n`;
  source += "0000000000 65535 f \n";
  for (let id = 1; id <= objects.size; id += 1) {
    source += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`;
  }
  source += `trailer\n<< /Size ${objects.size + 1} /Root 1 0 R >>\n`;
  source += `startxref\n${xrefOffset}\n%%EOF\n`;
  return encoder.encode(source);
}

export function syntheticCompressedOperatorPdf(
  operatorPairs: number,
): Uint8Array {
  const compressed = new Uint8Array(
    deflateSync(encoder.encode("q Q\n".repeat(operatorPairs))),
  );
  const objects = [
    encoder.encode("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n"),
    encoder.encode("2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n"),
    encoder.encode(
      "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << >> /Contents 4 0 R >>\nendobj\n",
    ),
    concatenate([
      encoder.encode(
        `4 0 obj\n<< /Length ${compressed.byteLength} /Filter /FlateDecode >>\nstream\n`,
      ),
      compressed,
      encoder.encode("\nendstream\nendobj\n"),
    ]),
  ];
  const header = encoder.encode("%PDF-1.4\n% synthetic compressed fixture\n");
  const offsets: number[] = [0];
  let byteOffset = header.byteLength;
  for (const object of objects) {
    offsets.push(byteOffset);
    byteOffset += object.byteLength;
  }
  const xref = [
    "xref",
    "0 5",
    "0000000000 65535 f ",
    ...offsets.slice(1).map(
      (offset) => `${String(offset).padStart(10, "0")} 00000 n `,
    ),
    "trailer",
    "<< /Size 5 /Root 1 0 R >>",
    "startxref",
    String(byteOffset),
    "%%EOF",
    "",
  ].join("\n");
  return concatenate([header, ...objects, encoder.encode(xref)]);
}

export function syntheticEncryptedPdf(text: string): Uint8Array {
  const source = new TextDecoder().decode(syntheticPdf([text]));
  const hex = (byte: string): string => byte.repeat(32);
  const encrypt =
    `/Encrypt << /Filter /Standard /V 1 /R 2 /P -4 /O <${hex("11")}> /U <${hex("22")}> >> ` +
    `/ID [<${hex("33")}> <${hex("33")}>]`;
  const encrypted = source.replace("/Root 1 0 R", `/Root 1 0 R ${encrypt}`);
  if (encrypted === source) {
    throw new Error("PDF fixture trailer was not found");
  }
  return encoder.encode(encrypted);
}

const standardPadding = Uint8Array.from([
  0x28, 0xbf, 0x4e, 0x5e, 0x4e, 0x75, 0x8a, 0x41, 0x64, 0x00, 0x4e, 0x56,
  0xff, 0xfa, 0x01, 0x08, 0x2e, 0x2e, 0x00, 0xb6, 0xd0, 0x68, 0x3e, 0x80,
  0x2f, 0x0c, 0xa9, 0xfe, 0x64, 0x53, 0x69, 0x7a,
]);

function md5(...parts: readonly Uint8Array[]): Uint8Array {
  const hash = createHash("md5");
  for (const part of parts) {
    hash.update(part);
  }
  return new Uint8Array(hash.digest());
}

function rc4(key: Uint8Array, data: Uint8Array): Uint8Array {
  const state = Uint8Array.from({ length: 256 }, (_, index) => index);
  let j = 0;
  for (let i = 0; i < 256; i += 1) {
    j = (j + (state[i] ?? 0) + (key[i % key.length] ?? 0)) & 255;
    [state[i], state[j]] = [state[j] ?? 0, state[i] ?? 0];
  }
  const output = new Uint8Array(data.byteLength);
  let a = 0;
  let b = 0;
  for (let index = 0; index < data.byteLength; index += 1) {
    a = (a + 1) & 255;
    b = (b + (state[a] ?? 0)) & 255;
    [state[a], state[b]] = [state[b] ?? 0, state[a] ?? 0];
    output[index] = (data[index] ?? 0) ^
      (state[((state[a] ?? 0) + (state[b] ?? 0)) & 255] ?? 0);
  }
  return output;
}

function hexOf(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("hex");
}

/**
 * PDF 1.4 standard security handler, RC4 40-bit (V 1, R 2), with an empty user
 * password and a non-empty owner password. The text stream is really
 * encrypted, so a reader that opens it without a password sees the text.
 */
export function syntheticOwnerPasswordPdf(text: string): Uint8Array {
  const permissions = -4;
  const fileId = Uint8Array.from({ length: 16 }, (_, index) => index + 1);
  const ownerKey = md5(encoder.encode("synthetic-owner")).slice(0, 5);
  const owner = rc4(ownerKey, standardPadding);
  const permissionBytes = new Uint8Array(4);
  new DataView(permissionBytes.buffer).setInt32(0, permissions, true);
  const fileKey = md5(standardPadding, owner, permissionBytes, fileId).slice(0, 5);
  const user = rc4(fileKey, standardPadding);

  const commands = `BT /F1 12 Tf 72 720 Td (${escapePdfString(text)}) Tj ET`;
  const contentNumber = 5;
  const objectKey = md5(
    fileKey,
    Uint8Array.from([contentNumber, 0, 0, 0, 0]),
  ).slice(0, 10);
  const stream = rc4(objectKey, encoder.encode(commands));

  const bodies: Uint8Array[] = [
    encoder.encode("<< /Type /Catalog /Pages 2 0 R >>"),
    encoder.encode("<< /Type /Pages /Kids [4 0 R] /Count 1 >>"),
    encoder.encode("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"),
    encoder.encode(
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents 5 0 R >>",
    ),
    concatenate([
      encoder.encode(`<< /Length ${stream.byteLength} >>\nstream\n`),
      stream,
      encoder.encode("\nendstream"),
    ]),
    encoder.encode(
      `<< /Filter /Standard /V 1 /R 2 /P ${permissions} /O <${hexOf(owner)}> /U <${hexOf(user)}> >>`,
    ),
  ];
  const parts: Uint8Array[] = [encoder.encode("%PDF-1.4\n")];
  const offsets: number[] = [];
  let length = parts[0]?.byteLength ?? 0;
  bodies.forEach((body, index) => {
    offsets.push(length);
    const object = concatenate([
      encoder.encode(`${index + 1} 0 obj\n`),
      body,
      encoder.encode("\nendobj\n"),
    ]);
    parts.push(object);
    length += object.byteLength;
  });
  const entries = offsets
    .map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`)
    .join("");
  parts.push(encoder.encode(
    `xref\n0 ${bodies.length + 1}\n0000000000 65535 f \n${entries}` +
    `trailer\n<< /Size ${bodies.length + 1} /Root 1 0 R /Encrypt 6 0 R ` +
    `/ID [<${hexOf(fileId)}> <${hexOf(fileId)}>] >>\nstartxref\n${length}\n%%EOF\n`,
  ));
  return concatenate(parts);
}
