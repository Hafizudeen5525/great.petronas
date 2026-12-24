import React, { useEffect, useRef, useState } from 'react';
import {
  Bold,
  Italic,
  Underline,
  List,
  RemoveFormatting,
  Check,
} from 'lucide-react';
import {
  RemarkLine,
  RemarkSpan,
  parseRemarkLines,
  sanitizeRemarkHtml,
} from '../utils/remarkFormatting';

interface FormattedRemarkContentProps {
  value: string;
  className?: string;
}

function renderSpanNode(span: RemarkSpan, key: number) {
  let content: React.ReactNode = span.text;
  if (span.underline) content = <u>{content}</u>;
  if (span.italic) content = <em>{content}</em>;
  if (span.bold) content = <strong className="font-bold">{content}</strong>;

  const toneClass =
    span.tone === 'pos'
      ? 'text-[#007A76] font-semibold tabular-nums'
      : span.tone === 'neg'
        ? 'text-red-600 font-semibold tabular-nums'
        : '';

  return (
    <span key={key} className={toneClass || undefined}>
      {content}
    </span>
  );
}

export const FormattedRemarkContent: React.FC<FormattedRemarkContentProps> = ({
  value,
  className = 'mt-1 text-sm text-slate-700 leading-relaxed space-y-1',
}) => {
  const lines = parseRemarkLines(value);
  if (lines.length === 0) return null;

  const blocks: Array<{ type: 'bullets'; items: RemarkLine[] } | { type: 'para'; line: RemarkLine }> = [];

  for (const line of lines) {
    if (line.bullet) {
      const prev = blocks[blocks.length - 1];
      if (prev && prev.type === 'bullets') {
        prev.items.push(line);
      } else {
        blocks.push({ type: 'bullets', items: [line] });
      }
    } else {
      blocks.push({ type: 'para', line });
    }
  }

  return (
    <div className={className}>
      {blocks.map((block, bIdx) => {
        if (block.type === 'bullets') {
          return (
            <ul key={bIdx} className="list-disc pl-5 space-y-0.5">
              {block.items.map((item, iIdx) => (
                <li key={iIdx}>
                  {item.spans.map((span, sIdx) => renderSpanNode(span, sIdx))}
                </li>
              ))}
            </ul>
          );
        }
        return (
          <p key={bIdx}>
            {block.line.spans.map((span, sIdx) => renderSpanNode(span, sIdx))}
          </p>
        );
      })}
    </div>
  );
};

function appendSpanElement(parent: HTMLElement, span: RemarkSpan) {
  let node: Node = document.createTextNode(span.text);

  if (span.underline) {
    const u = document.createElement('u');
    u.appendChild(node);
    node = u;
  }
  if (span.italic) {
    const em = document.createElement('em');
    em.appendChild(node);
    node = em;
  }
  if (span.bold) {
    const strong = document.createElement('strong');
    strong.appendChild(node);
    node = strong;
  }
  if (span.tone === 'pos' || span.tone === 'neg') {
    const colored = document.createElement('span');
    colored.setAttribute('data-tone', span.tone);
    colored.style.color = span.tone === 'pos' ? '#007A76' : '#DC2626';
    colored.appendChild(node);
    node = colored;
  }

  parent.appendChild(node);
}

function populateEditorFromLines(container: HTMLElement, lines: RemarkLine[]) {
  while (container.firstChild) {
    container.removeChild(container.firstChild);
  }
  if (lines.length === 0) return;

  let activeUl: HTMLUListElement | null = null;
  let needLineBreak = false;

  for (const line of lines) {
    if (line.bullet) {
      if (!activeUl) {
        activeUl = document.createElement('ul');
        container.appendChild(activeUl);
      }
      const li = document.createElement('li');
      line.spans.forEach((span) => appendSpanElement(li, span));
      activeUl.appendChild(li);
      needLineBreak = false;
    } else {
      activeUl = null;
      if (needLineBreak) {
        container.appendChild(document.createElement('br'));
      }
      const spanHost = document.createElement('span');
      line.spans.forEach((span) => appendSpanElement(spanHost, span));
      container.appendChild(spanHost);
      needLineBreak = true;
    }
  }
}

interface FormattedRemarkEditorProps {
  initialHtml: string;
  onSave: (sanitizedHtml: string) => void;
  onCancel: () => void;
  onResetAuto?: () => void;
  hasCustom?: boolean;
}

export const FormattedRemarkEditor: React.FC<FormattedRemarkEditorProps> = ({
  initialHtml,
  onSave,
  onCancel,
  onResetAuto,
  hasCustom = false,
}) => {
  const editorRef = useRef<HTMLDivElement>(null);
  const [activeFormats, setActiveFormats] = useState({
    bold: false,
    italic: false,
    underline: false,
    list: false,
  });

  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    const lines = parseRemarkLines(initialHtml);
    populateEditorFromLines(el, lines);
    el.focus();

    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    const sel = window.getSelection();
    if (sel) {
      sel.removeAllRanges();
      sel.addRange(range);
    }
  }, [initialHtml]);

  const syncToolbarState = () => {
    try {
      setActiveFormats({
        bold: document.queryCommandState('bold'),
        italic: document.queryCommandState('italic'),
        underline: document.queryCommandState('underline'),
        list: document.queryCommandState('insertUnorderedList'),
      });
    } catch {
      // ignore unsupported queryCommandState calls
    }
  };

  useEffect(() => {
    document.addEventListener('selectionchange', syncToolbarState);
    return () => document.removeEventListener('selectionchange', syncToolbarState);
  }, []);

  const runCommand = (cmd: string, value?: string) => {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    document.execCommand('styleWithCSS', false, 'false');
    document.execCommand(cmd, false, value);
    syncToolbarState();
  };

  const applyTone = (hex: '#007A76' | '#DC2626') => {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    document.execCommand('styleWithCSS', false, 'false');
    document.execCommand('foreColor', false, hex);
    syncToolbarState();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = editorRef.current?.innerHTML ?? '';
    const sanitized = sanitizeRemarkHtml(raw);
    onSave(sanitized);
  };

  return (
    <form onSubmit={handleSubmit} className="mt-2 space-y-2">
      <div className="border border-slate-300 rounded-xl bg-white overflow-hidden focus-within:border-[#00A19C] focus-within:ring-2 focus-within:ring-[#00A19C]/20">
        <div
          className="flex flex-wrap items-center gap-1 px-2.5 py-1.5 bg-slate-50 border-b border-slate-200"
          role="toolbar"
          aria-label="Text formatting toolbar"
        >
          <button
            type="button"
            title="Bold"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => runCommand('bold')}
            className={`p-1.5 rounded-md text-xs transition-colors cursor-pointer ${
              activeFormats.bold
                ? 'bg-[#E6F6F5] text-[#007A76]'
                : 'text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
            }`}
          >
            <Bold className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            title="Italic"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => runCommand('italic')}
            className={`min-w-[34px] min-h-[34px] sm:min-w-0 sm:min-h-0 flex items-center justify-center p-1.5 rounded-md text-xs transition-colors cursor-pointer ${
              activeFormats.italic
                ? 'bg-[#E6F6F5] text-[#007A76]'
                : 'text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
            }`}
          >
            <Italic className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            title="Underline"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => runCommand('underline')}
            className={`min-w-[34px] min-h-[34px] sm:min-w-0 sm:min-h-0 flex items-center justify-center p-1.5 rounded-md text-xs transition-colors cursor-pointer ${
              activeFormats.underline
                ? 'bg-[#E6F6F5] text-[#007A76]'
                : 'text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
            }`}
          >
            <Underline className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            title="Bullet List"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => runCommand('insertUnorderedList')}
            className={`min-w-[34px] min-h-[34px] sm:min-w-0 sm:min-h-0 flex items-center justify-center p-1.5 rounded-md text-xs transition-colors cursor-pointer ${
              activeFormats.list
                ? 'bg-[#E6F6F5] text-[#007A76]'
                : 'text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
            }`}
          >
            <List className="w-3.5 h-3.5" />
          </button>

          <span className="hidden sm:inline-block h-4 w-px bg-slate-200 mx-1" aria-hidden="true" />

          <button
            type="button"
            title="Highlight Positive (Teal)"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => applyTone('#007A76')}
            className="inline-flex items-center gap-1 min-h-[34px] sm:min-h-0 px-2.5 sm:px-2 py-1 rounded-md text-[11px] font-semibold text-[#007A76] hover:bg-[#E6F6F5] transition-colors cursor-pointer"
          >
            <span className="w-2.5 h-2.5 rounded-full bg-[#00A19C]" />
            Teal
          </button>

          <button
            type="button"
            title="Highlight Negative (Red)"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => applyTone('#DC2626')}
            className="inline-flex items-center gap-1 min-h-[34px] sm:min-h-0 px-2.5 sm:px-2 py-1 rounded-md text-[11px] font-semibold text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
          >
            <span className="w-2.5 h-2.5 rounded-full bg-red-600" />
            Red
          </button>

          <span className="hidden sm:inline-block h-4 w-px bg-slate-200 mx-1" aria-hidden="true" />

          <button
            type="button"
            title="Clear Formatting"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => runCommand('removeFormat')}
            className="inline-flex items-center gap-1 min-h-[34px] sm:min-h-0 px-2.5 sm:px-2 py-1 rounded-md text-[11px] font-medium text-slate-600 hover:bg-slate-200/70 hover:text-slate-900 transition-colors cursor-pointer"
          >
            <RemoveFormatting className="w-3.5 h-3.5" />
            Clear
          </button>
        </div>

        <div
          ref={editorRef}
          contentEditable
          suppressContentEditableWarning
          role="textbox"
          aria-multiline="true"
          aria-label="Movement remarks editor"
          onKeyUp={syncToolbarState}
          onMouseUp={syncToolbarState}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
              e.preventDefault();
              const raw = editorRef.current?.innerHTML ?? '';
              onSave(sanitizeRemarkHtml(raw));
            } else if (e.key === 'Escape') {
              e.preventDefault();
              onCancel();
            }
          }}
          className="min-h-[76px] max-h-48 overflow-y-auto px-3 py-2 text-sm text-slate-800 leading-relaxed focus:outline-none [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:space-y-0.5"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="submit"
            className="inline-flex items-center gap-1 min-h-[36px] sm:min-h-0 px-3.5 sm:px-3 py-1.5 text-xs font-semibold text-white bg-[#00A19C] hover:bg-[#007A76] rounded-lg transition-colors cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            Save
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[36px] sm:min-h-0 px-3.5 sm:px-3 py-1.5 text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
          >
            Cancel
          </button>
          {hasCustom && onResetAuto && (
            <button
              type="button"
              onClick={onResetAuto}
              className="px-3 py-1.5 text-xs font-semibold text-red-600 bg-red-50 hover:bg-red-100 rounded-lg transition-colors cursor-pointer"
            >
              Reset Auto
            </button>
          )}
        </div>
        <span className="text-[11px] text-slate-400">
          Select text to apply Bold, Italic, Underline, Bullets, or Color
        </span>
      </div>
    </form>
  );
};
