import { useLayoutEffect, useRef, useState } from 'react';
import MenuContent from './MenuContent.jsx';
import './MenuEditor.css';

const TOOLS = [
  { action: 'bold', label: 'Bold', icon: 'bi-type-bold' },
  { action: 'italic', label: 'Italic', icon: 'bi-type-italic' },
  { action: 'list', label: 'Bullet list', icon: 'bi-list-ul' },
  { action: 'indent', label: 'Indent', icon: 'bi-indent' },
  { action: 'outdent', label: 'Outdent', icon: 'bi-unindent' },
];

// Transform whole selected lines while preserving the original text selection.
function formatLines(text, start, end, action) {
  const first = start === 0 ? 0 : text.lastIndexOf('\n', start - 1) + 1;
  const lastSelected = end > start && text[end - 1] === '\n' ? end - 1 : end;
  const nextNewline = text.indexOf('\n', lastSelected);
  const last = nextNewline === -1 ? text.length : nextNewline;
  const edits = [];
  let offset = first;

  for (const line of text.slice(first, last).split('\n')) {
    const indentation = /^ */.exec(line)[0].length;
    if (action === 'indent') {
      edits.push({ at: offset, remove: 0, insert: '  ' });
    } else if (action === 'outdent' && indentation) {
      edits.push({ at: offset, remove: Math.min(2, indentation), insert: '' });
    } else if (action === 'list' && !/^ *[-*](?:\s|$)/.test(line)) {
      edits.push({ at: offset + indentation, remove: 0, insert: '- ' });
    }
    offset += line.length + 1;
  }

  function movePosition(position) {
    let delta = 0;
    for (const { at, remove, insert } of edits) {
      if (position < at) break;
      if (position < at + remove) return at + delta + insert.length;
      delta += insert.length - remove;
    }
    return position + delta;
  }

  let result = text;
  for (const { at, remove, insert } of [...edits].reverse()) {
    result = result.slice(0, at) + insert + result.slice(at + remove);
  }
  return { text: result, start: movePosition(start), end: movePosition(end) };
}

// Same controlled component contract used by MenuSlotModal.
export default function MenuEditor({ id, value, onChange, disabled = false }) {
  const textareaRef = useRef(null);
  const pendingSelection = useRef(null);
  const [preview, setPreview] = useState(false);
  const text = value ?? '';

  function restoreSelection(selection) {
    const textarea = textareaRef.current;
    if (!textarea || disabled) return;
    textarea.focus({ preventScroll: true });
    textarea.setSelectionRange(selection.start, selection.end, selection.direction);
  }

  useLayoutEffect(() => {
    if (pendingSelection.current) {
      restoreSelection(pendingSelection.current);
      pendingSelection.current = null;
    }
  });

  function applyFormat(action) {
    const textarea = textareaRef.current;
    if (!textarea || disabled) return;
    const { selectionStart: start, selectionEnd: end, selectionDirection: direction } = textarea;
    let result;
    if (action === 'bold' || action === 'italic') {
      const marker = action === 'bold' ? '**' : '*';
      result = {
        text: text.slice(0, start) + marker + text.slice(start, end) + marker + text.slice(end),
        start: start + marker.length,
        end: end + marker.length,
      };
    } else {
      result = formatLines(text, start, end, action);
    }
    const selection = { start: result.start, end: result.end, direction };
    if (result.text === text) {
      restoreSelection(selection);
      return;
    }
    pendingSelection.current = selection;
    onChange(result.text);
  }

  return (
    <div className="menu-editor">
      <div className="menu-editor-toolbar" role="group" aria-label="Menu formatting">
        {TOOLS.map(({ action, label, icon }) => (
          <button
            key={action}
            type="button"
            className="menu-editor-tool"
            aria-label={label}
            title={label}
            disabled={disabled}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => applyFormat(action)}
          >
            <i className={`bi ${icon}`} aria-hidden="true" />
          </button>
        ))}
        <button
          type="button"
          className="menu-editor-tool menu-editor-preview-toggle"
          aria-pressed={preview}
          disabled={disabled}
          onClick={() => setPreview((current) => !current)}
        >
          <i className="bi bi-eye" aria-hidden="true" /> Preview
        </button>
      </div>
      <textarea
        ref={textareaRef}
        id={id}
        className="menu-editor-textarea"
        rows={8}
        value={text}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      />
      {preview && (
        <div className="menu-editor-preview" aria-label="Formatted menu preview">
          <span className="menu-editor-preview-heading">Menu preview</span>
          {text.trim() ? <MenuContent text={text} /> : <p className="menu-editor-preview-empty">Write your menu to see the preview.</p>}
        </div>
      )}
    </div>
  );
}
