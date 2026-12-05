import { useState } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import MenuEditor from '../src/components/menu/MenuEditor.jsx';

function Harness({ initial = '', onChange = () => {}, disabled = false }) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <span id="menu-label">Menu</span>
      <MenuEditor
        id="menu"
        labelledBy="menu-label"
        value={value}
        disabled={disabled}
        onChange={(text) => { setValue(text); onChange(text); }}
      />
      <button type="button" onClick={() => setValue('Replaced *menu*')}>Replace</button>
    </>
  );
}

const editor = () => screen.getByRole('textbox', { name: 'Menu' });

afterEach(() => {
  delete document.execCommand;
  vi.restoreAllMocks();
});

test('shows the saved Markdown formatted, without asterisks', () => {
  render(<Harness initial={'**Starter**\n- Soup\n  - *vegan*'} />);

  expect(editor().querySelector('strong')).toHaveTextContent('Starter');
  expect(editor().querySelector('ul ul em')).toHaveTextContent('vegan');
  expect(editor()).not.toHaveTextContent('*');
});

test('typing emits Markdown', () => {
  const onChange = vi.fn();
  render(<Harness onChange={onChange} />);

  editor().innerHTML = '<b>Soup</b><div>Bread</div>';
  fireEvent.input(editor());

  expect(onChange).toHaveBeenLastCalledWith('**Soup**\nBread');
});

test('a value changed from outside replaces the content', () => {
  render(<Harness initial="Soup" />);

  fireEvent.click(screen.getByRole('button', { name: 'Replace' }));

  expect(editor()).toHaveTextContent('Replaced menu');
  expect(editor().querySelector('em')).toHaveTextContent('menu');
});

test('toolbar buttons run the matching formatting command', () => {
  document.execCommand = vi.fn(() => true);
  render(<Harness initial="Soup" />);

  fireEvent.click(screen.getByRole('button', { name: 'Bold' }));
  fireEvent.click(screen.getByRole('button', { name: 'Italic' }));
  fireEvent.click(screen.getByRole('button', { name: 'Bullet list' }));

  expect(document.execCommand.mock.calls.map(([command]) => command))
    .toEqual(['bold', 'italic', 'insertUnorderedList']);
});

test('indent works only inside a list item', () => {
  document.execCommand = vi.fn(() => true);
  render(<Harness initial={'Soup\n- Bread'} />);

  const text = editor().querySelector('div').firstChild;
  document.getSelection().collapse(text, 1);
  fireEvent.click(screen.getByRole('button', { name: 'Indent' }));
  expect(document.execCommand).not.toHaveBeenCalled();

  document.getSelection().collapse(editor().querySelector('li').firstChild, 1);
  fireEvent.click(screen.getByRole('button', { name: 'Indent' }));
  expect(document.execCommand).toHaveBeenCalledWith('indent', false, undefined);
});

test('pasting keeps only plain text', () => {
  document.execCommand = vi.fn(() => true);
  render(<Harness />);

  fireEvent.paste(editor(), { clipboardData: { getData: (type) => (type === 'text/plain' ? 'Soup' : '<b>x</b>') } });

  expect(document.execCommand).toHaveBeenCalledWith('insertText', false, 'Soup');
});

test('disabled editor cannot be edited and has no preview toggle', () => {
  render(<Harness initial="Soup" disabled />);

  expect(editor()).toHaveAttribute('contenteditable', 'false');
  expect(screen.getByRole('button', { name: 'Bold' })).toBeDisabled();
  expect(screen.queryByRole('button', { name: /preview/i })).not.toBeInTheDocument();
});

// KEYBOARD FORMATTING

test('indents and outdents list items using Tab and Shift+Tab', () => {
  document.execCommand = vi.fn(() => true);

  render(<Harness initial={'- Soup\n- Bread'} />);

  const item = editor().querySelector('li');

  document.getSelection().collapse(item.firstChild, 1);

  expect(fireEvent.keyDown(editor(), {
    key: 'Tab',
  })).toBe(false);

  expect(document.execCommand)
    .toHaveBeenNthCalledWith(1, 'indent', false, undefined);

  expect(fireEvent.keyDown(editor(), {
    key: 'Tab',
    shiftKey: true,
  })).toBe(false);

  expect(document.execCommand)
    .toHaveBeenNthCalledWith(2, 'outdent', false, undefined);

  expect(document.execCommand).toHaveBeenCalledTimes(2);
});

test('preserves normal Tab navigation outside list items', () => {
  document.execCommand = vi.fn(() => true);

  render(<Harness initial="Vegetable soup" />);

  const paragraph = editor().querySelector('div');

  document.getSelection().collapse(paragraph.firstChild, 1);

  expect(fireEvent.keyDown(editor(), {
    key: 'Tab',
  })).toBe(true);

  expect(fireEvent.keyDown(editor(), {
    key: 'Tab',
    shiftKey: true,
  })).toBe(true);

  expect(fireEvent.keyDown(editor(), {
    key: 'Enter',
  })).toBe(true);

  expect(document.execCommand).not.toHaveBeenCalled();
});

test('outdents only when the selection is inside a list item', () => {
  document.execCommand = vi.fn(() => true);

  render(<Harness initial={'Soup\n- Bread'} />);

  const paragraph = editor().querySelector('div');

  document.getSelection().collapse(paragraph.firstChild, 1);

  fireEvent.click(screen.getByRole('button', {
    name: 'Outdent',
  }));

  expect(document.execCommand).not.toHaveBeenCalled();

  const item = editor().querySelector('li');

  // Use an element instead of a text node as the selection anchor.
  document.getSelection().collapse(item, 0);

  fireEvent.click(screen.getByRole('button', {
    name: 'Outdent',
  }));

  expect(document.execCommand)
    .toHaveBeenCalledExactlyOnceWith(
      'outdent', false, undefined,
    );
});

// TOOLBAR SELECTION

test('prevents toolbar mouse down from stealing editor focus', () => {
  render(<Harness initial="Soup" />);

  const buttons = [
    'Bold',
    'Italic',
    'Bullet list',
    'Indent',
    'Outdent',
  ];

  buttons.forEach(name => {
    expect(fireEvent.mouseDown(screen.getByRole('button', {
      name,
    }))).toBe(false);
  });
});

test('focuses the editor when formatting without a selection', () => {
  document.execCommand = vi.fn(() => true);

  render(<Harness initial="Soup" />);

  document.getSelection().removeAllRanges();

  const focusSpy = vi.spyOn(editor(), 'focus');

  fireEvent.click(screen.getByRole('button', {
    name: 'Bold',
  }));

  expect(focusSpy).toHaveBeenCalledTimes(1);

  expect(document.execCommand)
    .toHaveBeenCalledWith('bold', false, undefined);
});

test('updates active formatting based on the current selection', () => {
  const original = Object.getOwnPropertyDescriptor(
    document, 'queryCommandState',
  );

  const queryCommandState = vi.fn(
    command => command === 'bold',
  );

  Object.defineProperty(document, 'queryCommandState', {
    configurable: true,
    writable: true,
    value: queryCommandState,
  });

  try {
    render(<Harness initial="Soup" />);

    const paragraph = editor().querySelector('div');

    document.getSelection().collapse(paragraph.firstChild, 1);

    fireEvent(document, new Event('selectionchange'));

    expect(screen.getByRole('button', {
      name: 'Bold',
    })).toHaveAttribute('aria-pressed', 'true');

    expect(screen.getByRole('button', {
      name: 'Italic',
    })).toHaveAttribute('aria-pressed', 'false');

    // Simulate moving the caret into italic text.
    queryCommandState.mockImplementation(
      command => command === 'italic',
    );

    fireEvent.keyUp(editor(), { key: 'ArrowRight' });

    expect(screen.getByRole('button', {
      name: 'Bold',
    })).toHaveAttribute('aria-pressed', 'false');

    expect(screen.getByRole('button', {
      name: 'Italic',
    })).toHaveAttribute('aria-pressed', 'true');

    queryCommandState.mockReturnValue(false);

    fireEvent.mouseUp(editor());

    expect(screen.getByRole('button', {
      name: 'Italic',
    })).toHaveAttribute('aria-pressed', 'false');

    // Selections outside the editor must be ignored.
    queryCommandState.mockClear();

    document.getSelection().collapse(
      screen.getByText('Menu').firstChild,
      0,
    );

    fireEvent(document, new Event('selectionchange'));

    expect(queryCommandState).not.toHaveBeenCalled();
  } finally {
    if (original) {
      Object.defineProperty(
        document, 'queryCommandState', original,
      );
    } else {
      delete document.queryCommandState;
    }
  }
});

test('handles errors thrown by queryCommandState', () => {
  const original = Object.getOwnPropertyDescriptor(
    document, 'queryCommandState',
  );

  const queryCommandState = vi.fn(() => {
    throw new Error('Unsupported formatting command');
  });

  Object.defineProperty(document, 'queryCommandState', {
    configurable: true,
    writable: true,
    value: queryCommandState,
  });

  try {
    render(<Harness initial="Soup" />);

    document.getSelection().collapse(
      editor().querySelector('div').firstChild,
      1,
    );

    fireEvent.mouseUp(editor());

    expect(queryCommandState)
      .toHaveBeenCalledWith('bold');

    expect(queryCommandState)
      .toHaveBeenCalledWith('italic');

    expect(screen.getByRole('button', {
      name: 'Bold',
    })).toHaveAttribute('aria-pressed', 'false');

    expect(screen.getByRole('button', {
      name: 'Italic',
    })).toHaveAttribute('aria-pressed', 'false');
  } finally {
    if (original) {
      Object.defineProperty(
        document, 'queryCommandState', original,
      );
    } else {
      delete document.queryCommandState;
    }
  }
});

// UNSUPPORTED BROWSER COMMANDS

test('handles browsers without execCommand', () => {
  delete document.execCommand;

  const onChange = vi.fn();

  render(<Harness initial="Soup" onChange={onChange} />);

  fireEvent.click(screen.getByRole('button', {
    name: 'Bold',
  }));

  expect(editor()).toHaveTextContent('Soup');

  expect(onChange).not.toHaveBeenCalled();
});

// CLIPBOARD EDGE CASES

test('does not execute insertText when clipboard text is empty', () => {
  document.execCommand = vi.fn(() => true);

  const onChange = vi.fn();

  render(<Harness initial="Soup" onChange={onChange} />);

  expect(fireEvent.paste(editor(), {
    clipboardData: {
      getData: () => '',
    },
  })).toBe(false);

  expect(document.execCommand).not.toHaveBeenCalled();

  expect(editor()).toHaveTextContent('Soup');

  expect(onChange).not.toHaveBeenCalled();
});

test('handles paste events without clipboard data', () => {
  document.execCommand = vi.fn(() => true);

  const onChange = vi.fn();

  render(<Harness initial="Soup" onChange={onChange} />);

  expect(fireEvent.paste(editor())).toBe(false);

  expect(document.execCommand).not.toHaveBeenCalled();

  expect(onChange).not.toHaveBeenCalled();
});

// VALUE SYNCHRONIZATION

test('emits changes on blur without emitting duplicate values', () => {
  const onChange = vi.fn();

  render(<Harness initial="Soup" onChange={onChange} />);

  fireEvent.blur(editor());

  expect(onChange).not.toHaveBeenCalled();

  editor().innerHTML = '<strong>Bread</strong>';

  fireEvent.blur(editor());

  expect(onChange)
    .toHaveBeenCalledExactlyOnceWith('**Bread**');

  fireEvent.blur(editor());
  fireEvent.input(editor());

  expect(onChange).toHaveBeenCalledTimes(1);
});

test('handles a missing initial value and updates the empty state', () => {
  const onChange = vi.fn();

  render(<Harness initial={null} onChange={onChange} />);

  expect(editor()).toBeEmptyDOMElement();

  expect(editor())
    .toHaveClass('menu-editor-surface--empty');

  editor().innerHTML = '<div>Soup</div>';

  fireEvent.input(editor());

  expect(onChange)
    .toHaveBeenLastCalledWith('Soup');

  expect(editor())
    .not.toHaveClass('menu-editor-surface--empty');

  editor().innerHTML = '';

  fireEvent.input(editor());

  expect(onChange)
    .toHaveBeenLastCalledWith('');

  expect(editor())
    .toHaveClass('menu-editor-surface--empty');
});

// COMPONENT CLEANUP

test('removes the selectionchange listener when unmounted', () => {
  const addListener = vi.spyOn(
    document, 'addEventListener',
  );

  const removeListener = vi.spyOn(
    document, 'removeEventListener',
  );

  const { unmount } = render(<Harness />);

  const registration = addListener.mock.calls.find(
    ([event]) => event === 'selectionchange',
  );

  expect(registration).toBeDefined();

  const [, listener] = registration;

  unmount();

  expect(removeListener).toHaveBeenCalledWith(
    'selectionchange', listener,
  );
});