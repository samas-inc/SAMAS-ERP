type Sheet = { name: string; rows: unknown[][] };

function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff;
  for (const byte of bytes) { crc ^= byte; for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0); }
  return (crc ^ 0xffffffff) >>> 0;
}
function columnName(index: number) { let name = ""; for (index++; index > 0; index = Math.floor((index - 1) / 26)) name = String.fromCharCode(65 + (index - 1) % 26) + name; return name; }
function escapeXml(value: unknown) { return String(value ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("\r", "&#13;"); }
function makeZip(files: [string, string][]) {
  const encoder = new TextEncoder(), local: Uint8Array[] = [], central: Uint8Array[] = [];
  let offset = 0;
  const write = (array: Uint8Array, position: number, value: number, size: number) => { for (let i = 0; i < size; i++) array[position + i] = (value >>> (8 * i)) & 255; };
  for (const [filename, content] of files) {
    const name = encoder.encode(filename), data = encoder.encode(content), crc = crc32(data), header = new Uint8Array(30 + name.length), view = new DataView(header.buffer);
    write(header, 0, 0x04034b50, 4); view.setUint16(4, 20, true); view.setUint16(6, 0, true); view.setUint16(8, 0, true); view.setUint16(10, 0, true); view.setUint16(12, 33, true); view.setUint32(14, crc, true); view.setUint32(18, data.length, true); view.setUint32(22, data.length, true); view.setUint16(26, name.length, true); view.setUint16(28, 0, true); header.set(name, 30); local.push(header, data);
    const directory = new Uint8Array(46 + name.length), dir = new DataView(directory.buffer);
    write(directory, 0, 0x02014b50, 4); dir.setUint16(4, 20, true); dir.setUint16(6, 20, true); dir.setUint16(8, 0, true); dir.setUint16(10, 0, true); dir.setUint16(12, 0, true); dir.setUint16(14, 33, true); dir.setUint32(16, crc, true); dir.setUint32(20, data.length, true); dir.setUint32(24, data.length, true); dir.setUint16(28, name.length, true); dir.setUint16(30, 0, true); dir.setUint16(32, 0, true); dir.setUint16(34, 0, true); dir.setUint16(36, 0, true); dir.setUint32(38, 0, true); dir.setUint32(42, offset, true); directory.set(name, 46); central.push(directory); offset += header.length + data.length;
  }
  const centralLength = central.reduce((sum, part) => sum + part.length, 0), end = new Uint8Array(22), view = new DataView(end.buffer);
  write(end, 0, 0x06054b50, 4); view.setUint16(4, 0, true); view.setUint16(6, 0, true); view.setUint16(8, files.length, true); view.setUint16(10, files.length, true); view.setUint32(12, centralLength, true); view.setUint32(16, offset, true); view.setUint16(20, 0, true);
  const parts = [...local, ...central, end].map((part) => part.buffer.slice(part.byteOffset, part.byteOffset + part.byteLength) as ArrayBuffer);
  return new Blob(parts, { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}

export function buildLoonaWorkbook(sheets: Sheet[]) {
  const mainNs = "http://schemas.openxmlformats.org/spreadsheetml/2006/main", relNs = "http://schemas.openxmlformats.org/officeDocument/2006/relationships", packageNs = "http://schemas.openxmlformats.org/package/2006/relationships";
  const files: [string, string][] = [
    ["[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, index) => `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`],
    ["_rels/.rels", `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="${packageNs}"><Relationship Id="rId1" Type="${relNs}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ["xl/workbook.xml", `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="${mainNs}" xmlns:r="${relNs}"><sheets>${sheets.map((sheet, index) => `<sheet name="${escapeXml(sheet.name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join("")}</sheets></workbook>`],
    ["xl/_rels/workbook.xml.rels", `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="${packageNs}">${sheets.map((_, index) => `<Relationship Id="rId${index + 1}" Type="${relNs}/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="${relNs}/styles" Target="styles.xml"/></Relationships>`],
    ["xl/styles.xml", `<?xml version="1.0" encoding="UTF-8"?><styleSheet xmlns="${mainNs}"><fonts count="2"><font><sz val="11"/><name val="Arial"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Arial"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF14243B"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`],
  ];
  sheets.forEach((sheet, index) => {
    const rows = sheet.rows || [], headers = rows[0] || [], cols = headers.map((heading, column) => `<col min="${column + 1}" max="${column + 1}" width="${/Adres$|Bildirilen Arıza|Yapılan İşlem|Arıza Sebebi|Sonuç|Test/.test(String(heading)) ? 48 : /Kimliği|Anahtarı|Zamanı|Seri Nu/.test(String(heading)) ? 31 : 23}" customWidth="1"/>`).join("");
    const body = rows.map((row, rowIndex) => `<row r="${rowIndex + 1}"${rowIndex === 0 ? " ht=\"32\" customHeight=\"1\"" : ""}>${row.map((value, columnIndex) => { const cell = `${columnName(columnIndex)}${rowIndex + 1}`; return typeof value === "number" && Number.isFinite(value) ? `<c r="${cell}" s="2"><v>${value}</v></c>` : `<c r="${cell}" s="${rowIndex === 0 ? 1 : 0}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`; }).join("")}</row>`).join("");
    const lastCell = `${columnName(Math.max(0, headers.length - 1))}${rows.length}`;
    files.push([`xl/worksheets/sheet${index + 1}.xml`, `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="${mainNs}"><dimension ref="A1:${lastCell}"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="18"/><cols>${cols}</cols><sheetData>${body}</sheetData><autoFilter ref="A1:${lastCell}"/></worksheet>`]);
  });
  return makeZip(files);
}
