import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { htmlToMarkdown, markdownToHtml } from './menuHtml.js';
import './MenuEditor.css';

const TOOLS = [
  { action: 'bold', label: 'Bold', icon: 'bi-type-bold', command: 'bold' },
  { action: 'italic', label: 'Italic', icon: 'bi-type-italic', command: 'italic' },
  { action: 'list', label: 'Bullet list', icon: 'bi-list-ul', command: 'insertUnorderedList' },
  { action: 'indent', label: 'Indent', icon: 'bi-indent', command: 'indent' },
  { action: 'outdent', label: 'Outdent', icon: 'bi-unindent', command: 'outdent' },
];

function runCommand(command, argument) {
  if (typeof document.execCommand !== 'function') return false;
  return document.execCommand(command, false, argument);
}

function commandState(command) {
  try {
    return typeof document.queryCommandState === 'function' && document.queryCommandState(command);
  } catch {
    return false;
  }
}

// Element containing the caret, when the caret is inside the editor.
function selectionElement(editor) {
  const selection = document.getSelection?.();
  let node = selection?.anchorNode ?? null;
  if (!node || !editor.contains(node)) return null;
  if (node.nodeType !== 1) node = node.parentElement;
  return node;
}

function inListItem(editor) {
  const element = selectionElement(editor);
  return Boolean(element?.closest('li') && editor.contains(element.closest('li')));
}

export default function MenuEditor({ id, value, onChange, disabled = false, labelledBy }) {
  const editorRef = useRef(null);
  const lastEmitted = useRef(null);
  const [active, setActive] = useState({ bold: false, italic: false });
  const text = value ?? '';

  // Rebuild the formatted content only when the value comes from outside
  // (edit, reuse, reset); while typing the DOM is already up to date.
  useLayoutEffect(() => {
    const editor = editorRef.current;
    if (!editor || text === lastEmitted.current) return;
    editor.innerHTML = markdownToHtml(text);
    lastEmitted.current = text;
  }, [text]);

  function refreshActive() {
    const editor = editorRef.current;
    if (!editor || !selectionElement(editor)) return;
    setActive({ bold: commandState('bold'), italic: commandState('italic') });
  }

  useEffect(() => {
    document.addEventListener('selectionchange', refreshActive);
    return () => document.removeEventListener('selectionchange', refreshActive);
  }, []);

  function emit() {
    const editor = editorRef.current;
    if (!editor) return;
    const markdown = htmlToMarkdown(editor);
    lastEmitted.current = markdown;
    if (markdown !== text) onChange(markdown);
  }

  function applyFormat({ action, command }) {
    const editor = editorRef.current;
    if (!editor || disabled) return;
    if (!selectionElement(editor)) editor.focus();
    // Indenting only makes sense for list items (it creates sub-items).
    if ((action === 'indent' || action === 'outdent') && !inListItem(editor)) return;
    runCommand(command);
    emit();
    refreshActive();
  }

  function handleKeyDown(event) {
    if (event.key === 'Tab' && inListItem(editorRef.current)) {
      event.preventDefault();
      applyFormat(event.shiftKey ? TOOLS[4] : TOOLS[3]);
    }
  }

  // Paste plain text only, so no external HTML enters the menu.
  function handlePaste(event) {
    event.preventDefault();
    const pasted = event.clipboardData?.getData('text/plain') ?? '';
    if (pasted) runCommand('insertText', pasted);
    emit();
  }

  return (
    <div className={`menu-editor${disabled ? ' menu-editor--disabled' : ''}`}>
      <div className="menu-editor-toolbar" role="group" aria-label="Menu formatting">
        {TOOLS.map((tool) => (
          <button
            key={tool.action}
            type="button"
            className="menu-editor-tool"
            aria-label={tool.label}
            title={tool.label}
            aria-pressed={tool.action in active ? active[tool.action] : undefined}
            disabled={disabled}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => applyFormat(tool)}
          >
            <i className={`bi ${tool.icon}`} aria-hidden="true" />
          </button>
        ))}
      </div>
      <div
        ref={editorRef}
        id={id}
        className={`menu-editor-surface menu-content${text.trim() ? '' : ' menu-editor-surface--empty'}`}
        contentEditable={!disabled}
        role="textbox"
        aria-multiline="true"
        aria-labelledby={labelledBy}
        aria-disabled={disabled || undefined}
        data-placeholder="Write the menu here…"
        spellCheck
        onInput={emit}
        onBlur={emit}
        onKeyDown={handleKeyDown}
        onKeyUp={refreshActive}
        onMouseUp={refreshActive}
        onPaste={handlePaste}
      />
    </div>
  );
}
