import { getTextWidth, measureTextWrap, pxTruncate } from '@evenrealities/pretext';

const G2_LINE_HEIGHT_PX = 27;

/** Truncates a single line to fit inside a container width minus `2 * inset` (border + padding). */
export function fitSingleLine(text: string, containerWidth: number, inset = 0): string {
  const maxPx = Math.max(16, containerWidth - 2 * inset);
  return pxTruncate(text.replace(/[\r\n]+/g, ' ').trim(), maxPx);
}

function wrapParagraph(paragraph: string, maxPx: number): string[] {
  const clean = paragraph.trim();
  if (!clean) return [''];
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (getTextWidth(candidate) <= maxPx) {
      current = candidate;
    } else if (!current) {
      lines.push(pxTruncate(word, maxPx));
    } else {
      lines.push(current);
      current = getTextWidth(word) <= maxPx ? word : pxTruncate(word, maxPx);
    }
  }
  if (current) lines.push(current);
  return lines;
}

/** Measures and fits multiline text to a G2 text container (`27px` LVGL line height). */
export function fitMultiline(
  text: string,
  containerWidth: number,
  containerHeight: number,
  inset = 0,
  tailMode = false,
): string {
  const innerW = Math.max(24, containerWidth - 2 * inset);
  const innerH = Math.max(G2_LINE_HEIGHT_PX, containerHeight - 2 * inset);
  const maxLines = Math.max(1, Math.floor(innerH / G2_LINE_HEIGHT_PX));

  const quick = measureTextWrap(text, innerW);
  if (quick.lineCount <= maxLines) {
    return text;
  }

  const lines: string[] = [];
  for (const para of text.split(/\r?\n/)) {
    lines.push(...wrapParagraph(para, innerW));
  }

  if (lines.length <= maxLines) {
    return lines.join('\n');
  }

  if (tailMode) {
    return lines.slice(-maxLines).join('\n');
  }

  const head = lines.slice(0, maxLines);
  const lastIdx = head.length - 1;
  head[lastIdx] = pxTruncate(`${head[lastIdx]}`, Math.max(24, innerW - 4));
  return head.join('\n');
}
