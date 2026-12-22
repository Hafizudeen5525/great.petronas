import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

export type CellMatrix = unknown[][];

export interface WorksheetData {
  name: string;
  matrix: CellMatrix;
}

export interface WorkbookData {
  SheetNames: string[];
  Sheets: Record<string, WorksheetData>;
}

export interface ExportSheetSpec {
  name: string;
  matrix: unknown[][];
  colWidths?: number[];
}

interface XmlNode {
  name: string;
  attrs: Record<string, string>;
  children: XmlNode[];
  text: string;
}

function unescapeXml(str: string): string {
  if (!str.includes('&')) return str;
  return str.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos);/g, (_m, ent) => {
    if (ent === 'amp') return '&';
    if (ent === 'lt') return '<';
    if (ent === 'gt') return '>';
    if (ent === 'quot') return '"';
    if (ent === 'apos') return "'";
    if (ent.startsWith('#x') || ent.startsWith('#X')) {
      const code = parseInt(ent.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    }
    if (ent.startsWith('#')) {
      const code = parseInt(ent.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    }
    return '';
  });
}

function localName(tagName: string): string {
  const idx = tagName.indexOf(':');
  return idx >= 0 ? tagName.slice(idx + 1) : tagName;
}

function parseAttributes(rawAttrs: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  let i = 0;
  const len = rawAttrs.length;
  while (i < len) {
    while (i < len && /\s/.test(rawAttrs[i])) i++;
    if (i >= len) break;
    const eqIdx = rawAttrs.indexOf('=', i);
    if (eqIdx === -1) break;
    const keyRaw = rawAttrs.slice(i, eqIdx).trim();
    const key = localName(keyRaw);
    i = eqIdx + 1;
    while (i < len && /\s/.test(rawAttrs[i])) i++;
    if (i >= len) break;
    const quote = rawAttrs[i];
    if (quote === '"' || quote === "'") {
      i++;
      const endQ = rawAttrs.indexOf(quote, i);
      if (endQ === -1) break;
      attrs[key] = unescapeXml(rawAttrs.slice(i, endQ));
      i = endQ + 1;
    } else {
      let end = i;
      while (end < len && !/\s/.test(rawAttrs[end])) end++;
      attrs[key] = unescapeXml(rawAttrs.slice(i, end));
      i = end;
    }
  }
  return attrs;
}

function parseXml(xml: string): XmlNode {
  const root: XmlNode = { name: '#root', attrs: {}, children: [], text: '' };
  const stack: XmlNode[] = [root];
  let pos = 0;
  const len = xml.length;

  while (pos < len) {
    const lt = xml.indexOf('<', pos);
    if (lt === -1) {
      if (pos < len) {
        stack[stack.length - 1].text += unescapeXml(xml.slice(pos));
      }
      break;
    }

    if (lt > pos) {
      stack[stack.length - 1].text += unescapeXml(xml.slice(pos, lt));
    }

    if (xml.startsWith('<!--', lt)) {
      const endComment = xml.indexOf('-->', lt + 4);
      pos = endComment === -1 ? len : endComment + 3;
      continue;
    }

    if (xml.startsWith('<![CDATA[', lt)) {
      const endCdata = xml.indexOf(']]>', lt + 9);
      if (endCdata === -1) {
        stack[stack.length - 1].text += xml.slice(lt + 9);
        break;
      }
      stack[stack.length - 1].text += xml.slice(lt + 9, endCdata);
      pos = endCdata + 3;
      continue;
    }

    if (xml.startsWith('<?', lt)) {
      const endPi = xml.indexOf('?>', lt + 2);
      pos = endPi === -1 ? len : endPi + 2;
      continue;
    }

    if (xml.startsWith('<!', lt)) {
      const endDecl = xml.indexOf('>', lt + 2);
      pos = endDecl === -1 ? len : endDecl + 1;
      continue;
    }

    // Find closing '>' outside quotes
    let gt = lt + 1;
    let inQuote: string | null = null;
    while (gt < len) {
      const ch = xml[gt];
      if (inQuote) {
        if (ch === inQuote) inQuote = null;
      } else if (ch === '"' || ch === "'") {
        inQuote = ch;
      } else if (ch === '>') {
        break;
      }
      gt++;
    }
    if (gt >= len) break;

    const tagContent = xml.slice(lt + 1, gt);
    pos = gt + 1;

    if (tagContent.startsWith('/')) {
      if (stack.length > 1) stack.pop();
      continue;
    }

    const selfClosing = tagContent.endsWith('/');
    const body = selfClosing ? tagContent.slice(0, -1).trim() : tagContent.trim();
    if (!body) continue;

    let spaceIdx = -1;
    for (let k = 0; k < body.length; k++) {
      if (/\s/.test(body[k])) {
        spaceIdx = k;
        break;
      }
    }

    const tagName = localName(spaceIdx === -1 ? body : body.slice(0, spaceIdx));
    const attrs = spaceIdx === -1 ? {} : parseAttributes(body.slice(spaceIdx + 1));

    const node: XmlNode = { name: tagName, attrs, children: [], text: '' };
    stack[stack.length - 1].children.push(node);

    if (!selfClosing) {
      stack.push(node);
    }
  }

  return root;
}

function collectText(node: XmlNode): string {
  if (node.name === 'rPh') return '';
  let out = node.text;
  for (const child of node.children) {
    out += collectText(child);
  }
  return out;
}

function findChild(node: XmlNode, name: string): XmlNode | undefined {
  return node.children.find((c) => c.name === name);
}

function findChildren(node: XmlNode, name: string): XmlNode[] {
  return node.children.filter((c) => c.name === name);
}

function findZipEntry(
  entries: Record<string, Uint8Array>,
  targetPath: string
): Uint8Array | null {
  const norm = targetPath.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
  for (const [k, v] of Object.entries(entries)) {
    if (k.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase() === norm) {
      return v;
    }
  }
  return null;
}

function resolveSheetZipPath(target: string): string {
  const clean = target.replace(/\\/g, '/').replace(/^\/+/, '');
  if (clean.startsWith('xl/')) return clean;
  if (clean.startsWith('../')) return clean.replace(/^\.\.\//, '');
  return `xl/${clean}`;
}

function parseCellRef(ref: string): { row: number; col: number } | null {
  const match = ref.match(/^([A-Za-z]+)(\d+)$/);
  if (!match) return null;
  const colLetters = match[1].toUpperCase();
  const rowNum = parseInt(match[2], 10);
  if (!Number.isFinite(rowNum) || rowNum < 1) return null;

  let col = 0;
  for (let i = 0; i < colLetters.length; i++) {
    col = col * 26 + (colLetters.charCodeAt(i) - 64);
  }
  return { row: rowNum - 1, col: col - 1 };
}

function colIndexToLetter(colIdx: number): string {
  let n = colIdx + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function parseSharedStrings(entries: Record<string, Uint8Array>): string[] {
  const bytes = findZipEntry(entries, 'xl/sharedStrings.xml');
  if (!bytes) return [];
  const root = parseXml(strFromU8(bytes));
  const sst = findChild(root, 'sst');
  if (!sst) return [];

  const strings: string[] = [];
  for (const si of findChildren(sst, 'si')) {
    const runs = findChildren(si, 'r');
    if (runs.length > 0) {
      let combined = '';
      for (const r of runs) {
        for (const t of findChildren(r, 't')) {
          combined += collectText(t);
        }
      }
      strings.push(combined);
    } else {
      const tNodes = findChildren(si, 't');
      if (tNodes.length > 0) {
        strings.push(tNodes.map(collectText).join(''));
      } else {
        strings.push(collectText(si));
      }
    }
  }
  return strings;
}

function parseWorksheetMatrix(
  sheetBytes: Uint8Array,
  sharedStrings: string[]
): CellMatrix {
  const root = parseXml(strFromU8(sheetBytes));
  const ws = findChild(root, 'worksheet') ?? root;
  const sheetData = findChild(ws, 'sheetData');
  if (!sheetData) return [];

  const matrix: CellMatrix = [];
  let fallbackRowIdx = 0;

  for (const rowNode of findChildren(sheetData, 'row')) {
    const rowAttr = rowNode.attrs.r;
    const rowIdx = rowAttr ? parseInt(rowAttr, 10) - 1 : fallbackRowIdx;
    fallbackRowIdx = rowIdx + 1;
    if (rowIdx < 0) continue;

    while (matrix.length <= rowIdx) {
      matrix.push([]);
    }
    const rowArr = matrix[rowIdx];
    let fallbackColIdx = 0;

    for (const cNode of findChildren(rowNode, 'c')) {
      const parsedRef = cNode.attrs.r ? parseCellRef(cNode.attrs.r) : null;
      const colIdx = parsedRef ? parsedRef.col : fallbackColIdx;
      fallbackColIdx = colIdx + 1;
      if (colIdx < 0) continue;

      while (rowArr.length < colIdx) {
        rowArr.push('');
      }

      const cellType = cNode.attrs.t ?? 'n';
      const vNode = findChild(cNode, 'v');
      const vRaw = vNode ? collectText(vNode) : '';

      let value: unknown = '';
      if (cellType === 's') {
        const idx = parseInt(vRaw.trim(), 10);
        value = Number.isFinite(idx) && idx >= 0 && idx < sharedStrings.length
          ? sharedStrings[idx]
          : '';
      } else if (cellType === 'inlineStr') {
        const isNode = findChild(cNode, 'is');
        value = isNode ? collectText(isNode) : '';
      } else if (cellType === 'str') {
        value = vRaw;
      } else if (cellType === 'b') {
        value = vRaw.trim() === '1' || vRaw.trim().toLowerCase() === 'true';
      } else if (cellType === 'e') {
        value = '';
      } else if (cellType === 'd') {
        value = vRaw;
      } else {
        const trimmed = vRaw.trim();
        if (trimmed === '') {
          value = '';
        } else {
          const num = Number(trimmed);
          value = Number.isFinite(num) ? num : vRaw;
        }
      }

      rowArr[colIdx] = value;
    }
  }

  return matrix;
}

function parseCsvText(csvText: string): CellMatrix {
  const clean = csvText.replace(/^\uFEFF/, '');
  const matrix: CellMatrix = [];
  let row: unknown[] = [];
  let field = '';
  let inQuotes = false;

  const pushField = () => {
    const trimmed = field.trim();
    if (trimmed !== '' && /^-?\d+(\.\d+)?$/.test(trimmed)) {
      const n = Number(trimmed);
      row.push(Number.isFinite(n) ? n : field);
    } else {
      row.push(field);
    }
    field = '';
  };

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      pushField();
    } else if (ch === '\r') {
      if (clean[i + 1] === '\n') i++;
      pushField();
      matrix.push(row);
      row = [];
    } else if (ch === '\n') {
      pushField();
      matrix.push(row);
      row = [];
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    pushField();
    matrix.push(row);
  }

  return matrix;
}

export function parseExcelDateSerial(serial: number): {
  y: number;
  m: number;
  d: number;
} | null {
  if (!Number.isFinite(serial) || serial < 0) return null;
  const wholeDays = Math.floor(serial);
  if (wholeDays === 60) {
    return { y: 1900, m: 2, d: 29 };
  }
  const baseUtc = wholeDays < 60 ? Date.UTC(1899, 11, 31) : Date.UTC(1899, 11, 30);
  const dt = new Date(baseUtc + wholeDays * 86_400_000);
  return {
    y: dt.getUTCFullYear(),
    m: dt.getUTCMonth() + 1,
    d: dt.getUTCDate(),
  };
}

export function readWorkbook(buffer: ArrayBuffer): WorkbookData {
  const bytes = new Uint8Array(buffer);

  // Guard against OLE2 binary .xls files
  if (
    bytes.length >= 4 &&
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0
  ) {
    throw new Error(
      'Legacy binary .xls format is not supported. Please save the file as .xlsx or .csv and upload again.'
    );
  }

  // ZIP / OOXML (.xlsx / .xlsm) magic header: PK
  const isZip = bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b;
  if (!isZip) {
    const csvText = new TextDecoder('utf-8').decode(bytes);
    const matrix = parseCsvText(csvText);
    return {
      SheetNames: ['Sheet1'],
      Sheets: {
        Sheet1: { name: 'Sheet1', matrix },
      },
    };
  }

  const entries = unzipSync(bytes);
  const wbBytes = findZipEntry(entries, 'xl/workbook.xml');
  if (!wbBytes) {
    throw new Error('Invalid Excel workbook: missing xl/workbook.xml.');
  }

  const relMap = new Map<string, string>();
  const relBytes = findZipEntry(entries, 'xl/_rels/workbook.xml.rels');
  if (relBytes) {
    const relRoot = parseXml(strFromU8(relBytes));
    const relsNode = findChild(relRoot, 'Relationships') ?? relRoot;
    for (const rel of findChildren(relsNode, 'Relationship')) {
      const id = rel.attrs.Id;
      const target = rel.attrs.Target;
      if (id && target) {
        relMap.set(id, resolveSheetZipPath(target));
      }
    }
  }

  const sharedStrings = parseSharedStrings(entries);
  const wbRoot = parseXml(strFromU8(wbBytes));
  const wbNode = findChild(wbRoot, 'workbook') ?? wbRoot;
  const sheetsNode = findChild(wbNode, 'sheets');

  const SheetNames: string[] = [];
  const Sheets: Record<string, WorksheetData> = {};

  if (sheetsNode) {
    const sheetEls = findChildren(sheetsNode, 'sheet');
    sheetEls.forEach((sEl, index) => {
      const sheetName = sEl.attrs.name || `Sheet${index + 1}`;
      const rId = sEl.attrs.id ?? '';
      const sheetPath =
        (rId && relMap.get(rId)) || `xl/worksheets/sheet${index + 1}.xml`;
      const sheetBytes = findZipEntry(entries, sheetPath);
      const matrix = sheetBytes ? parseWorksheetMatrix(sheetBytes, sharedStrings) : [];

      SheetNames.push(sheetName);
      Sheets[sheetName] = { name: sheetName, matrix };
    });
  }

  return { SheetNames, Sheets };
}

export function sheetToMatrix(sheet: WorksheetData | undefined): CellMatrix {
  return sheet?.matrix ?? [];
}

function escapeXmlValue(str: string): string {
  // Strip illegal XML 1.0 control characters
  const safe = str.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  return safe
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function sanitizeSheetName(name: string, fallbackIndex: number): string {
  const cleaned = name
    .replace(/[\\/*?:[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 31);
  return cleaned || `Sheet${fallbackIndex + 1}`;
}

export function buildXlsxBytes(sheets: ExportSheetSpec[]): Uint8Array {
  const usedNames = new Set<string>();
  const normalizedSheets = sheets.map((s, idx) => {
    let base = sanitizeSheetName(s.name, idx);
    let candidate = base;
    let suffix = 2;
    while (usedNames.has(candidate.toLowerCase())) {
      const tag = ` (${suffix++})`;
      candidate = `${base.slice(0, 31 - tag.length)}${tag}`;
    }
    usedNames.add(candidate.toLowerCase());
    return { ...s, safeName: candidate };
  });

  const sharedStringIndex = new Map<string, number>();
  const sharedStrings: string[] = [];
  const internString = (text: string): number => {
    const existing = sharedStringIndex.get(text);
    if (existing !== undefined) return existing;
    const idx = sharedStrings.length;
    sharedStrings.push(text);
    sharedStringIndex.set(text, idx);
    return idx;
  };

  const sheetXmlFiles: Record<string, Uint8Array> = {};

  normalizedSheets.forEach((sheet, idx) => {
    const colsXml =
      sheet.colWidths && sheet.colWidths.length > 0
        ? `<cols>${sheet.colWidths
            .map(
              (w, cIdx) =>
                `<col min="${cIdx + 1}" max="${cIdx + 1}" width="${w}" customWidth="1"/>`
            )
            .join('')}</cols>`
        : '';

    const rowsXml: string[] = [];
    for (let r = 0; r < sheet.matrix.length; r++) {
      const row = sheet.matrix[r];
      if (!row || row.length === 0) continue;

      const cellsXml: string[] = [];
      for (let c = 0; c < row.length; c++) {
        const raw = row[c];
        if (raw === null || raw === undefined || raw === '') continue;

        const ref = `${colIndexToLetter(c)}${r + 1}`;
        if (typeof raw === 'number' && Number.isFinite(raw)) {
          cellsXml.push(`<c r="${ref}"><v>${raw}</v></c>`);
        } else if (typeof raw === 'boolean') {
          cellsXml.push(`<c r="${ref}" t="b"><v>${raw ? 1 : 0}</v></c>`);
        } else {
          const sIdx = internString(String(raw));
          cellsXml.push(`<c r="${ref}" t="s"><v>${sIdx}</v></c>`);
        }
      }

      if (cellsXml.length > 0) {
        rowsXml.push(`<row r="${r + 1}">${cellsXml.join('')}</row>`);
      }
    }

    const wsXml =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
      colsXml +
      `<sheetData>${rowsXml.join('')}</sheetData>` +
      `</worksheet>`;

    sheetXmlFiles[`xl/worksheets/sheet${idx + 1}.xml`] = strToU8(wsXml);
  });

  const sstXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${sharedStrings.length}" uniqueCount="${sharedStrings.length}">` +
    sharedStrings
      .map((s) => `<si><t xml:space="preserve">${escapeXmlValue(s)}</t></si>`)
      .join('') +
    `</sst>`;

  const stylesXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>` +
    `<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>` +
    `<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>` +
    `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
    `<cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs>` +
    `</styleSheet>`;

  const workbookXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<sheets>${normalizedSheets
      .map(
        (s, idx) =>
          `<sheet name="${escapeXmlValue(s.safeName)}" sheetId="${idx + 1}" r:id="rId${idx + 1}"/>`
      )
      .join('')}</sheets>` +
    `</workbook>`;

  const workbookRelsXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    normalizedSheets
      .map(
        (_s, idx) =>
          `<Relationship Id="rId${idx + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${idx + 1}.xml"/>`
      )
      .join('') +
    `<Relationship Id="rId${normalizedSheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>` +
    `<Relationship Id="rId${normalizedSheets.length + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
    `</Relationships>`;

  const rootRelsXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
    `</Relationships>`;

  const contentTypesXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
    normalizedSheets
      .map(
        (_s, idx) =>
          `<Override PartName="/xl/worksheets/sheet${idx + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
      )
      .join('') +
    `<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>` +
    `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
    `</Types>`;

  return zipSync({
    '[Content_Types].xml': strToU8(contentTypesXml),
    '_rels/.rels': strToU8(rootRelsXml),
    'xl/workbook.xml': strToU8(workbookXml),
    'xl/_rels/workbook.xml.rels': strToU8(workbookRelsXml),
    'xl/sharedStrings.xml': strToU8(sstXml),
    'xl/styles.xml': strToU8(stylesXml),
    ...sheetXmlFiles,
  });
}

export function downloadXlsxWorkbook(
  filename: string,
  sheets: ExportSheetSpec[]
): void {
  const bytes = buildXlsxBytes(sheets);
  const blob = new Blob([bytes.buffer as ArrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
