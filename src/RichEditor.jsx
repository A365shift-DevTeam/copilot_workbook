import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';

// Prompt text is stored as a small, safe subset of HTML so presenters can bold and highlight.
// Older prompts are plain text; they are converted when shown and saved as HTML once edited.
const KEEP = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'BR', 'DIV', 'P', 'UL', 'OL', 'LI', 'SPAN']);
const DROP = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'TEMPLATE', 'SVG', 'MATH']);
export const HIGHLIGHT = '#fff1a8';
const looksLikeHtml = s => /<(b|strong|i|em|u|br|div|p|ul|ol|li|span)\b[^>]*>/i.test(s);
const escapeHtml = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Allowlist sanitizer: unknown tags are unwrapped, every attribute is dropped except a highlight colour on <span>.
export function toSafeHtml(text) {
  if (!text) return '';
  // shortcut: plain text that happens to contain e.g. "<b>" is read as HTML; fine for prompt content.
  if (!looksLikeHtml(text)) return escapeHtml(text).replace(/\r?\n/g, '<br>');
  const doc = new DOMParser().parseFromString('<body>' + text + '</body>', 'text/html');
  const clean = node => {
    [...node.childNodes].forEach(child => {
      if (child.nodeType === Node.TEXT_NODE) return;
      if (child.nodeType !== Node.ELEMENT_NODE || DROP.has(child.tagName)) { child.remove(); return; }
      clean(child);
      if (!KEEP.has(child.tagName)) { child.replaceWith(...child.childNodes); return; }
      const highlighted = child.tagName === 'SPAN' && /background(-color)?\s*:\s*(?!transparent|initial|inherit)[^;]+/i.test(child.getAttribute('style') || '');
      [...child.attributes].forEach(a => child.removeAttribute(a.name));
      if (highlighted) child.setAttribute('style', 'background-color: ' + HIGHLIGHT);
      else if (child.tagName === 'SPAN') child.replaceWith(...child.childNodes);
    });
  };
  clean(doc.body);
  return doc.body.innerHTML;
}

// Plain text for copying into Copilot and for the word count.
export function toPlainText(text) {
  if (!text || !looksLikeHtml(text)) return text || '';
  const doc = new DOMParser().parseFromString('<body>' + toSafeHtml(text) + '</body>', 'text/html');
  doc.querySelectorAll('br').forEach(br => br.replaceWith('\n'));
  doc.querySelectorAll('ul, ol').forEach(list => list.before('\n'));
  doc.querySelectorAll('li').forEach(li => li.prepend('• '));
  doc.querySelectorAll('div, p, li').forEach(el => el.append('\n'));
  return doc.body.textContent.replace(/\n{3,}/g, '\n\n').trim();
}

const TOOLS = [
  ['bold', 'Bold (Ctrl+B)', <b key="b">B</b>],
  ['italic', 'Italic (Ctrl+I)', <i key="i">I</i>],
  ['underline', 'Underline (Ctrl+U)', <u key="u">U</u>],
  ['highlight', 'Highlight', <svg key="h" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 11-6 6v3h9l3-3" /><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4" /></svg>],
  ['insertUnorderedList', 'Bullet list', <svg key="l" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6h11M9 12h11M9 18h11" /><circle cx="4.5" cy="6" r="1" /><circle cx="4.5" cy="12" r="1" /><circle cx="4.5" cy="18" r="1" /></svg>],
  ['removeFormat', 'Clear formatting', <svg key="c" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7V5h12v2M10 5 7 19M5 19h5M15 14l5 5M20 14l-5 5" /></svg>],
];

const RichEditor = forwardRef(function RichEditor({ value, onChange, onBlur, disabled, fontSize, onFontSize, actions }, ref) {
  const el = useRef();
  const [active, setActive] = useState({});
  useImperativeHandle(ref, () => ({
    focus: () => el.current?.focus(),
    plainText: () => el.current?.innerText || '',
    html: () => el.current?.innerHTML || '',
    selectAll: () => { const r = document.createRange(); r.selectNodeContents(el.current); const s = getSelection(); s.removeAllRanges(); s.addRange(r); },
    insertText: text => { el.current.focus(); document.execCommand('insertText', false, text); },
  }));

  // The editor is uncontrolled while you type; outside changes (another prompt, a restore) replace its content.
  useEffect(() => {
    const node = el.current, safe = toSafeHtml(value);
    if (node.innerHTML !== safe && document.activeElement !== node) node.innerHTML = safe;
  }, [value]);

  function updateActive() {
    const anchor = getSelection()?.anchorNode;
    if (!el.current?.contains(anchor)) return;
    const state = Object.fromEntries(['bold', 'italic', 'underline', 'insertUnorderedList'].map(c => [c, document.queryCommandState(c)]));
    state.highlight = !!(anchor.nodeType === Node.ELEMENT_NODE ? anchor : anchor.parentElement)?.closest('span[style*="background"]');
    setActive(state);
  }
  useEffect(() => { document.addEventListener('selectionchange', updateActive); return () => document.removeEventListener('selectionchange', updateActive); }, []);

  function emit() {
    const node = el.current;
    // An emptied editor keeps a stray <br>; clear it so the placeholder comes back.
    if (!node.innerText.trim() && !node.querySelector('li')) node.innerHTML = '';
    onChange(node.innerHTML);
  }
  // Highlights the selection touches (or the one the cursor is in).
  function touchedHighlights() {
    const sel = getSelection(); if (!sel.rangeCount) return [];
    const range = sel.getRangeAt(0);
    return [...el.current.querySelectorAll('span[style*="background"]')].filter(s => range.intersectsNode(s));
  }
  // Browsers "remove" a highlight by nesting a transparent span inside the yellow one, which changes nothing,
  // so highlights are removed by unwrapping the yellow span itself.
  const unwrap = spans => spans.forEach(s => s.replaceWith(...s.childNodes));
  function run(cmd) {
    el.current.focus();
    if (cmd === 'highlight') {
      const hits = touchedHighlights();
      if (hits.length) unwrap(hits);
      else { document.execCommand('styleWithCSS', false, true); document.execCommand('hiliteColor', false, HIGHLIGHT); document.execCommand('styleWithCSS', false, false); }
    } else {
      if (cmd === 'removeFormat') unwrap(touchedHighlights());
      document.execCommand(cmd);
    }
    emit(); updateActive();
  }
  function onPaste(e) {
    // Pasted text arrives plain, so outside styles and scripts never get in.
    e.preventDefault();
    document.execCommand('insertText', false, e.clipboardData.getData('text/plain'));
  }

  return (
    <div className="rich">
      <div className="rich-tools" role="toolbar" aria-label="Text formatting">
        {TOOLS.map(([cmd, label, icon]) => (
          <button key={cmd} type="button" className={'rich-tool' + (active[cmd] ? ' on' : '')} title={label} aria-label={label} aria-pressed={cmd in active ? !!active[cmd] : undefined} disabled={disabled}
            // Keep the text selection when a tool is clicked.
            onMouseDown={e => e.preventDefault()} onClick={() => run(cmd)}>{icon}</button>
        ))}
        <span className="rich-sep" aria-hidden="true" />
        <button type="button" className="rich-tool" title="Smaller text" aria-label="Smaller text" disabled={fontSize <= 14} onClick={() => onFontSize(fontSize - 2)}>A−</button>
        <span className="rich-size" aria-live="polite" aria-label={'Text size ' + fontSize}>{fontSize}</span>
        <button type="button" className="rich-tool" title="Larger text" aria-label="Larger text" disabled={fontSize >= 40} onClick={() => onFontSize(fontSize + 2)}>A+</button>
        {actions}
      </div>
      <div ref={el} className="editor rich-editor" contentEditable={!disabled} suppressContentEditableWarning role="textbox" aria-multiline="true" aria-label="Editable prompt" spellCheck
        data-placeholder="Type or paste your exercise prompt here..." style={{ fontSize }} onInput={emit} onBlur={onBlur} onPaste={onPaste} />
    </div>
  );
});
export default RichEditor;
