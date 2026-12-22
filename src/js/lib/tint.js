// Per-line syntax tinting. Each function returns [[class, text], ...]; classes are defined in site.css.

const isUrl = (s) => /^\s*(https?|mailto|tel|dns|openpgp4fpr):/i.test(s);

/** "Key: value  # comment" files: robots.txt, security.txt. */
export const keyed = (inlineComments = true) => (line) => {
  if (/^\s*#/.test(line)) return [['tc', line]];
  const cut = inlineComments ? line.search(/\s#/) : -1;
  const body = cut < 0 ? line : line.slice(0, cut);
  const m = body.match(/^([^:]+:)(.*)$/);
  const out = m ? [['tk', m[1]], [isUrl(m[2]) ? 'tu' : 'tv', m[2]]] : [['tv', body]];
  if (cut >= 0) out.push(['tc', line.slice(cut)]);
  return out;
};

export function markdown(line) {
  if (/^#/.test(line)) return [['tk', line]];
  if (/^>/.test(line)) return [['ts', '>'], ['tv', line.slice(1)]];
  const base = line.match(/^(Base URL:)(.*)$/);
  if (base) return [['tk', base[1]], ['tu', base[2]]];
  const m = line.match(/^(\s*[-*+]\s*\[)([^\]]*)(\]\()([^)]*)(\))(.*)$/);
  if (m) return [['tc', m[1]], ['tv', m[2]], ['tc', m[3]], ['tu', m[4]], ['tc', m[5]], ['tv', m[6]]];
  return [['tv', line]];
}

export function ads(line) {
  if (/^\s*#/.test(line)) return [['tc', line]];
  const variable = line.match(/^(\s*[A-Za-z]+)(=)(.*)$/);
  if (variable) return [['tk', variable[1]], ['tc', '='], ['tu', variable[3]]];
  const hash = line.indexOf('#');
  const body = hash < 0 ? line : line.slice(0, hash);
  const out = body.split(/(,)/).map((part, i) => [part === ',' ? 'tc' : i === 0 ? 'tu' : /^\s*(DIRECT|RESELLER)\s*$/i.test(part) ? 'tk' : 'tv', part]);
  if (hash >= 0) out.push(['tc', line.slice(hash)]);
  return out;
}

export function markup(line) {
  return line.split(/(<[^>]*>)/).filter(Boolean).flatMap((part) => {
    if (!part.startsWith('<')) return [[isUrl(part) ? 'tu' : 'tv', part]];
    return part.split(/("[^"]*")/).filter(Boolean).map((p) => [p.startsWith('"') ? 'tu' : 'tk', p]);
  });
}

export function config(line) {
  if (/^\s*#/.test(line)) return [['tc', line]];
  if (/^\s*</.test(line)) return markup(line);
  const m = line.match(/^(\s*)(X-Robots-Tag|add_header|Header set|location)(.*)$/);
  return m ? [['tv', m[1]], ['tk', m[2]], ['tv', m[3]]] : [['tv', line]];
}
