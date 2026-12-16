import { parseMoney } from '@/domain/prices';
import { capitalize, matchKey, normalizeText } from '@/domain/text';

/**
 * Facturas de supermercado (Colombia). La foto la lee el teléfono (ML Kit) y devuelve líneas con
 * su posición; aquí se arman las filas, se sacan producto y precio, y se emparejan con los productos
 * del hogar. También se lee lo que se pega desde Gemini ("producto | presentación | precio").
 */

export interface OcrLine {
  text: string;
  frame: { left: number; top: number; right: number; bottom: number };
}

export interface ReceiptLine {
  /** Texto tal como venía en la factura: con él se aprende a qué producto corresponde. */
  raw: string;
  /** Descripción limpia y legible: "Atun van camps 3x80g". */
  description: string;
  /** Total pagado por la línea. */
  price: number;
  units: number;
  /** Presentación, si se supo ("725 g" de algo pesado, o la que escribió Gemini). */
  presentation: string;
}

export interface Receipt {
  lines: ReceiptLine[];
  /** El TOTAL impreso en la factura, para comparar con la suma. */
  total: number | null;
  /** Cadena reconocida en el encabezado (D1, Éxito, Ara...), si se supo. */
  store: string | null;
}

const STORES: [RegExp, string][] = [
  [/\bd1\b|koba/i, 'D1'],
  [/[eé]xito/i, 'Éxito'],
  [/\bara\b|jer[oó]nimo martins/i, 'Ara'],
  [/ol[ií]mpica/i, 'Olímpica'],
  [/carulla/i, 'Carulla'],
  [/\bjumbo\b|cencosud/i, 'Jumbo'],
  [/\bmetro\b/i, 'Metro'],
  [/makro/i, 'Makro'],
  [/\beuro\b/i, 'Euro'],
  [/colsubsidio/i, 'Colsubsidio'],
  [/pricesmart/i, 'PriceSmart'],
  [/surtimax|surtimayorista/i, 'Surtimax'],
  [/\bisimo\b/i, 'Ísimo'],
  [/alkosto|ktronix/i, 'Alkosto'],
];

/** Cadena del encabezado (primeras filas). */
export function detectStore(rows: string[]): string | null {
  const header = rows.slice(0, 8).join(' ');
  return STORES.find(([pattern]) => pattern.test(header))?.[1] ?? null;
}

/**
 * Arma las filas de la factura. La lectura del teléfono devuelve las columnas por separado (número,
 * cantidad, código, descripción, valor) y la foto casi nunca está derecha: primero se calcula la
 * inclinación (el ángulo con el que más líneas quedan alineadas en filas) y luego se agrupan las
 * líneas por altura ya enderezada, de izquierda a derecha.
 */
export function rowsFromOcr(lines: OcrLine[]): string[] {
  const valid = lines.filter(line => line.text.trim() && line.frame.bottom > line.frame.top);
  if (valid.length === 0) return [];
  const heights = valid.map(line => line.frame.bottom - line.frame.top).sort((a, b) => a - b);
  const height = heights[Math.floor(heights.length / 2)];
  const points = valid.map(line => ({
    line,
    x: (line.frame.left + line.frame.right) / 2,
    y: (line.frame.top + line.frame.bottom) / 2,
  }));

  /** Agrupa por altura enderezada con una pendiente dada (Δy por cada píxel a la derecha). */
  const group = (slope: number, tolerance: number) => {
    const sorted = points.map(point => ({ ...point, level: point.y - point.x * slope })).sort((a, b) => a.level - b.level);
    const rows: { level: number; items: typeof sorted }[] = [];
    for (const point of sorted) {
      const last = rows[rows.length - 1];
      if (last && point.level - last.level <= tolerance) {
        last.items.push(point);
        last.level = last.items.reduce((sum, item) => sum + item.level, 0) / last.items.length;
      } else {
        rows.push({ level: point.level, items: [point] });
      }
    }
    return rows;
  };

  // El ángulo correcto es el que deja menos filas (las columnas de una misma fila se alinean).
  let best = { slope: 0, rows: Number.POSITIVE_INFINITY };
  for (let degrees = -10; degrees <= 10.001; degrees += 0.25) {
    const slope = Math.tan((degrees * Math.PI) / 180);
    const count = group(slope, height * 0.45).length;
    if (count < best.rows || (count === best.rows && Math.abs(slope) < Math.abs(best.slope))) best = { slope, rows: count };
  }

  return group(best.slope, height * 0.5).map(row =>
    row.items
      .sort((a, b) => a.line.frame.left - b.line.frame.left)
      .map(item => item.line.text.trim())
      .join('  '),
  );
}

/** Letras, incluidas tildes y ñ (sin `\p{L}`, por compatibilidad con el motor JS del teléfono). */
const LETTER = 'a-zA-Z\u00C0-\u00FF';
const THREE_LETTERS = new RegExp(`[${LETTER}]{3,}`);
const NOT_TEXT = new RegExp(`[^${LETTER}0-9\\s.,/%-]`, 'g');

/** Plata: "4.950", "15,950" (el D1 separa miles con coma), "$ 12.500", "15900". */
const MONEY = String.raw`\$?\s?\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{2})?|\$?\s?\d{3,7}`;
/** Precio al final de la fila; después puede venir el tipo de IVA: una letra o un número ("2,500 A", "7,900 6"). */
const TRAILING_PRICE = new RegExp(`(-?(?:${MONEY}))(?:\\s+[A-Z0-9*])?\\s*$`, 'i');
/**
 * Valor unitario en una fila de caja: con separador de miles o hasta 5 cifras. Sin este límite, un
 * código de barras partido por la lectura ("7702025 152001") se tomaba como precio ($7.702.025).
 */
const UNIT_PRICE = String.raw`\$?\s?\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{2})?|\$?\s?\d{3,5}`;
/**
 * Producto en una fila de caja (D1, Ara y otros POS): "CANT UM  VALOR_U  CÓDIGO  DESCRIPCIÓN".
 * Ej: "4  2 UN  1,250  7700304628155  AGUA CON GAS  2,500  A". El precio se calcula como
 * cantidad × valor unitario, así no depende de la columna VALOR (que con la foto inclinada se corre).
 */
const POS_ITEM = new RegExp(
  `(?:^|\\s)(\\d+(?:[.,]\\d+)?)\\s*(UN|UND|UNID|KG|KL|LB)\\s+(${UNIT_PRICE})\\s+(\\d{6,14})\\s+([${LETTER}][${LETTER}0-9 ./%-]*?)(?=\\s+(?:${MONEY})(?:\\s|$)|\\s+\\d{1,3}\\s+\\d+(?:[.,]\\d+)?\\s*(?:UN|UND|UNID|KG|KL|LB)\\b|\\s*$)`,
  'gi',
);
/**
 * Sin cantidad (la foto la perdió): "VALOR_U  CÓDIGO  DESCRIPCIÓN", se toma 1 unidad. El valor debe
 * tener miles o 4-5 cifras para no confundirlo con el número de fila ni con un código.
 */
const POS_SIMPLE = new RegExp(
  `(?:^|\\s)(\\$?\\s?\\d{1,3}(?:[.,]\\d{3})+|\\$?\\s?\\d{4,5})\\s+(\\d{6,14})\\s+([${LETTER}][${LETTER}0-9 ./%-]*?)(?=\\s+(?:${MONEY})(?:\\s|$)|\\s*$)`,
  'gi',
);
/**
 * Columnas del encabezado de la tabla ("#I CAN UM VALOR U CODIGO DESCRIPCION VALOR ID"). Con dos o
 * más tipos distintos la fila es el encabezado: lo de arriba (tienda, cliente, fecha) no son productos.
 */
const HEADER_KINDS = [/\b(descripci[oó]n|art[ií]culo|producto|detalle)\b/i, /\b(valor|precio|vlr)\b/i, /\b(cant|can|cantidad)\b/i, /\bc[oó]d(igo)?\b/i, /\bum\b/i];
const isHeader = (row: string) => HEADER_KINDS.filter(kind => kind.test(row)).length >= 2;
/** Palabras del encabezado: si la foto juntó el encabezado con el primer producto, se quitan. */
const HEADER_WORDS =
  /(?:^|\s)(?:#\s*i?|item|it|cant|can|cantidad|um|u\.m\.?|valor\s+u(?:nit(?:ario)?)?\.?|valor|vlr|precio|plu|c[oó]d(?:igo)?|descripci[oó]n|art[ií]culo|producto|detalle|id)(?=\s|$)/gi;
/** La lectura a veces mete un espacio en la plata: "15, 950" → "15,950". */
const fixMoney = (text: string) => text.replace(/(\d)\s?([.,])\s(\d{3})(?!\d)/g, '$1$2$3').replace(/(\d)\s([.,])(\d{3})(?!\d)/g, '$1$2$3');
/** Código de barras partido por la lectura: "7702025 152001" → "7702025152001" (EAN-13 colombiano o con 0). */
const joinBarcode = (text: string) =>
  text.replace(/(^|\s)((?:77|0)\d{2,10})\s(\d{1,11})(?=\s|$)/g, (whole, start: string, a: string, b: string) => ((a + b).length === 13 ? `${start}${a}${b}` : whole));
/** Arreglos de la lectura del teléfono antes de leer la fila. */
const fixOcr = (text: string) => joinBarcode(fixMoney(text));
const SKIP =
  /\b(sub\s?total|total|iva|base|cambio|efectivo|tarj|debito|credito|nit|resoluci|factura|cufe|art[ií]culos|items|recibido|vuelto|redondeo|propina|impuesto|caja|cajero|fecha|hora|tel|direcci|pago|pagado|rrn|apro|recibo|excluido|exento|contado|generaci|cliente|consumidor|vigencia|prefijo|trx)\w*/i;
const DISCOUNT = /\b(desc|descuento|ahorro|dcto|promo)\w*/i;
const TOTAL = /^\s*total\b(?!\s*(art|items|iva))/i;
const CODE = /\b\d{6,14}\b/;
const QUANTITY_TIMES = /(\d+(?:[.,]\d+)?)\s*(un|und|kg|x)\b\s*(x\s*)?(\$?\s?\d{1,3}(?:[.,]\d{3})+|\d{3,7})?/i;

function cleanDescription(text: string): string {
  const clean = text
    .replace(new RegExp(CODE.source, 'g'), ' ')
    .replace(QUANTITY_TIMES, ' ')
    .replace(/\b\d+(?:[.,]\d+)?\s*(?:un|und|unid)\b/gi, ' ')
    .replace(/\$?\s?\b\d{1,3}(?:[.,]\d{3})+\b/g, ' ')
    .replace(/^(?:\s*\d{1,3}\b)+/, '')
    .replace(/\s[a-z0-9*]\s*$/i, '')
    .replace(NOT_TEXT, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return capitalize(clean.toLowerCase());
}

/** El texto de la factura sin el código de barras: "HELADO DE YOG". */
export const receiptLabel = (raw: string) => raw.replace(new RegExp(CODE.source, 'g'), ' ').replace(/\s+/g, ' ').trim();

function quantityInfo(text: string): { units: number; presentation: string } {
  const weight = /(\d+[.,]\d+)\s*kg/i.exec(text);
  if (weight) {
    const grams = Math.round(Number(weight[1].replace(',', '.')) * 1000);
    return { units: 1, presentation: `${grams} g` };
  }
  // "2 UN X 3.450": después de la x viene un precio (miles o 3+ cifras), no "3X80G".
  const times = /(?:^|\s)(\d{1,2})\s*(?:un|und)?\s*x\s*\$?\s?(?:\d{1,3}[.,]\d{3}|\d{3,})(?![a-zA-Z\u00C0-\u00FF\d])/i.exec(text);
  return { units: times ? Number(times[1]) : 1, presentation: '' };
}

/** Productos de una fila de caja (puede haber más de uno si la foto juntó dos filas). */
function posItems(text: string): ReceiptLine[] {
  const items: ReceiptLine[] = [];
  const matches = [...text.matchAll(POS_ITEM)];
  const found =
    matches.length > 0
      ? matches.map(([, quantity, unit, unitPrice, code, description]) => [quantity, unit, unitPrice, code, description])
      : [...text.matchAll(POS_SIMPLE)].map(([, unitPrice, code, description]) => ['1', 'UN', unitPrice, code, description]);
  for (const [rawQuantity, unit, rawUnitPrice, code, rawDescription] of found) {
    const unitPrice = parseMoney(rawUnitPrice);
    const description = cleanDescription(rawDescription);
    const quantity = Number(rawQuantity.replace(',', '.'));
    if (!unitPrice || !description || !Number.isFinite(quantity) || quantity <= 0) continue;
    const weighed = /^(kg|kl)$/i.test(unit);
    items.push({
      raw: `${code} ${rawDescription.trim()}`,
      description,
      price: Math.round(unitPrice * quantity),
      units: weighed ? 1 : Math.max(1, Math.round(quantity)),
      presentation: weighed ? `${Math.round(quantity * 1000)} g` : '',
    });
  }
  return items;
}

/**
 * Lee las filas de una factura: productos con precio y el total impreso. Si encuentra el
 * encabezado de la tabla, empieza ahí; termina en el TOTAL (lo de abajo es pago, IVA, resolución...).
 */
export function parseReceiptRows(rows: string[]): Receipt {
  const lines: ReceiptLine[] = [];
  let total: number | null = null;
  /** Descripción que quedó sin precio: el precio suele venir en la fila siguiente. */
  let waiting: string | null = null;
  const header = rows.findIndex(isHeader);

  for (const [index, row] of rows.entries()) {
    if (index < header) continue;
    // El encabezado puede traer pegado el primer producto: se le quitan las palabras de columnas.
    const text = fixOcr(index === header ? row.replace(HEADER_WORDS, ' ').replace(HEADER_WORDS, ' ') : row)
      .replace(/\s+/g, ' ')
      .trim();
    if (!text) continue;
    const priceMatch = TRAILING_PRICE.exec(text);

    if (TOTAL.test(text)) {
      if (priceMatch) total = parseMoney(priceMatch[1]);
      break;
    }
    if (priceMatch && (DISCOUNT.test(text) || priceMatch[1].trim().startsWith('-'))) {
      const discount = parseMoney(priceMatch[1]);
      const last = lines[lines.length - 1];
      if (discount && last) last.price = Math.max(0, last.price - discount);
      continue;
    }
    const pos = posItems(text);
    if (pos.length > 0) {
      lines.push(...pos);
      waiting = null;
      continue;
    }
    if (SKIP.test(text)) {
      waiting = null;
      continue;
    }
    // Seis o más cifras sin separador es un código (o un pedazo), no un precio.
    if (priceMatch && /^\d{6,}$/.test(priceMatch[1].trim())) continue;
    const before = priceMatch ? text.slice(0, priceMatch.index) : text;
    const hasWords = THREE_LETTERS.test(before.replace(QUANTITY_TIMES, ''));
    if (!priceMatch) {
      if (hasWords) waiting = text;
      continue;
    }
    const price = parseMoney(priceMatch[1]);
    if (!price) continue;
    const source = hasWords ? before : waiting;
    if (!source) continue;
    const info = quantityInfo(hasWords ? text : `${waiting} ${text}`);
    const description = cleanDescription(source);
    if (description) lines.push({ raw: source.replace(/^\s*\d{1,3}\s+(?=\d)/, '').trim(), description, price, ...info });
    waiting = null;
  }
  return { lines, total, store: detectStore(rows) };
}

/**
 * Lee lo que se pega desde Gemini: una línea por producto, "producto | presentación | precio"
 * (o "producto | precio"). La línea TOTAL da el total. Si viene en otro formato, se intenta como factura.
 */
export function parsePastedReceipt(text: string): Receipt {
  const rows = text
    .split(/\r?\n/)
    .map(row => row.replace(/^\s*[-*•]\s*/, '').trim())
    .filter(Boolean);
  if (!rows.some(row => row.includes('|'))) return parseReceiptRows(rows);

  const lines: ReceiptLine[] = [];
  let total: number | null = null;
  for (const row of rows) {
    const fields = row.split('|').map(field => field.trim());
    if (fields.length < 2) continue;
    const price = parseMoney(fields[fields.length - 1]);
    const name = fields[0].replace(/\*\*/g, '').trim();
    if (!price || !name || /^-+$/.test(name)) continue;
    if (/^total\b/i.test(name)) {
      total = price;
      continue;
    }
    if (/^producto$/i.test(name)) continue;
    lines.push({
      raw: name,
      description: capitalize(name),
      price,
      units: 1,
      presentation: fields.length >= 3 ? fields[1] : '',
    });
  }
  return { lines, total, store: null };
}

/** Instrucciones para Gemini: devuelve la factura en el formato que entiende `parsePastedReceipt`. */
export function receiptPrompt(): string {
  return [
    'Te paso la foto de una factura de supermercado en Colombia.',
    'Devuélveme SOLO los productos, uno por línea, con este formato exacto:',
    'producto | presentación | precio total pagado',
    '- producto: nombre claro en español, sin códigos (ej: Atún en aceite, Huevos AA).',
    '- presentación: tamaño si aparece (ej: 3 und, 500 g, 1 L, 725 g). Vacío si no se sabe.',
    '- precio: lo que se pagó por esa línea, ya con descuentos, sin puntos ni signo $ (ej: 12500).',
    'Al final una línea: TOTAL | | valor total de la factura.',
    'Sin encabezados, sin tablas y sin explicación.',
  ].join('\n');
}

const STOP = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'en', 'con', 'x', 'und', 'un', 'gr', 'g', 'kg', 'ml', 'lt', 'l', 'pet', 'bol', 'unid']);

function tokens(text: string): string[] {
  return normalizeText(text)
    .replace(/[^a-z\s]/g, ' ')
    .split(/\s+/)
    .filter(word => word.length >= 2 && !STOP.has(word));
}

/**
 * Clave para recordar una línea de factura. Si trae código de barras, el código (es el mismo en
 * cada compra); si no, el texto sin mayúsculas, tildes, números ni signos.
 */
export function receiptKey(raw: string): string {
  const code = /\b\d{8,14}\b/.exec(raw);
  return code ? `ean:${code[0]}` : tokens(raw).join(' ');
}

/** Parecido entre la línea de la factura y un producto, de 0 a 1. Acepta palabras cortadas ("MANTEQ"). */
export function similarity(raw: string, candidate: string): number {
  const a = tokens(raw);
  const b = tokens(candidate);
  if (a.length === 0 || b.length === 0) return 0;
  const same = (x: string, y: string) => x === y || (Math.min(x.length, y.length) >= 3 && (x.startsWith(y) || y.startsWith(x)));
  const matched = b.filter(word => a.some(other => same(word, other))).length;
  return (2 * matched) / (a.length + b.length) + (matched === b.length ? 0.2 : 0);
}

/**
 * Producto del hogar que corresponde a una línea de factura: primero lo aprendido (misma línea,
 * corregida antes), si no el nombre más parecido. `null` si nada se parece lo suficiente.
 */
export function matchReceiptLine(raw: string, candidates: string[], learned: Map<string, string>): string | null {
  const remembered = learned.get(receiptKey(raw));
  if (remembered) return remembered;
  let best: { name: string; score: number } | null = null;
  for (const name of candidates) {
    const score = similarity(raw, name);
    if (score >= 0.6 && (!best || score > best.score || (score === best.score && name.length > best.name.length))) {
      best = { name, score };
    }
  }
  return best?.name ?? null;
}

/** Productos del hogar algo parecidos a la línea (para elegir con un toque), del más parecido al menos. */
export function suggestReceiptMatches(raw: string, candidates: string[], limit = 3): string[] {
  // La primera palabra de la factura suele ser el producto ("QUESILLO taja"): debe coincidir.
  const [head] = tokens(raw);
  const sameWord = (x: string, y: string) => x === y || (Math.min(x.length, y.length) >= 3 && (x.startsWith(y) || y.startsWith(x)));
  return candidates
    .filter(name => head !== undefined && tokens(name).some(word => sameWord(word, head)))
    .map(name => ({ name, score: similarity(raw, name) }))
    .filter(entry => entry.score >= 0.34)
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, 'es'))
    .slice(0, limit)
    .map(entry => entry.name);
}

/**
 * Busca productos por nombre para elegir con un toque: cada palabra escrita debe ser el comienzo de
 * alguna palabra del nombre, sin importar tildes ("jam ser" → "Jamón Serrano"). Primero los que
 * empiezan por lo escrito; si no, en el orden recibido (la despensa va primero).
 */
export function searchProducts(query: string, candidates: string[], limit = 8): string[] {
  const words = normalizeText(query).split(/[^a-z0-9]+/).filter(Boolean);
  if (words.length === 0) return [];
  const wordsOf = (name: string) => normalizeText(name).split(/[^a-z0-9]+/).filter(Boolean);
  return candidates
    .map((name, index) => ({ name, index, parts: wordsOf(name) }))
    .filter(entry => words.every(word => entry.parts.some(part => part.startsWith(word))))
    .sort((a, b) => Number(!a.parts[0]?.startsWith(words[0])) - Number(!b.parts[0]?.startsWith(words[0])) || a.index - b.index)
    .slice(0, limit)
    .map(entry => entry.name);
}

export interface ReceiptAssignment {
  line: ReceiptLine;
  /** Producto del hogar, o `null` si no se reconoció (la persona elige el nombre). */
  item: string | null;
  /** Línea de la compra que llena (por posición), o `null` si se agrega como nueva. */
  target: number | null;
}

/**
 * Reparte lo leído de una factura entre las líneas de la compra: cada producto reconocido llena
 * la primera línea igual que aún no tiene precio; lo demás se agrega como línea nueva.
 */
export function assignReceipt(
  existing: { name: string; hasPrice: boolean }[],
  lines: ReceiptLine[],
  match: (raw: string) => string | null,
): ReceiptAssignment[] {
  const used = new Set<number>();
  return lines.map(line => {
    const item = match(line.raw);
    const key = item ? matchKey(item) : null;
    const target = key ? existing.findIndex((entry, index) => !used.has(index) && !entry.hasPrice && matchKey(entry.name) === key) : -1;
    if (target >= 0) used.add(target);
    return { line, item, target: target >= 0 ? target : null };
  });
}
