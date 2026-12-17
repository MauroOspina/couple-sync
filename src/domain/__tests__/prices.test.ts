import { formatMonthYear, formatShortDate, priceWhen } from '@/domain/dates';
import {
  estimateList,
  parseMoney,
  pendingPurchases,
  formatMoney,
  formatPresentation,
  knownPresentation,
  median,
  parsePresentation,
  priceHint,
  priceStatsByItem,
  recentStores,
  unitPrice,
  type Purchase,
  type PurchaseItem,
} from '@/domain/prices';

const purchase = (id: string, date: string, store = 'D1'): Purchase => ({ id, store, purchasedOn: date, total: 1000, source: 'import' });
let n = 0;
const item = (purchaseId: string, itemName: string, price: number | null, extra: Partial<PurchaseItem> = {}): PurchaseItem => ({
  id: `i${(n += 1)}`,
  purchaseId,
  itemName,
  label: itemName,
  quantity: null,
  unit: null,
  pack: null,
  units: 1,
  price,
  ...extra,
});

describe('prices', () => {
  it('separa nombre y presentación', () => {
    expect(parsePresentation('Tortillas 6und 180gr')).toEqual({ name: 'Tortillas', quantity: 180, unit: 'g', pack: 6 });
    expect(parsePresentation('Pechuga pollo mediana 1,5kg')).toMatchObject({ name: 'Pechuga pollo mediana', quantity: 1500, unit: 'g' });
    expect(parsePresentation('Leche entera Colanta 6600ml')).toMatchObject({ quantity: 6600, unit: 'ml' });
    expect(parsePresentation('Jugo mandarina 1L')).toMatchObject({ name: 'Jugo mandarina', quantity: 1000, unit: 'ml' });
    expect(parsePresentation('Atunes personal 3und')).toEqual({ name: 'Atunes personal', quantity: 3, unit: 'und', pack: null });
    expect(parsePresentation('Ducales 4 tacos')).toMatchObject({ name: 'Ducales', quantity: 4, unit: 'und' });
    expect(parsePresentation('Jabón Loza725ml')).toMatchObject({ name: 'Jabón Loza', quantity: 725, unit: 'ml' });
    expect(parsePresentation('Pesto')).toEqual({ name: 'Pesto', quantity: null, unit: null, pack: null });
  });

  it('formatea presentaciones y plata', () => {
    expect(formatPresentation({ quantity: 600, unit: 'g', pack: null })).toBe('600 g');
    expect(formatPresentation({ quantity: 1500, unit: 'g', pack: null })).toBe('1,5 kg');
    expect(formatPresentation({ quantity: 1000, unit: 'ml', pack: null })).toBe('1 L');
    expect(formatPresentation({ quantity: 180, unit: 'g', pack: 6 })).toBe('6 und · 180 g');
    expect(formatPresentation({ quantity: null, unit: null, pack: null })).toBe('');
    expect(formatMoney(4600)).toBe('$4.600');
    expect(formatMoney(1234567.4)).toBe('$1.234.567');
  });

  it('calcula precio por kg, L o und', () => {
    expect(unitPrice({ price: 3900, units: 1, quantity: 600, unit: 'g' })).toBe(6500);
    expect(unitPrice({ price: 9000, units: 2, quantity: 3, unit: 'und' })).toBe(1500);
    expect(unitPrice({ price: 9000, units: 1, quantity: null, unit: null })).toBeNull();
  });

  it('lee precios escritos a la colombiana', () => {
    expect(parseMoney('4.600')).toBe(4600);
    expect(parseMoney('$ 12.500')).toBe(12500);
    expect(parseMoney('4600')).toBe(4600);
    expect(parseMoney('1.234.567')).toBe(1234567);
    expect(parseMoney('15,950')).toBe(15950);
    expect(parseMoney('108,510')).toBe(108510);
    expect(parseMoney('1,250')).toBe(1250);
    expect(parseMoney('12.500,50')).toBe(12501);
    expect(parseMoney('4,5')).toBe(5);
    expect(parseMoney('')).toBeNull();
    expect(parseMoney('0')).toBeNull();
    expect(formatShortDate('2026-03-10', '2026-12-15')).toBe('10 mar');
    expect(formatShortDate('2025-12-29', '2026-12-15')).toBe('29 dic 2025');
  });

  it('mediana', () => {
    expect(median([5, 1, 3])).toBe(3);
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });

  it('une presentaciones del mismo producto y compara por kg', () => {
    const purchases = [purchase('p1', '2026-01-10', 'Éxito'), purchase('p2', '2026-02-10'), purchase('p3', '2026-03-10')];
    const items = [
      item('p1', 'Salsa Showy', 4000, { label: 'Salsa Showy 200gr', quantity: 200, unit: 'g' }),
      item('p2', 'salsa showy', 7000, { label: 'Salsa Showy 400g', quantity: 400, unit: 'g' }),
      item('p3', 'Salsa Showy', 6000, { label: 'Salsa Showy 400g', quantity: 400, unit: 'g' }),
    ];
    const stats = priceStatsByItem(items, purchases).get('salsa showy');
    expect(stats).toBeDefined();
    expect(stats?.base).toBe('g');
    expect(stats?.perUnit).toMatchObject({ min: 15000, max: 20000, count: 3 });
    expect(stats?.presentations.map(p => p.title)).toEqual(['400 g', '200 g']);
    expect(stats?.presentations[0].prices).toMatchObject({ min: 6000, max: 7000, median: 6500 });
    expect(stats?.estimate).toBe(6500);
    expect(stats?.last).toMatchObject({ price: 6000, store: 'D1', date: '2026-03-10' });
    expect(priceHint(stats!)).toBe('≈ $6.500 · 400 g · $6.000–$7.000');
  });

  it('sin cantidad compara por presentación', () => {
    const stats = priceStatsByItem([item('p1', 'Pesto', 9000), item('p2', 'Pesto', 11000)], [purchase('p1', '2026-01-01'), purchase('p2', '2026-02-01')]).get('pesto');
    expect(stats?.base).toBeNull();
    expect(stats?.perUnit).toBeNull();
    expect(stats?.estimate).toBe(10000);
  });

  it('las compras pendientes no cuentan en las estadísticas hasta tener precio', () => {
    const purchases = [purchase('p1', '2026-01-01'), { ...purchase('p2', '2026-12-16'), total: null }];
    const items = [item('p1', 'Huevos', 15000), item('p2', 'Huevos', null), item('p2', 'Leche entera', null)];
    const stats = priceStatsByItem(items, purchases);
    expect(stats.get('huevo')?.count).toBe(1);
    expect(stats.has('leche entera')).toBe(false);
    const pending = pendingPurchases(purchases, items);
    expect(pending).toHaveLength(1);
    expect(pending[0].purchase.id).toBe('p2');
    expect(pending[0].items.map(entry => entry.itemName)).toEqual(['Huevos', 'Leche entera']);
  });

  it('estima la lista y lista las tiendas recientes', () => {
    const purchases = [purchase('p1', '2026-01-01', 'Éxito'), purchase('p2', '2026-02-01', 'D1'), purchase('p3', '2026-03-01', 'éxito')];
    const stats = priceStatsByItem([item('p1', 'Huevos', 15000), item('p2', 'Leche entera', 5000)], purchases);
    expect(estimateList(['Huevo', 'Leche entera', 'Papaya'], stats)).toEqual({ total: 20000, priced: 2, missing: 1 });
    expect(recentStores(purchases)).toEqual(['éxito', 'D1']);
  });
});

describe('presentación conocida', () => {
  it('usa la última compra que tenga tamaño, aunque la más reciente no lo tenga', () => {
    const purchases = [purchase('a', '2026-01-01'), purchase('b', '2026-02-01'), purchase('c', '2026-03-01')];
    const stats = priceStatsByItem(
      [
        item('a', 'Mermelada', 6000, { quantity: 250, unit: 'g' }),
        item('b', 'Mermelada', 6500, { quantity: 200, unit: 'g' }),
        item('c', 'Mermelada', 2490),
        item('a', 'Soda', 2100),
      ],
      purchases,
    );
    expect(knownPresentation(stats.get('mermelada'))).toEqual({ quantity: 200, unit: 'g', pack: null });
    expect(knownPresentation(stats.get('soda'))).toBeNull();
    expect(knownPresentation(undefined)).toBeNull();
  });
});

describe('cuándo y dónde', () => {
  it('muestra mes y año, y la tienda si se sabe', () => {
    expect(formatMonthYear('2026-09-24')).toBe('Sep 2026');
    expect(priceWhen({ date: '2026-09-24', store: 'D1' })).toBe('D1 · Sep 2026');
    expect(priceWhen({ date: '2025-12-29', store: '' })).toBe('Dic 2025');
  });
});
