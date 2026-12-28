import { readWorkbook, sheetToMatrix } from './xlsxLite';

export type AiAttachmentKind = 'image' | 'text';

export interface AiAttachment {
  id: string;
  name: string;
  mimeType: string;
  kind: AiAttachmentKind;
  sizeBytes: number;
  /** For images: base64 data URL (data:image/...;base64,...) */
  dataUrl?: string;
  /** For spreadsheets/documents/tables: extracted plain text / Markdown table */
  textContent?: string;
  /** Optional short badge label e.g. "2 sheets · 45 rows" or "128 KB" */
  metaLabel?: string;
}

export const MAX_ATTACHMENTS_PER_MESSAGE = 5;
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
export const MAX_DOC_BYTES = 8 * 1024 * 1024;
export const MAX_TEXT_EXTRACT_CHARS = 24_000;

const ALLOWED_IMAGE_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

const TEXT_EXTENSIONS = new Set([
  'txt',
  'md',
  'markdown',
  'csv',
  'tsv',
  'json',
  'log',
  'yaml',
  'yml',
  'xml',
]);

function makeId(): string {
  return `att_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function escapeMdCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  const str = String(value).replace(/\r?\n/g, ' ').replace(/\|/g, '\\|').trim();
  return str.slice(0, 120);
}

function matrixToMarkdownTable(matrix: unknown[][], maxRows = 120, maxCols = 24): {
  markdown: string;
  rowCount: number;
  truncated: boolean;
} {
  const nonEmpty = matrix.filter(
    (row) => Array.isArray(row) && row.some((c) => c !== null && c !== undefined && String(c).trim() !== '')
  );
  if (nonEmpty.length === 0) {
    return { markdown: '(empty sheet)', rowCount: 0, truncated: false };
  }

  const colCount = Math.min(
    maxCols,
    Math.max(1, ...nonEmpty.map((r) => (Array.isArray(r) ? r.length : 0)))
  );
  const truncated = nonEmpty.length > maxRows;
  const rowsToUse = nonEmpty.slice(0, maxRows);

  const headerCells = Array.from({ length: colCount }, (_, i) =>
    escapeMdCell(rowsToUse[0][i] ?? '') || `Col ${i + 1}`
  );
  const sepCells = headerCells.map(() => '---');
  const lines = [
    `| ${headerCells.join(' | ')} |`,
    `| ${sepCells.join(' | ')} |`,
  ];

  for (let r = 1; r < rowsToUse.length; r++) {
    const row = Array.from({ length: colCount }, (_, i) => escapeMdCell(rowsToUse[r][i] ?? ''));
    lines.push(`| ${row.join(' | ')} |`);
  }

  if (truncated) {
    lines.push(`\n_(Showing first ${maxRows} of ${nonEmpty.length} non-empty rows.)_`);
  }

  return { markdown: lines.join('\n'), rowCount: nonEmpty.length, truncated };
}

function parseDelimitedText(text: string, delimiter: ',' | '\t'): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"' && delimiter === ',') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && next === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

/** Detects multi-line tab-separated text pasted from Excel / Google Sheets and converts to a Markdown table. */
export function tryConvertPastedTableToMarkdown(pasted: string): string | null {
  const trimmed = pasted.replace(/\r\n/g, '\n').trim();
  if (!trimmed.includes('\t') || !trimmed.includes('\n')) return null;

  const lines = trimmed.split('\n').filter((l) => l.trim().length > 0);
  if (lines.length < 2 || lines.length > 200) return null;

  const tabCounts = lines.map((l) => (l.match(/\t/g) ?? []).length);
  const firstTabs = tabCounts[0];
  if (firstTabs < 1) return null;

  const consistent = tabCounts.filter((c) => c === firstTabs).length >= Math.ceil(lines.length * 0.7);
  if (!consistent) return null;

  const matrix = parseDelimitedText(trimmed, '\t');
  const { markdown } = matrixToMarkdownTable(matrix, 120, 24);
  return markdown;
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Failed to read image data.'));
    };
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
}

async function compressImageIfNeeded(file: File): Promise<{ dataUrl: string; sizeBytes: number; mimeType: string }> {
  const rawUrl = await fileToDataUrl(file);
  // Keep animated GIFs or compact images intact
  if (file.type === 'image/gif' || file.size <= 1_200_000) {
    return { dataUrl: rawUrl, sizeBytes: file.size, mimeType: file.type };
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 1600;
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        const scale = Math.min(maxDim / width, maxDim / height);
        width = Math.round(width * scale);
        height = Math.round(height * scale);
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve({ dataUrl: rawUrl, sizeBytes: file.size, mimeType: file.type });
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      const outUrl = canvas.toDataURL('image/jpeg', 0.86);
      const approxBytes = Math.round(((outUrl.length - outUrl.indexOf(',') - 1) * 3) / 4);
      resolve({ dataUrl: outUrl, sizeBytes: approxBytes, mimeType: 'image/jpeg' });
    };
    img.onerror = () => resolve({ dataUrl: rawUrl, sizeBytes: file.size, mimeType: file.type });
    img.src = rawUrl;
  });
}

export async function parseFileForAiAttachment(file: File): Promise<AiAttachment> {
  const ext = (file.name.split('.').pop() || '').toLowerCase();

  // Images (PNG, JPEG, WebP, GIF)
  if (ALLOWED_IMAGE_TYPES.has(file.type)) {
    if (file.size > MAX_IMAGE_BYTES * 2.5) {
      throw new Error(`Image "${file.name}" is too large. Please attach an image under 10 MB.`);
    }
    const processed = await compressImageIfNeeded(file);
    if (processed.sizeBytes > MAX_IMAGE_BYTES) {
      throw new Error(`Image "${file.name}" exceeds the 4 MB upload limit after compression.`);
    }
    return {
      id: makeId(),
      name: file.name || 'pasted-image.png',
      mimeType: processed.mimeType,
      kind: 'image',
      sizeBytes: processed.sizeBytes,
      dataUrl: processed.dataUrl,
      metaLabel: formatBytes(processed.sizeBytes),
    };
  }

  if (file.size > MAX_DOC_BYTES) {
    throw new Error(`Document "${file.name}" exceeds the 8 MB limit.`);
  }

  // Excel Workbooks (.xlsx) using existing lightweight parser
  if (ext === 'xlsx') {
    const buffer = await file.arrayBuffer();
    const workbook = readWorkbook(buffer);
    if (!workbook.SheetNames.length) {
      throw new Error(`"${file.name}" does not contain any readable sheets.`);
    }
    const sheetNames = workbook.SheetNames.slice(0, 4);
    const sections: string[] = [];
    let totalRows = 0;

    for (const sName of sheetNames) {
      const matrix = sheetToMatrix(workbook.Sheets[sName]);
      const { markdown, rowCount } = matrixToMarkdownTable(matrix, 100, 22);
      totalRows += rowCount;
      sections.push(`### Sheet: ${sName}\n${markdown}`);
    }

    if (workbook.SheetNames.length > 4) {
      sections.push(`_(Note: Showing first 4 of ${workbook.SheetNames.length} sheets.)_`);
    }

    const textContent = sections.join('\n\n').slice(0, MAX_TEXT_EXTRACT_CHARS);
    return {
      id: makeId(),
      name: file.name,
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      kind: 'text',
      sizeBytes: file.size,
      textContent,
      metaLabel: `${sheetNames.length} sheet${sheetNames.length === 1 ? '' : 's'} · ${totalRows} rows`,
    };
  }

  // CSV / TSV tables
  if (ext === 'csv' || ext === 'tsv' || file.type === 'text/csv' || file.type === 'text/tab-separated-values') {
    const raw = await file.text();
    const delimiter: ',' | '\t' = ext === 'tsv' || file.type === 'text/tab-separated-values' ? '\t' : ',';
    const matrix = parseDelimitedText(raw, delimiter);
    const { markdown, rowCount } = matrixToMarkdownTable(matrix, 150, 24);
    return {
      id: makeId(),
      name: file.name,
      mimeType: delimiter === '\t' ? 'text/tab-separated-values' : 'text/csv',
      kind: 'text',
      sizeBytes: file.size,
      textContent: markdown.slice(0, MAX_TEXT_EXTRACT_CHARS),
      metaLabel: `${rowCount} rows`,
    };
  }

  // Plain-text / structured documents
  if (TEXT_EXTENSIONS.has(ext) || file.type.startsWith('text/')) {
    const raw = (await file.text()).trim();
    if (!raw) {
      throw new Error(`"${file.name}" appears to be empty.`);
    }
    const truncated = raw.length > MAX_TEXT_EXTRACT_CHARS;
    const textContent = truncated
      ? `${raw.slice(0, MAX_TEXT_EXTRACT_CHARS)}\n\n_(Truncated to first ${MAX_TEXT_EXTRACT_CHARS.toLocaleString()} characters.)_`
      : raw;
    return {
      id: makeId(),
      name: file.name,
      mimeType: file.type || 'text/plain',
      kind: 'text',
      sizeBytes: file.size,
      textContent,
      metaLabel: formatBytes(file.size),
    };
  }

  if (ext === 'pdf' || file.type === 'application/pdf') {
    throw new Error(
      'Direct PDF binary parsing is not supported yet — please paste the relevant PDF text/table or attach a screenshot image of the page.'
    );
  }

  throw new Error(
    `Unsupported file "${file.name}". Attach images (PNG, JPEG, WebP, GIF), Excel (.xlsx), CSV, TSV, or text/Markdown/JSON documents.`
  );
}
