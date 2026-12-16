import { clamp, positive } from './timing.ts';

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
export function graphemes(text: string): string[] {
  return Array.from(segmenter.segment(text), s => s.segment);
}
/** A grapheme-safe reveal, not a UTF-16 substring. */
export function revealText(text: string, progress: number): string {
  const parts = graphemes(text);
  return parts.slice(0, Math.floor(clamp(progress) * parts.length)).join('');
}
/** Escape text for HTML/SVG text or quoted attribute contexts. Not a URL/CSS sanitizer. */
export function escapeHtml(text: string): string {
  return text.replace(
    /[&<>"']/gu,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
}
/** Greedy word wrapping with explicit newline preservation; oversized words split by grapheme. */
export function wrapText(text: string, maxWidth: number, measure: (text: string) => number): string[] {
  positive(maxWidth, 'maxWidth');
  const fits = (s: string) => {
    const w = measure(s);
    if (!Number.isFinite(w) || w < 0) throw new RangeError('invalid text measurement');
    return w <= maxWidth;
  };
  const out: string[] = [];
  for (const paragraph of text.split(/\r\n|\r|\n/u)) {
    let line = '';
    for (const word of paragraph.trim().split(/\s+/u).filter(Boolean)) {
      const candidate = line ? `${line} ${word}` : word;
      if (fits(candidate)) {
        line = candidate;
        continue;
      }
      if (line) {
        out.push(line);
        line = '';
      }
      if (fits(word)) {
        line = word;
        continue;
      }
      for (const part of graphemes(word)) {
        if (line && !fits(line + part)) {
          out.push(line);
          line = '';
        }
        line += part;
      }
    }
    out.push(line);
  }
  return out;
}
