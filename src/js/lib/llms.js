// llms.txt (llmstxt.org, v2.1): build and lint. No DOM in here.

const LINK = /^-\s*\[([^\]]+)\]\(([^)]+)\)(?::\s*(.*))?$/; // same shape as the reference parser
const oneLine = (s) => s.trim().replace(/\s*\n\s*/g, ' ');
const isUrl = (s) => /^https?:\/\/[^\s/]+/i.test(s);

/** Keep a URL safe inside Markdown parentheses: the reference parser stops at the first ")". */
const linkUrl = (s) => s.trim().replace(/\s/g, '%20').replace(/\(/g, '%28').replace(/\)/g, '%29');

export function build(state) {
  const out = [];
  const name = oneLine(state.name);
  const summary = oneLine(state.summary);
  const details = state.details.trim();
  if (name) out.push(`# ${name}`, '');
  if (summary) out.push(`> ${summary}`, '');
  if (state.base.trim()) out.push(`Base URL: ${state.base.trim()}`, '');
  if (details) out.push(...details.split(/\r?\n/), '');
  for (const s of state.sections) {
    const links = s.links.filter((l) => l.url.trim());
    if (!s.name.trim() && !links.length) continue;
    out.push(`## ${oneLine(s.name) || 'Docs'}`, '');
    if (s.summary.trim()) out.push(oneLine(s.summary), '');
    for (const l of links) {
      const label = oneLine(l.name).replace(/\[/g, '(').replace(/\]/g, ')') || l.url.trim();
      const notes = oneLine(l.notes);
      out.push(`- [${label}](${linkUrl(l.url)})${notes ? `: ${notes}` : ''}`);
    }
    if (links.length) out.push('');
  }
  while (out.length && !out[out.length - 1]) out.pop();
  return out.length ? out.join('\n') + '\n' : '';
}

/** Problems that can only be seen in the form, not in the finished text. */
export function checkForm(state) {
  const issues = [];
  if (/^#{1,2}\s/m.test(state.details)) issues.push({ level: 'error', line: 0, msg: 'Details may not contain # or ## headings; ### and deeper are fine.' });
  return issues;
}

export function parse(text) {
  const doc = { name: '', summary: '', base: '', sections: [], links: 0, issues: [] };
  const add = (level, line, msg) => doc.issues.push({ level, line, msg });
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n|\n/);
  let section = null;
  let fence = false;
  let sawDetails = false;
  let quoteLines = 0;

  lines.forEach((raw, i) => {
    const n = i + 1;
    const line = raw.trimEnd();
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    if (fence || !line.trim()) return;

    const head = line.match(/^(#{1,6})(\s*)(.*)$/);
    if (head && head[1].length <= 2 && !head[2] && head[3]) add('warn', n, 'Put a space after the # signs.');
    if (head && head[1].length === 1) {
      if (doc.name) add('error', n, 'Only one # heading is allowed: the project name.');
      else {
        if (sawDetails) add('error', n, 'The # heading has to be the first thing in the file.');
        doc.name = head[3].trim();
        if (!doc.name) add('error', n, 'The # heading is empty.');
      }
      return;
    }
    if (head && head[1].length === 2) {
      const title = head[3].trim();
      if (doc.sections.some((s) => s.name === title)) add('warn', n, `“${title}” appears twice. The reference parser keeps only the last one.`);
      if (title.toLowerCase() === 'optional') add('info', n, '“Optional” had a special meaning in v1 of the spec. Since v2.1 it is an ordinary heading.');
      section = { name: title, links: 0, n };
      doc.sections.push(section);
      return;
    }
    if (!section) {
      if (line.startsWith('>')) {
        quoteLines++;
        if (!doc.summary) {
          doc.summary = line.replace(/^>\s*/, '');
          if (sawDetails) add('warn', n, 'The > summary belongs directly under the # heading.');
        } else if (quoteLines === 2) add('info', n, 'The reference parser reads only the first > line as the summary.');
        return;
      }
      const base = line.match(/^Base URL:\s*(.*)$/);
      if (base) {
        doc.base = base[1].trim();
        if (!isUrl(doc.base)) add('error', n, 'Base URL must be a full http(s) URL.');
        return;
      }
      sawDetails = true;
      return;
    }
    if (head) return add('info', n, '### headings belong in the top part, above the first ## section.');
    if (/^\s*[-*+]\s/.test(line) || /^-\[/.test(line)) {
      const item = line.trim();
      const m = item.match(LINK);
      if (m) {
        section.links++;
        doc.links++;
        if (/\s/.test(m[2].trim())) add('error', n, 'The link URL contains a space. Encode it as %20.');
      } else if (/^[*+]\s/.test(item)) add('warn', n, 'Start list items with “-”. The reference parser skips * and +.');
      else if (/^-\s*\[[^\]]+\]\([^)]+\)\s*\S/.test(item)) add('warn', n, 'Put a colon straight after the link to add notes: “- [name](url): notes”.');
      else add('error', n, 'Each list item needs a link: “- [name](url): notes”.');
    }
  });

  if (!doc.name) add('error', 0, 'A # heading with the project name is required.');
  else if (!doc.summary) add('warn', 0, 'No > summary under the name. It is optional, but it is the line every reader gets.');
  for (const s of doc.sections) if (!s.links) add('warn', s.n, `“${s.name}” has no links. A ## section is meant to hold a list of them.`);
  doc.issues.sort((a, b) => a.line - b.line);
  return doc;
}

export const lint = (text) => parse(text).issues;
