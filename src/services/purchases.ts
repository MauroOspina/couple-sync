import type { Purchase, PurchaseItem, PurchaseSource } from '@/domain/prices';
import { toPriceUnit } from '@/domain/prices';
import { asyncStorageCache, type CollectionAdapter } from '@/services/collection';
import { asNullableString, asString } from '@/services/rows';

/** Las columnas `numeric` pueden llegar como número o como texto. */
function asAmount(value: unknown): number | null {
  const parsed = typeof value === 'string' ? Number(value) : value;
  return typeof parsed === 'number' && Number.isFinite(parsed) ? parsed : null;
}

const toSource = (value: unknown): PurchaseSource => (value === 'receipt' || value === 'import' ? value : 'manual');

export const purchasesAdapter: CollectionAdapter<Purchase> = {
  table: 'purchases',
  fromRow: row => ({
    id: asString(row.id),
    store: asString(row.store),
    purchasedOn: asString(row.purchased_on).slice(0, 10),
    total: asAmount(row.total),
    source: toSource(row.source),
    updatedAt: asNullableString(row.updated_at),
  }),
  toRow: (purchase, householdId) => ({
    id: purchase.id,
    household_id: householdId,
    store: purchase.store,
    purchased_on: purchase.purchasedOn,
    total: purchase.total,
    source: purchase.source,
    updated_at: purchase.updatedAt ?? new Date().toISOString(),
  }),
  ...asyncStorageCache<Purchase>('purchases'),
};

export const purchaseItemsAdapter: CollectionAdapter<PurchaseItem> = {
  table: 'purchase_items',
  fromRow: row => ({
    id: asString(row.id),
    purchaseId: asString(row.purchase_id),
    itemName: asString(row.item_name),
    label: asString(row.label),
    quantity: asAmount(row.quantity),
    unit: toPriceUnit(row.unit),
    pack: asAmount(row.pack),
    units: asAmount(row.units) ?? 1,
    price: asAmount(row.price) ?? 0,
    updatedAt: asNullableString(row.updated_at),
  }),
  toRow: (item, householdId) => ({
    id: item.id,
    household_id: householdId,
    purchase_id: item.purchaseId,
    item_name: item.itemName,
    label: item.label,
    quantity: item.quantity,
    unit: item.unit,
    pack: item.pack,
    units: item.units,
    price: item.price,
    updated_at: item.updatedAt ?? new Date().toISOString(),
  }),
  ...asyncStorageCache<PurchaseItem>('purchase-items'),
};
