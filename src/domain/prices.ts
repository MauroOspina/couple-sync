import type { SyncedItem } from '@/domain/collection';
import type { ISODate } from '@/domain/dates';
import { matchKey } from '@/domain/text';

/**
 * Precios: cada compra (tienda + fecha) y lo que se pagó por cada producto. Las estadísticas se
 * calculan por producto (nombre, sin mayúsculas ni tildes) comparando en $/kg, $/L o $/und, para
 * que presentaciones distintas (Salsa 200 g y 400 g) se puedan comparar, sin perder cuánto vale cada una.
 */

/** Unidad de la cantidad: gramos, mililitros o unidades. */
export type PriceUnit = 'g' | 'ml' | 'und';
export type PurchaseSource = 'manual' | 'receipt' | 'import';

export interface Purchase extends SyncedItem {
  store: string;
  purchasedOn: ISODate;
  total: number | null;
  source: PurchaseSource;
}

export interface PurchaseItem extends SyncedItem {
  purchaseId: string;
  /** Producto al que pertenece el precio (une el historial con la despensa). */
  itemName: string;
  /** Presentación tal como se compró: "Tortillas 6und 180gr". */
  label: string;
  quantity: number | null;
  unit: PriceUnit | null;
  /** Unidades del paquete cuando la cantidad es peso o volumen (6 tortillas de 180 g). */
  pack: number | null;
  /** Cuántos se llevaron de esa presentación. El precio es el total de la línea. */
  units: number;
  /** `null` mientras la compra está pendiente (la factura se anota después). */
  price: number | null;
}

/** Una compra terminada en el súper cuyos precios aún no se anotan. */
export const isPendingPurchase = (purchase: Pick<Purchase, 'total'>) => purchase.total === null;

export interface PendingPurchase {
  purchase: Purchase;
  items: PurchaseItem[];
}

/** Compras pendientes con sus productos, la más reciente primero. */
export function pendingPurchases(purchases: Purchase[], items: PurchaseItem[]): PendingPurchase[] {
  return purchases
    .filter(isPendingPurchase)
    .sort((a, b) => b.purchasedOn.localeCompare(a.purchasedOn))
    .map(purchase => ({ purchase, items: items.filter(item => item.purchaseId === purchase.id) }));
}

type Priced = PurchaseItem & { price: number };
const hasPrice = (item: PurchaseItem): item is Priced => item.price !== null && item.price > 0;

export interface Presentation {
  quantity: number | null;
  unit: PriceUnit | null;
  pack: number | null;
}

export const PRICE_UNITS: PriceUnit[] = ['g', 'ml', 'und'];
export const BASE_LABEL: Record<PriceUnit, string> = { g: 'kg', ml: 'L', und: 'und' };

export const toPriceUnit = (value: unknown): PriceUnit | null =>
  value === 'g' || value === 'ml' || value === 'und' ? value : null;

const QUANTITY_TOKEN = /(\d+(?:[.,]\d+)?)\s*(kg|kilos?|gr|grs|g|gramos?|ml|lt|l|litros?|und|unds|unidades|tacos)(?![a-záéíóúñ])/gi;

/**
 * Separa nombre y presentación: "Tortillas 6und 180gr" → Tortillas, 180 g, paquete de 6.
 * "Pechuga 1,5kg" → 1500 g. Solo unidades ("Atunes 3und") → 3 und.
 */
export function parsePresentation(text: string): Presentation & { name: string } {
  let quantity: number | null = null;
  let unit: PriceUnit | null = null;
  let count: number | null = null;
  for (const [, raw, rawUnit] of text.matchAll(QUANTITY_TOKEN)) {
    const value = Number(raw.replace(',', '.'));
    const u = rawUnit.toLowerCase();
    if (u.startsWith('k')) [quantity, unit] = [value * 1000, 'g'];
    else if (u.startsWith('g')) [quantity, unit] = [value, 'g'];
    else if (u === 'ml') [quantity, unit] = [value, 'ml'];
    else if (u.startsWith('l')) [quantity, unit] = [value * 1000, 'ml'];
    else count = value;
  }
  const name = text.replace(QUANTITY_TOKEN, ' ').replace(/\s+/g, ' ').trim().replace(/[-·,]+$/, '').trim();
  if (quantity === null && count !== null) return { name, quantity: count, unit: 'und', pack: null };
  return { name, quantity, unit, pack: count };
}

const number = (value: number) => value.toLocaleString('es-CO', { maximumFractionDigits: 2 });

/** "600 g", "1,5 kg", "1 L", "3 und", "6 und · 180 g". Vacío si no se sabe. */
export function formatPresentation({ quantity, unit, pack }: Presentation): string {
  if (!quantity || !unit) return '';
  let main: string;
  if (unit === 'und') main = `${number(quantity)} und`;
  else if (quantity >= 1000) main = `${number(quantity / 1000)} ${unit === 'g' ? 'kg' : 'L'}`;
  else main = `${number(quantity)} ${unit === 'g' ? 'g' : 'ml'}`;
  return pack ? `${number(pack)} und · ${main}` : main;
}

/** "$4.600" (pesos, sin decimales). */
export function formatMoney(value: number): string {
  return `$${Math.round(value).toLocaleString('es-CO')}`;
}

/**
 * Lee un precio: "4.600", "$ 12.500", "4600" y también "15,950" (las facturas del D1 separan miles
 * con coma) → número. Solo un separador seguido de 1 o 2 cifras al final se toma como decimal.
 * `null` si no hay.
 */
export function parseMoney(text: string): number | null {
  const clean = text.replace(/[^\d,.]/g, '');
  if (!clean) return null;
  let value: number;
  if (/^\d{1,3}([.,]\d{3})+$/.test(clean)) value = Number(clean.replace(/[.,]/g, ''));
  else {
    const decimal = /[.,](\d{1,2})$/.exec(clean);
    const whole = (decimal ? clean.slice(0, decimal.index) : clean).replace(/[.,]/g, '');
    value = Number(decimal ? `${whole}.${decimal[1]}` : whole);
  }
  return Number.isFinite(value) && value > 0 ? Math.round(value) : null;
}

/** Precio de una sola unidad de la presentación (si se llevaron 2, la mitad de la línea). */
export const pricePerPresentation = (item: { price: number; units: number }) => item.price / (item.units > 0 ? item.units : 1);

/** Precio por kg, L o und. `null` si no se sabe la cantidad. */
export function unitPrice(item: { price: number; units: number } & Pick<PurchaseItem, 'quantity' | 'unit'>): number | null {
  if (!item.quantity || !item.unit) return null;
  const perPresentation = pricePerPresentation(item);
  return item.unit === 'und' ? perPresentation / item.quantity : (perPresentation / item.quantity) * 1000;
}

export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export interface Range {
  min: number;
  max: number;
  median: number;
  mean: number;
  count: number;
}

function rangeOf(values: number[]): Range {
  return {
    min: Math.min(...values),
    max: Math.max(...values),
    median: median(values),
    mean: values.reduce((sum, value) => sum + value, 0) / values.length,
    count: values.length,
  };
}

export interface PriceRecord {
  price: number;
  date: ISODate;
  store: string;
  label: string;
}

export interface PresentationStats extends Presentation {
  /** "600 g" o, si no se sabe la cantidad, la presentación como se compró. */
  title: string;
  prices: Range;
  last: PriceRecord;
}

export interface PriceStats {
  /** Precio por kg / L / und, en la unidad de la última compra. `null` si no hay cantidades. */
  base: PriceUnit | null;
  perUnit: Range | null;
  presentations: PresentationStats[];
  last: PriceRecord & Presentation;
  count: number;
  /** Lo que se espera pagar: la mediana de la presentación que más se compra últimamente. */
  estimate: number;
}

const presentationKey = (item: Pick<PurchaseItem, 'quantity' | 'unit' | 'pack' | 'label' | 'itemName'>) =>
  item.quantity && item.unit ? `${item.quantity}|${item.unit}|${item.pack ?? ''}` : `label|${matchKey(item.label || item.itemName)}`;

/** Estadísticas de un producto a partir de todos sus precios (los que aún no tienen precio no cuentan). */
export function priceStats(items: PurchaseItem[], purchases: Map<string, Purchase>): PriceStats | null {
  const dated = items
    .filter(hasPrice)
    .map(item => ({ item, purchase: purchases.get(item.purchaseId) }))
    .filter((entry): entry is { item: Priced; purchase: Purchase } => entry.purchase !== undefined)
    .sort((a, b) => a.purchase.purchasedOn.localeCompare(b.purchase.purchasedOn));
  if (dated.length === 0) return null;

  const record = ({ item, purchase }: (typeof dated)[number]): PriceRecord => ({
    price: pricePerPresentation(item),
    date: purchase.purchasedOn,
    store: purchase.store,
    label: item.label || item.itemName,
  });

  const latest = dated[dated.length - 1];
  const base = latest.item.unit;
  const perUnitValues = dated
    .filter(({ item }) => item.unit === base)
    .map(({ item }) => unitPrice(item))
    .filter((value): value is number => value !== null);

  const groups = new Map<string, typeof dated>();
  for (const entry of dated) groups.set(presentationKey(entry.item), [...(groups.get(presentationKey(entry.item)) ?? []), entry]);
  const presentations = [...groups.values()]
    .map(group => {
      const last = group[group.length - 1];
      const presentation = { quantity: last.item.quantity, unit: last.item.unit, pack: last.item.pack };
      return {
        ...presentation,
        title: formatPresentation(presentation) || last.item.label || last.item.itemName,
        prices: rangeOf(group.map(entry => pricePerPresentation(entry.item))),
        last: record(last),
      };
    })
    // Lo más reciente primero.
    .sort((a, b) => b.last.date.localeCompare(a.last.date));

  return {
    base: perUnitValues.length ? base : null,
    perUnit: perUnitValues.length ? rangeOf(perUnitValues) : null,
    presentations,
    last: { ...record(latest), quantity: latest.item.quantity, unit: latest.item.unit, pack: latest.item.pack },
    count: dated.length,
    estimate: presentations[0].prices.median,
  };
}

/**
 * Presentación con la que se suele comprar: la de la compra más reciente que la tenga anotada
 * (una compra sin tamaño no borra lo que ya se sabía). Vacía si nunca se anotó.
 */
export function knownPresentation(stats: PriceStats | undefined | null): Presentation | null {
  const found = stats?.presentations.find(presentation => presentation.quantity && presentation.unit);
  return found ? { quantity: found.quantity, unit: found.unit, pack: found.pack } : null;
}

/** Estadísticas de todos los productos, por nombre (`matchKey`). */
export function priceStatsByItem(items: PurchaseItem[], purchases: Purchase[]): Map<string, PriceStats> {
  const byId = new Map(purchases.map(purchase => [purchase.id, purchase]));
  const groups = new Map<string, PurchaseItem[]>();
  for (const item of items) {
    const key = matchKey(item.itemName);
    if (key) groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  const stats = new Map<string, PriceStats>();
  for (const [key, group] of groups) {
    const result = priceStats(group, byId);
    if (result) stats.set(key, result);
  }
  return stats;
}

/** Cuánto costaría una lista: suma de los estimados y cuántos productos no tienen precio aún. */
export function estimateList(names: string[], stats: Map<string, PriceStats>): { total: number; priced: number; missing: number } {
  let total = 0;
  let priced = 0;
  for (const name of names) {
    const found = stats.get(matchKey(name));
    if (found) {
      total += found.estimate;
      priced += 1;
    }
  }
  return { total, priced, missing: names.length - priced };
}

/** Tiendas usadas, de la más reciente a la más vieja, sin repetir. */
export function recentStores(purchases: Purchase[], limit = 6): string[] {
  const stores: string[] = [];
  for (const purchase of [...purchases].sort((a, b) => b.purchasedOn.localeCompare(a.purchasedOn))) {
    const store = purchase.store.trim();
    if (store && !stores.some(existing => matchKey(existing) === matchKey(store))) stores.push(store);
    if (stores.length >= limit) break;
  }
  return stores;
}

/** Texto corto para la fila del mercado: "≈ $4.600 · 1 L · $4.200–$5.100". */
export function priceHint(stats: PriceStats): string {
  const [current] = stats.presentations;
  const parts = [`≈ ${formatMoney(stats.estimate)}`];
  const size = formatPresentation(current);
  if (size) parts.push(size);
  if (current.prices.count > 1 && current.prices.max > current.prices.min) {
    parts.push(`${formatMoney(current.prices.min)}–${formatMoney(current.prices.max)}`);
  }
  return parts.join(' · ');
}
