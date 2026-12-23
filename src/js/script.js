// Fills in the Apps Script template (apps-script/Code.gs) for one form.

/**
 * notify: keep the email part. It is cut out completely when off, because Google asks for
 * permission to send mail whenever the code so much as mentions it.
 */
export function buildScript(template, { title = '', notify = false } = {}) {
  const name = title.replace(/\s+/g, ' ').trim().slice(0, 90) || 'Untitled form';
  const code = notify
    ? template.replace(/^[ \t]*\/\/ <\/?notify>\n/gm, '')
    : template.replace(/^[ \t]*\/\/ <notify>\n[\s\S]*?^[ \t]*\/\/ <\/notify>\n\n?/gm, '');
  return code
    // A title containing */ would end the comment early.
    .replace('__FORM__', () => name.replace(/\*\//g, '* /').replace(/@/g, '(at)'))
    .replace('__TITLE__', () => JSON.stringify(name));
}
