// Checks a set of answers with the same rules the chat used, and writes the email.
import { plainEmail } from '../../src/js/schema.js';
import { check, display, isAnswered, summary, walk } from '../../src/js/engine.js';

export const MAX_ANSWERS = 20_000;

/**
 * Replays the form. Returns the tidied answers, or null when something doesn't fit:
 * an answer the chat would have refused, one to a question that was never reached, or a form left halfway.
 */
export function readAnswers(form, raw, max = MAX_ANSWERS) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const answers = {};
  for (;;) {
    const { at } = walk(form, answers);
    if (at === 'end') break;
    if (!Object.hasOwn(raw, at)) return null;
    const q = form.qs.find((item) => item.id === at);
    const given = raw[at];
    if (given !== null && !['string', 'number'].includes(typeof given) && !(q.type === 'multi' && Array.isArray(given) && given.length <= 100 && given.every((v) => typeof v === 'string'))) return null;
    const result = check(q, given);
    if (!result.ok) return null;
    answers[at] = result.value;
  }
  if (Object.keys(raw).length !== Object.keys(answers).length) return null;
  return JSON.stringify(answers).length <= max ? answers : null;
}

const escape = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const oneLine = (text) => String(text).replace(/[\p{Cc}\p{Zl}\p{Zp}\s]+/gu, ' ').trim();

/** The email a form owner gets. `link` opens the form, or is '' when it would be too long to be useful. */
export function answerEmail(form, answers, { link, stop, canReply = true }) {
  const rows = summary(form, answers);
  const name = oneLine(form.title) || 'Untitled form';
  const asked = canReply && form.qs.find((q) => q.type === 'email' && isAnswered(answers[q.id]));
  const why = 'You’re getting this because someone filled in your BotForm form. BotForm sends the answers on and doesn’t keep them.';
  const reply = asked ? `Reply to this email and it goes to ${display(asked, answers[asked.id])}.` : '';
  const text = [
    name, '',
    ...rows.map((row) => `${row.key}:\n${row.text}\n`),
    '--', reply, why, link && `The form: ${link}`, `Stop emails from this form: ${stop}`,
  ].filter((part, i) => i < 2 || part).join('\n');
  const cell = 'padding:10px 12px;border-bottom:1px solid #dfe6e8;vertical-align:top;text-align:left;font-size:15px;line-height:1.5';
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escape(name)}</title></head>
<body style="margin:0;padding:24px 16px;background:#f3f7f7;color:#10222b;font-family:system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif">
<div style="max-width:600px;margin:0 auto">
<h1 dir="auto" style="margin:0 0 16px;font-size:22px;line-height:1.25">${escape(name)}</h1>
<table style="width:100%;border-collapse:collapse;background:#fff;border-radius:12px">
${rows.map((row) => `<tr><th scope="row" dir="auto" style="${cell};width:32%;font-weight:600">${escape(row.key)}</th><td dir="auto" style="${cell};white-space:pre-wrap;word-break:break-word">${escape(row.text)}</td></tr>`).join('\n')}
</table>
<p style="margin:16px 0 0;font-size:13px;line-height:1.6;color:#4a5c64">${reply ? `${escape(reply)}<br>` : ''}${escape(why)}<br>
${link ? `<a href="${escape(link)}" style="color:#007f54">Open the form</a> · ` : ''}<a href="${escape(stop)}" style="color:#007f54">Stop emails from this form</a></p>
</div></body></html>`;
  return { subject: `New answer: ${name}`, text, html, ...(asked ? { replyTo: plainEmail(answers[asked.id]) } : {}) };
}

export function codeEmail(code) {
  const lines = ['Type this into BotForm to have form answers sent to this address. It works for at least 15 minutes.', 'Didn’t ask for it? Ignore this email and nothing will be sent to you.'];
  return {
    subject: `Your BotForm code: ${code}`,
    text: `${code}\n\n${lines.join('\n\n')}`,
    html: `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Your BotForm code</title></head>
<body style="margin:0;padding:24px 16px;color:#10222b;font-family:system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif;font-size:15px;line-height:1.6">
<p style="margin:0 0 12px;font-size:32px;font-weight:700;letter-spacing:4px">${code}</p>
${lines.map((line) => `<p style="margin:0 0 12px">${escape(line)}</p>`).join('\n')}
</body></html>`,
  };
}
