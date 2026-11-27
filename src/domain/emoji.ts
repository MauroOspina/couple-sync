/**
 * Emojis escritos con el teclado. Un emoji puede ser varios caracteres: tonos de piel (👍🏽),
 * uniones con ZWJ (👨‍👩‍👧), banderas (🇨🇴), teclas (1️⃣)... Aquí se separan en "grupos" sin depender
 * de `Intl.Segmenter`, que Hermes no trae.
 */

const ZWJ = 0x200d;
const KEYCAP = 0x20e3;

const isVariationSelector = (cp: number) => cp === 0xfe0f || cp === 0xfe0e;
const isSkinTone = (cp: number) => cp >= 0x1f3fb && cp <= 0x1f3ff;
const isRegionalIndicator = (cp: number) => cp >= 0x1f1e6 && cp <= 0x1f1ff;
const isTag = (cp: number) => cp >= 0xe0020 && cp <= 0xe007f;
/** Base de un emoji: símbolos y pictogramas (no letras, aunque tengan tilde). */
const isEmojiBase = (cp: number) => cp === 0xa9 || cp === 0xae || cp >= 0x2000;
const isKeycapBase = (cp: number) => (cp >= 0x30 && cp <= 0x39) || cp === 0x23 || cp === 0x2a;

/** Los emojis del texto, en orden. Ignora letras, números y espacios sueltos. */
export function emojiClusters(text: string): string[] {
  const cps = Array.from(text).map(char => char.codePointAt(0) ?? 0);
  const clusters: string[] = [];
  let index = 0;

  while (index < cps.length) {
    const start = index;
    const cp = cps[index];

    // Teclas: 1️⃣, #️⃣
    if (isKeycapBase(cp)) {
      let next = index + 1;
      if (isVariationSelector(cps[next])) next++;
      if (cps[next] === KEYCAP) {
        clusters.push(String.fromCodePoint(...cps.slice(start, next + 1)));
        index = next + 1;
      } else {
        index++;
      }
      continue;
    }

    // Banderas: dos indicadores regionales seguidos.
    if (isRegionalIndicator(cp)) {
      const end = isRegionalIndicator(cps[index + 1]) ? index + 2 : index + 1;
      clusters.push(String.fromCodePoint(...cps.slice(start, end)));
      index = end;
      continue;
    }

    if (!isEmojiBase(cp) || cp === ZWJ || isVariationSelector(cp) || isSkinTone(cp) || isTag(cp)) {
      index++;
      continue;
    }

    index++;
    while (index < cps.length) {
      const current = cps[index];
      if (isVariationSelector(current) || isSkinTone(current) || isTag(current) || current === KEYCAP) {
        index++;
      } else if (current === ZWJ && index + 1 < cps.length) {
        index += 2;
      } else {
        break;
      }
    }
    clusters.push(String.fromCodePoint(...cps.slice(start, index)));
  }

  return clusters;
}

/** El último emoji escrito (el teclado lo agrega al final), o `null` si no hay ninguno. */
export function lastEmoji(text: string): string | null {
  const clusters = emojiClusters(text);
  return clusters.length ? clusters[clusters.length - 1] : null;
}
