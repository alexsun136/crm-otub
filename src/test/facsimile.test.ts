import { describe, expect, it } from "vitest";
import { strFromU8, strToU8, unzipSync, zipSync, zlibSync } from "fflate";
import { crc32, fillDocx, inspectTemplate, isCompletePng, pngSize } from "@/lib/docx-template";
import { facsimileAllowed, facsimileProblem } from "@/lib/organization";

// The first 24 bytes of a PNG are enough to read its size: 200 × 100 pixels here.
const png = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 200,
  0, 0, 0, 100, 8, 6, 0, 0, 0,
]);
const paragraph = (text: string) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`;
const template = (body: string) =>
  zipSync({
    "[Content_Types].xml": strToU8(
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>',
    ),
    "word/_rels/document.xml.rels": strToU8(
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="x" Target="styles.xml"/></Relationships>',
    ),
    "word/document.xml": strToU8(`<w:document><w:body>${body}</w:body></w:document>`),
  });
const text = (file: Uint8Array, name: string) =>
  strFromU8(unzipSync(file)[name] ?? new Uint8Array());

describe("who may use the signature and stamp", () => {
  it("lets an administrator in always and anyone else only with the mark", () => {
    expect(facsimileAllowed({ role: "admin", facsimile: false })).toBe(true);
    expect(facsimileAllowed({ role: "manager", facsimile: false })).toBe(false);
    expect(facsimileAllowed({ role: "leader", facsimile: false })).toBe(false);
    expect(facsimileAllowed({ role: "manager", facsimile: true })).toBe(true);
    expect(facsimileAllowed(null)).toBe(false);
  });
  it("explains why a document cannot be stamped", () => {
    expect(facsimileProblem(["contract.number"], { signature: true, stamp: true })).toContain(
      "В шаблоне нет мест",
    );
    expect(
      facsimileProblem(["uc.signature", "uc.stamp"], { signature: true, stamp: false }),
    ).toContain("печать организации");
    expect(facsimileProblem(["uc.stamp"], { signature: false, stamp: true })).toBe("");
    expect(facsimileProblem(["uc.signature", "uc.stamp"], { signature: true, stamp: true })).toBe(
      "",
    );
  });
});

describe("signature and stamp in a Word file", () => {
  const body =
    paragraph("Директор {{uc.signature}} ____ {{uc.director}}") +
    paragraph("{{uc.stamp}}") +
    paragraph("М.П. {{uc.stamp}}");
  it("accepts the picture variables in a template", () => {
    expect(inspectTemplate(template(body))).toMatchObject({ ok: true, unknown: [] });
  });
  it("leaves no trace of them by default", () => {
    const file = fillDocx(template(body), { "uc.director": "Иванов И. И." }, []);
    const xml = text(file, "word/document.xml");
    expect(xml).not.toContain("{{");
    expect(xml).not.toContain("<w:drawing>");
    expect(xml).toContain("Директор  ____ Иванов И. И.");
    expect(Object.keys(unzipSync(file)).some((name) => name.startsWith("word/media/"))).toBe(false);
    // The paragraph that held only the stamp stays, so the layout is the same with and without it.
    expect(xml.match(/<w:p>/g)).toHaveLength(3);
  });
  it("puts the pictures where the variables stood, at the width from the organisation card", () => {
    const file = fillDocx(
      template(body),
      { "uc.director": "Иванов И. И." },
      [],
      [
        { key: "uc.signature", data: png, widthMm: 40 },
        { key: "uc.stamp", data: png, widthMm: 42 },
      ],
    );
    const xml = text(file, "word/document.xml");
    const parts = unzipSync(file);
    expect(xml).not.toContain("{{");
    expect(xml.match(/<w:drawing>/g)).toHaveLength(3);
    expect(xml.match(/<w:p>/g)).toHaveLength(3);
    // 42 mm wide, height follows the 2:1 picture.
    expect(xml).toContain('<wp:extent cx="1512000" cy="756000"/>');
    expect(xml).toContain('<wp:extent cx="1440000" cy="720000"/>');
    // By default a picture is centred on its line; the card may raise or lower it.
    expect(xml).toContain("<wp:posOffset>-378000</wp:posOffset>");
    expect(
      text(
        fillDocx(template(body), {}, [], [{ key: "uc.stamp", data: png, widthMm: 42, rise: 0.35 }]),
        "word/document.xml",
      ),
    ).toContain("<wp:posOffset>-264600</wp:posOffset>");
    const ids = [...xml.matchAll(/<wp:docPr id="(\d+)"/g)].map((match) => match[1]);
    expect(new Set(ids).size).toBe(3);
    expect(parts["word/media/crm-picture-1.png"]).toEqual(png);
    expect(parts["word/media/crm-picture-2.png"]).toEqual(png);
    const rels = text(file, "word/_rels/document.xml.rels");
    expect(rels).toContain('Id="rId1"');
    expect(rels).toContain(
      'Id="rIdCrmPicture2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/crm-picture-2.png"',
    );
    expect(text(file, "[Content_Types].xml")).toContain(
      '<Default Extension="png" ContentType="image/png"/>',
    );
  });
  it("reads the size of a PNG and rejects other files", () => {
    expect(pngSize(png)).toEqual({ width: 200, height: 100 });
    expect(pngSize(strToU8("not a picture, just some text here"))).toBeNull();
  });
});

describe("an uploaded picture must be a whole PNG", () => {
  const chunk = (type: string, body: Uint8Array) => {
    const out = new Uint8Array(12 + body.length);
    const view = new DataView(out.buffer);
    view.setUint32(0, body.length);
    out.set(strToU8(type), 4);
    out.set(body, 8);
    view.setUint32(8 + body.length, crc32(out.subarray(4, 8 + body.length)));
    return out;
  };
  const join = (...parts: Uint8Array[]) => {
    const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
    let at = 0;
    for (const part of parts) {
      out.set(part, at);
      at += part.length;
    }
    return out;
  };
  const head = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  // One transparent pixel.
  const whole = join(
    head,
    chunk("IHDR", new Uint8Array([0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0])),
    chunk("IDAT", zlibSync(new Uint8Array([0, 0, 0, 0, 0]))),
    chunk("IEND", new Uint8Array()),
  );
  it("accepts a complete file", () => {
    expect(isCompletePng(whole)).toBe(true);
  });
  it("rejects a cut-off file, a damaged block and a header without picture data", () => {
    expect(isCompletePng(png)).toBe(false);
    expect(isCompletePng(whole.subarray(0, whole.length - 5))).toBe(false);
    const damaged = whole.slice();
    damaged[40] = (damaged[40] ?? 0) ^ 0xff;
    expect(isCompletePng(damaged)).toBe(false);
    expect(
      isCompletePng(
        join(
          head,
          chunk("IHDR", new Uint8Array([0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0])),
          chunk("IEND", new Uint8Array()),
        ),
      ),
    ).toBe(false);
  });
});
