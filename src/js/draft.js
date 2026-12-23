// What the builder does to a form, as pure functions. A draft is a form plus notes only the builder needs.
import { walk } from './engine.js';
import { blankForm, normalize, suggestKey, uniqueKey } from './schema.js';

/** What a first-time visitor sees: short, and already a conversation. */
export const starter = () => ({
  ...blankForm(),
  hello: 'Hi, I’m Pip. Two quick questions and you’re done.',
  bye: 'Thank you, {Name}. We’ll be in touch.',
  qs: [
    { id: 'q1', type: 'text', text: 'What’s your name?', key: 'Name', auto: true, required: true },
    { id: 'q2', type: 'long', text: 'Nice to meet you, {Name}. How can we help?', key: 'Help', auto: true, required: true },
  ],
});

export function freshId(form) {
  const used = new Set(form.qs.map((q) => q.id));
  for (let n = form.qs.length + 1; ; n += 1) if (!used.has(`q${n}`)) return `q${n}`;
}

const otherKeys = (form, id) => form.qs.filter((q) => q.id !== id && q.key).map((q) => q.key);

export function blankQuestion(form, type) {
  const q = { id: freshId(form), type, text: '' };
  if (type === 'say') return q;
  if (type === 'choice' || type === 'multi') q.options = [];
  if (type === 'rating') q.max = 5;
  return { ...q, auto: true, required: true, key: uniqueKey(suggestKey('', type), otherKeys(form)) };
}

/** Switching type keeps whatever still makes sense. Jumps compare answers, so they start again. */
export function changeType(form, id, type) {
  const old = form.qs.find((q) => q.id === id);
  const next = { ...blankQuestion(form, type), id, text: old.text };
  if (type !== 'say') {
    next.required = old.required ?? true;
    next.auto = old.key ? old.auto : true;
    next.key = next.auto ? uniqueKey(suggestKey(old.text, type), otherKeys(form, id)) : old.key;
    if (old.hint) next.hint = old.hint;
    if (next.options && old.options) Object.assign(next, { options: old.options, other: old.other });
  }
  return { ...form, qs: form.qs.map((q) => (q.id === id ? next : q)) };
}

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Renames a column and every {slot} that points at it. */
export function renameKey(form, id, key) {
  const old = form.qs.find((q) => q.id === id)?.key;
  const slot = new RegExp(`\\{\\s*${escape(old ?? '')}\\s*(?=[:|}])`, 'gi');
  const follow = (text) => (old && key ? String(text ?? '').replace(slot, () => `{${key}`) : text);
  return {
    ...form,
    bye: follow(form.bye),
    qs: form.qs.map((q) => ({ ...q, text: follow(q.text), ...(q.id === id ? { key } : {}) })),
  };
}

/** New question text. The column name keeps following it until someone types their own. */
export function changeText(form, id, text) {
  const next = { ...form, qs: form.qs.map((q) => (q.id === id ? { ...q, text } : q)) };
  const q = next.qs.find((item) => item.id === id);
  return q.auto ? renameKey(next, id, uniqueKey(suggestKey(text, q.type), otherKeys(form, id))) : next;
}

/** Rewording one choice takes the jumps that compare against it along. */
export function changeOptions(form, id, options) {
  return {
    ...form,
    qs: form.qs.map((q) => {
      if (q.id !== id) return q;
      const same = q.options.length === options.length;
      const rules = same && q.rules?.map((r) => {
        const i = q.options.findIndex((o) => o.trim() && o.trim() === r.value);
        return i < 0 ? r : { ...r, value: options[i].trim() };
      });
      return { ...q, options, ...(rules ? { rules } : {}) };
    }),
  };
}

const jumps = (form) => normalize(form).qs.reduce((n, q) => n + (q.rules?.length ?? 0), 0);

/** Moves a question. `lost` counts jumps that would now point backwards and are removed. */
export function move(form, from, to) {
  const qs = [...form.qs];
  qs.splice(to, 0, ...qs.splice(from, 1));
  const at = new Map(qs.map((q, i) => [q.id, i]));
  const next = { ...form, qs: qs.map((q, i) => (q.rules ? { ...q, rules: q.rules.filter((r) => r.to === 'end' || at.get(r.to) > i) } : q)) };
  return { form: next, lost: Math.max(0, jumps(form) - jumps(next)) };
}

export function duplicate(form, id) {
  const i = form.qs.findIndex((q) => q.id === id);
  const copy = { ...structuredClone(form.qs[i]), id: freshId(form) };
  if (copy.key) copy.key = uniqueKey(copy.key, otherKeys(form));
  return { form: { ...form, qs: form.qs.toSpliced(i + 1, 0, copy) }, id: copy.id };
}

export function remove(form, id) {
  return { ...form, qs: form.qs.filter((q) => q.id !== id).map((q) => (q.rules ? { ...q, rules: q.rules.filter((r) => r.to !== id) } : q)) };
}

/** A believable answer, for the preview and for test rows. */
export function sample(q) {
  if (/^name$/i.test(q.key)) return 'Asha';
  switch (q.type) {
    case 'email': return 'asha@example.com';
    case 'phone': return '+00 0000 000000';
    case 'number': return q.min ?? q.max ?? 3;
    case 'url': return 'https://example.com/';
    case 'choice': return q.options[0] ?? 'First choice';
    case 'multi': return q.options.length ? q.options.slice(0, 2) : ['First choice'];
    case 'yesno': return 'Yes';
    case 'rating': return q.max;
    case 'nps': return 9;
    case 'date': return '2027-01-15';
    default: return 'Sample answer';
  }
}

/** Sample answers for a whole run through the form, following its jumps. */
export function sampleAnswers(form) {
  const answers = {};
  for (let { at } = walk(form, answers); at !== 'end'; { at } = walk(form, answers)) answers[at] = sample(form.qs.find((q) => q.id === at));
  return answers;
}

/** Stand-ins for everything asked before one question, so {Name} reads naturally while it is being written. */
export const samplesBefore = (form, id) => {
  const i = form.qs.findIndex((q) => q.id === id);
  return Object.fromEntries((i < 0 ? form.qs : form.qs.slice(0, i)).filter((q) => q.type !== 'say').map((q) => [q.id, sample(q)]));
};
