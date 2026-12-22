export type RemarkTone = 'pos' | 'neg';

export interface RemarkSpan {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  tone?: RemarkTone;
}

export interface RemarkLine {
  bullet?: boolean;
  spans: RemarkSpan[];
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function detectToneFromElement(el: Element): RemarkTone | undefined {
  const dataTone = el.getAttribute('data-tone');
  if (dataTone === 'pos' || dataTone === 'neg') return dataTone;

  const colorAttr = (el.getAttribute('color') ?? '').toLowerCase();
  const styleAttr = (el.getAttribute('style') ?? '').toLowerCase();
  const combined = `${colorAttr} ${styleAttr}`;
  if (
    combined.includes('#007a76') ||
    combined.includes('#00a19c') ||
    combined.includes('rgb(0, 122, 118)') ||
    combined.includes('rgb(0, 161, 156)')
  ) {
    return 'pos';
  }
  if (
    combined.includes('#dc2626') ||
    combined.includes('rgb(220, 38, 38)') ||
    combined.includes('red')
  ) {
    return 'neg';
  }
  return undefined;
}

function mergeStyle(
  base: Omit<RemarkSpan, 'text'>,
  el: Element
): Omit<RemarkSpan, 'text'> {
  const tag = el.tagName.toLowerCase();
  const next: Omit<RemarkSpan, 'text'> = { ...base };

  if (tag === 'strong' || tag === 'b') next.bold = true;
  if (tag === 'em' || tag === 'i') next.italic = true;
  if (tag === 'u') next.underline = true;

  const style = (el.getAttribute('style') ?? '').toLowerCase();
  if (style.includes('font-weight: bold') || style.includes('font-weight: 700') || style.includes('font-weight: 600')) {
    next.bold = true;
  }
  if (style.includes('font-style: italic')) {
    next.italic = true;
  }
  if (style.includes('text-decoration') && style.includes('underline')) {
    next.underline = true;
  }

  const tone = detectToneFromElement(el);
  if (tone) next.tone = tone;

  return next;
}

function pushSpan(target: RemarkSpan[], span: RemarkSpan) {
  if (!span.text) return;
  const last = target[target.length - 1];
  if (
    last &&
    Boolean(last.bold) === Boolean(span.bold) &&
    Boolean(last.italic) === Boolean(span.italic) &&
    Boolean(last.underline) === Boolean(span.underline) &&
    last.tone === span.tone
  ) {
    last.text += span.text;
    return;
  }
  target.push(span);
}

export function parseRemarkLines(raw: string): RemarkLine[] {
  const input = String(raw ?? '').trim();
  if (!input) return [];

  if (typeof DOMParser === 'undefined') {
    return input
      .split(/\r?\n/)
      .map((line) => ({
        bullet: /^\s*[-•*]\s+/.test(line),
        spans: [{ text: line.replace(/^\s*[-•*]\s+/, '') }],
      }))
      .filter((l) => l.spans.some((s) => s.text.length > 0));
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(input, 'text/html');
  const lines: RemarkLine[] = [];
  let current: RemarkLine = { spans: [] };

  const flushLine = () => {
    if (current.spans.some((s) => s.text.length > 0) || current.bullet) {
      lines.push(current);
    }
    current = { spans: [] };
  };

  const walk = (node: Node, style: Omit<RemarkSpan, 'text'>) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = (node.textContent ?? '').replace(/\r/g, '');
      const parts = text.split('\n');
      parts.forEach((part, idx) => {
        if (idx > 0) flushLine();
        if (part) pushSpan(current.spans, { text: part, ...style });
      });
      return;
    }

    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as Element;
    const tag = el.tagName.toLowerCase();

    if (tag === 'script' || tag === 'style' || tag === 'iframe' || tag === 'object') {
      return;
    }

    if (tag === 'br') {
      flushLine();
      return;
    }

    const nextStyle = mergeStyle(style, el);

    if (tag === 'li') {
      flushLine();
      current = { bullet: true, spans: [] };
      el.childNodes.forEach((child) => walk(child, nextStyle));
      flushLine();
      return;
    }

    if (tag === 'ul' || tag === 'ol') {
      flushLine();
      el.childNodes.forEach((child) => walk(child, nextStyle));
      flushLine();
      return;
    }

    if (tag === 'p' || tag === 'div') {
      if (current.spans.length > 0) flushLine();
      el.childNodes.forEach((child) => walk(child, nextStyle));
      flushLine();
      return;
    }

    el.childNodes.forEach((child) => walk(child, nextStyle));
  };

  doc.body.childNodes.forEach((child) => walk(child, {}));
  flushLine();

  return lines.filter((line) => line.spans.some((s) => s.text.trim().length > 0));
}

function renderSpanHtml(span: RemarkSpan): string {
  let out = escapeHtml(span.text);
  if (span.underline) out = `<u>${out}</u>`;
  if (span.italic) out = `<em>${out}</em>`;
  if (span.bold) out = `<strong>${out}</strong>`;
  if (span.tone === 'pos') out = `<span data-tone="pos">${out}</span>`;
  else if (span.tone === 'neg') out = `<span data-tone="neg">${out}</span>`;
  return out;
}

export function sanitizeRemarkHtml(raw: string): string {
  const lines = parseRemarkLines(raw);
  if (lines.length === 0) return '';

  const parts: string[] = [];
  let inList = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const inner = line.spans.map(renderSpanHtml).join('');
    if (line.bullet) {
      if (!inList) {
        parts.push('<ul>');
        inList = true;
      }
      parts.push(`<li>${inner}</li>`);
    } else {
      if (inList) {
        parts.push('</ul>');
        inList = false;
      }
      if (parts.length > 0 && !parts[parts.length - 1].endsWith('</ul>')) {
        parts.push('<br />');
      }
      parts.push(inner);
    }
  }

  if (inList) parts.push('</ul>');
  return parts.join('');
}

export function remarkLinesToPlainText(lines: RemarkLine[]): string {
  return lines
    .map((line) => {
      const text = line.spans.map((s) => s.text).join('').trim();
      return line.bullet ? `• ${text}` : text;
    })
    .filter(Boolean)
    .join(' ');
}
