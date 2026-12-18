// Plain text with simple lists: "- " bullets, "[] " checkboxes, Tab to indent.
import { richText, el } from '../util.js';

const LIST_RE = /^(\s*)(- |\[(?: |x|X)?\] )(.*)$/;

// Keyboard behaviour for a textarea holding list text.
export function attachListEditing(ta, onChange) {
  ta.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    const v = ta.value;
    const pos = ta.selectionStart;
    if (pos !== ta.selectionEnd) return;
    const ls = v.lastIndexOf('\n', pos - 1) + 1;
    let le = v.indexOf('\n', pos);
    if (le === -1) le = v.length;
    const line = v.slice(ls, le);
    const m = line.match(LIST_RE);
    if (e.key === 'Enter' && !e.shiftKey && m) {
      e.preventDefault();
      if (!m[3].trim()) {
        // Enter on an empty bullet ends the list.
        set(ta, v.slice(0, ls) + v.slice(le), ls);
      } else {
        const marker = m[2].startsWith('[') ? '[] ' : '- ';
        const ins = '\n' + m[1] + marker;
        set(ta, v.slice(0, pos) + ins + v.slice(pos), pos + ins.length);
      }
      onChange?.();
    } else if (e.key === 'Tab' && m) {
      e.preventDefault();
      if (e.shiftKey) {
        const rm = line.match(/^ {1,2}/);
        if (rm) set(ta, v.slice(0, ls) + line.slice(rm[0].length) + v.slice(le), Math.max(ls, pos - rm[0].length));
      } else {
        set(ta, v.slice(0, ls) + '  ' + v.slice(ls), pos + 2);
      }
      onChange?.();
    }
  });
}

function set(ta, value, caret) {
  ta.value = value;
  ta.selectionStart = ta.selectionEnd = caret;
  ta.dispatchEvent(new Event('input', { bubbles: true }));
}

export function autoGrow(ta) {
  const fit = () => {
    ta.style.height = 'auto';
    ta.style.height = Math.min(ta.scrollHeight + 2, 2000) + 'px';
  };
  ta.addEventListener('input', fit);
  requestAnimationFrame(fit);
  return fit;
}

// Renders list text for reading: bullets, checkboxes (clickable), links live.
export function renderListText(text, { highlight = '', onToggle } = {}) {
  const box = el('div', { class: 'rt' });
  const lines = String(text || '').split('\n');
  lines.forEach((line, i) => {
    const m = line.match(LIST_RE);
    if (m) {
      const level = Math.floor(m[1].replace(/\t/g, '  ').length / 2);
      const isCheck = m[2].startsWith('[');
      const row = el('div', { class: 'rt-li' + (isCheck ? ' rt-check' : ' rt-bullet'), style: `--lvl:${level}`, dataset: { line: i } });
      if (isCheck) {
        const checked = /x/i.test(m[2]);
        const cb = el('input', { type: 'checkbox', class: 'rt-cb', 'aria-label': 'Done' });
        cb.checked = checked;
        cb.addEventListener('click', (e) => {
          e.stopPropagation();
          onToggle?.(i, !checked);
        });
        row.append(cb);
        if (checked) row.classList.add('checked');
      } else {
        row.append(el('span', { class: 'rt-dot' }, '•'));
      }
      row.append(el('span', { class: 'rt-text', html: richText(m[3], highlight) }));
      box.append(row);
    } else if (!line.trim()) {
      box.append(el('div', { class: 'rt-gap' }));
    } else {
      box.append(el('p', { class: 'rt-p', dataset: { line: i }, html: richText(line, highlight) }));
    }
  });
  return box;
}

// Flips "[] " ↔ "[x] " on one line of text.
export function toggleCheckLine(text, lineIndex, checked) {
  const lines = String(text || '').split('\n');
  const line = lines[lineIndex] || '';
  lines[lineIndex] = line.replace(/^(\s*)\[(?: |x|X)?\] /, `$1[${checked ? 'x' : ''}] `);
  return lines.join('\n');
}
