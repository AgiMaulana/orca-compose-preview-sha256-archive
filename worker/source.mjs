// Keep offsets and newlines intact while hiding comments and Kotlin literals.
export function maskKotlin(source) {
  const out = source.split('');
  const hide = (a, b) => { for (let j = a; j < b; j++) if (out[j] !== '\n' && out[j] !== '\r') out[j] = ' '; };
  for (let i = 0; i < source.length;) {
    const start = i;
    if (source.startsWith('//', i)) {
      i = source.indexOf('\n', i + 2); if (i < 0) i = source.length;
    } else if (source.startsWith('/*', i)) {
      i += 2; let depth = 1;
      while (i < source.length && depth) {
        if (source.startsWith('/*', i)) { depth++; i += 2; }
        else if (source.startsWith('*/', i)) { depth--; i += 2; }
        else i++;
      }
    } else if (source.startsWith('"""', i)) {
      const end = source.indexOf('"""', i + 3); i = end < 0 ? source.length : end + 3;
    } else if ('"\'`'.includes(source[i])) {
      const quote = source[i++];
      while (i < source.length) { if (source[i] === '\\' && quote !== '`') i += 2; else if (source[i++] === quote) break; }
    } else { i++; continue; }
    hide(start, Math.min(i, source.length));
  }
  return out.join('');
}

function skipArgs(mask, pos) {
  if (mask[pos] !== '(') return pos;
  let depth = 0;
  do { if (mask[pos] === '(') depth++; else if (mask[pos] === ')') depth--; pos++; } while (pos < mask.length && depth);
  return pos;
}

export function discoverPreviews(source) {
  const mask = maskKotlin(source);
  const imp = mask.match(/^\s*import\s+androidx\.compose\.ui\.tooling\.preview\.Preview(?:\s+as\s+(\w+))?\s*$/m);
  const names = new Set(imp ? [imp[1] || 'Preview'] : []);
  names.add('androidx.compose.ui.tooling.preview.Preview');
  const pkg = mask.match(/^\s*package\s+([\w.]+)/m)?.[1] || '';
  const found = new Map();
  const annotations = /@([\w.]+)/g;
  for (let match; (match = annotations.exec(mask));) {
    if (!names.has(match[1])) continue;
    let p = annotations.lastIndex;
    while (/\s/.test(mask[p] || '') && p < mask.length) p++;
    p = skipArgs(mask, p);
    // A preview annotation may be followed by other annotations and modifiers.
    while (p < mask.length) {
      const rest = mask.slice(p);
      const space = rest.match(/^\s+/); if (space) { p += space[0].length; continue; }
      const ann = rest.match(/^@[\w.]+/);
      if (ann) { p += ann[0].length; while (mask[p] === ' ') p++; p = skipArgs(mask, p); continue; }
      const mod = rest.match(/^(?:private|internal|public|protected|suspend|inline|tailrec|operator|infix|external|actual|expect|override|open|final|abstract)\b/);
      if (mod) { p += mod[0].length; continue; }
      const fun = rest.match(/^fun\s+(?:<[^>]+>\s*)?([\w]+)\s*\(/);
      if (fun) {
        const line = source.slice(0, p).split('\n').length;
        const name = fun[1];
        if (!found.has(p)) found.set(p, { name, package: pkg, line, annotationLine: source.slice(0, match.index).split('\n').length });
      }
      break;
    }
  }
  return [...found.values()];
}
