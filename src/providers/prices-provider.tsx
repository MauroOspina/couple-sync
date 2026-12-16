import { createContext, useContext, useMemo, type PropsWithChildren } from 'react';

import { todayISO } from '@/domain/dates';
import {
  knownPresentation,
  pendingPurchases,
  priceStatsByItem,
  recentStores,
  type PendingPurchase,
  type PriceStats,
  type Purchase,
  type PurchaseItem,
  type PurchaseSource,
} from '@/domain/prices';
import { matchReceiptLine, receiptKey, searchProducts, suggestReceiptMatches } from '@/domain/receipt';
import { matchKey } from '@/domain/text';
import { useSyncedCollection } from '@/hooks/use-synced-collection';
import { createId } from '@/lib/id';
import { useInventory } from '@/providers/inventory-provider';
import { useSession } from '@/providers/session-provider';
import { purchaseItemsAdapter, purchasesAdapter } from '@/services/purchases';

/** Una línea de la compra: producto, presentación y lo pagado (sin precio no se guarda). */
export type PurchaseItemDraft = Omit<PurchaseItem, 'id' | 'purchaseId' | 'updatedAt'> & {
  /** Línea que ya existía (al completar una compra pendiente). */
  id?: string;
};

export interface PurchaseDraft {
  /** Compra pendiente que se completa; sin él se crea una nueva. */
  id?: string;
  store: string;
  purchasedOn?: string;
  source?: PurchaseSource;
  items: PurchaseItemDraft[];
}

interface PricesContextValue {
  ready: boolean;
  purchases: Purchase[];
  /** Estadísticas del producto con ese nombre (sin importar mayúsculas, tildes ni plurales), si tiene precios. */
  statsFor: (name: string) => PriceStats | undefined;
  stats: Map<string, PriceStats>;
  /** Tiendas usadas, la más reciente primero. */
  stores: string[];
  /** Compras terminadas en el súper que esperan sus precios. */
  pending: PendingPurchase[];
  /** Al terminar el mercado: guarda qué se compró hoy, sin precios. */
  startPurchase: (names: string[]) => Purchase | null;
  /** Guarda (o completa) una compra. Las líneas sin precio se quitan y el total es la suma. */
  savePurchase: (draft: PurchaseDraft) => Purchase | null;
  /** Borra una compra y sus productos. */
  discardPurchase: (id: string) => void;
  /**
   * Producto del hogar que corresponde a una línea de factura ("HUEVO AA ROJO X30" → "Huevos"):
   * lo aprendido de facturas anteriores o el nombre más parecido de la despensa y el historial.
   */
  matchReceipt: (raw: string) => string | null;
  /** Productos parecidos a una línea de factura que no se reconoció, para elegir con un toque. */
  suggestReceipt: (raw: string) => string[];
  /** Productos de la despensa (primero) y del historial que coinciden con lo escrito. */
  searchProducts: (query: string) => string[];
}

const PricesContext = createContext<PricesContextValue | null>(null);

export function PricesProvider({ children }: PropsWithChildren) {
  const { household } = useSession();
  const householdId = household?.id ?? null;
  const {
    items: purchases,
    ready: purchasesReady,
    save: savePurchaseRow,
    remove: removePurchaseRow,
  } = useSyncedCollection(purchasesAdapter, householdId);
  const { items, ready: itemsReady, save: saveItems, remove: removeItem } = useSyncedCollection(purchaseItemsAdapter, householdId);

  const stats = useMemo(() => priceStatsByItem(items, purchases), [items, purchases]);
  const stores = useMemo(() => recentStores(purchases), [purchases]);
  const pending = useMemo(() => pendingPurchases(purchases, items), [purchases, items]);

  // Para emparejar facturas: nombres conocidos (despensa + historial) y lo aprendido de cada corrección.
  const { products } = useInventory();
  const candidates = useMemo(() => {
    const names = new Map<string, string>();
    // La despensa primero (y con su nombre), luego lo que solo está en el historial de compras.
    for (const name of [...products.map(product => product.name), ...items.map(item => item.itemName)]) {
      const key = matchKey(name);
      if (name.trim() && !names.has(key)) names.set(key, name.trim());
    }
    return [...names.values()];
  }, [items, products]);
  const learned = useMemo(() => {
    const map = new Map<string, string>();
    // Lo más reciente gana: si se corrigió una línea, la corrección queda.
    const sorted = [...items].sort((a, b) => (a.updatedAt ?? '').localeCompare(b.updatedAt ?? ''));
    for (const item of sorted) {
      const key = receiptKey(item.label);
      if (key && item.label !== item.itemName) map.set(key, item.itemName);
    }
    return map;
  }, [items]);

  const value = useMemo<PricesContextValue>(() => {
    const itemsOf = (purchaseId: string) => items.filter(item => item.purchaseId === purchaseId);

    return {
      ready: purchasesReady && itemsReady,
      purchases,
      stats,
      statsFor: name => stats.get(matchKey(name)),
      stores,
      pending,
      startPurchase: names => {
        const clean = names.map(name => name.trim()).filter(Boolean);
        if (clean.length === 0) return null;
        const purchase: Purchase = { id: createId(), store: '', purchasedOn: todayISO(), total: null, source: 'manual' };
        savePurchaseRow(purchase);
        saveItems(
          clean.map(name => {
            // La presentación de la última vez, para que al anotar la factura solo falte el precio.
            const last = knownPresentation(stats.get(matchKey(name)));
            return {
              id: createId(),
              purchaseId: purchase.id,
              itemName: name,
              label: name,
              quantity: last?.quantity ?? null,
              unit: last?.unit ?? null,
              pack: last?.pack ?? null,
              units: 1,
              price: null,
            };
          }),
        );
        return purchase;
      },
      savePurchase: draft => {
        const lines = draft.items.filter(item => item.itemName.trim() && item.price !== null && item.price > 0);
        const existing = draft.id ? purchases.find(purchase => purchase.id === draft.id) : undefined;
        if (lines.length === 0) return null;
        const purchase: Purchase = {
          id: existing?.id ?? createId(),
          store: draft.store.trim(),
          purchasedOn: draft.purchasedOn ?? existing?.purchasedOn ?? todayISO(),
          total: lines.reduce((sum, item) => sum + (item.price ?? 0), 0),
          source: draft.source ?? existing?.source ?? 'manual',
        };
        savePurchaseRow(purchase);
        saveItems(lines.map(item => ({ ...item, id: item.id ?? createId(), purchaseId: purchase.id, itemName: item.itemName.trim() })));
        // Lo que se quitó o quedó sin precio sale de la compra.
        const kept = new Set(lines.map(item => item.id).filter(Boolean));
        if (existing) itemsOf(existing.id).filter(item => !kept.has(item.id)).forEach(item => removeItem(item.id));
        return purchase;
      },
      discardPurchase: id => {
        itemsOf(id).forEach(item => removeItem(item.id));
        removePurchaseRow(id);
      },
      matchReceipt: raw => matchReceiptLine(raw, candidates, learned),
      suggestReceipt: raw => suggestReceiptMatches(raw, candidates),
      searchProducts: query => searchProducts(query, candidates),
    };
  }, [
    purchasesReady,
    itemsReady,
    purchases,
    items,
    stats,
    stores,
    pending,
    savePurchaseRow,
    saveItems,
    removePurchaseRow,
    removeItem,
    candidates,
    learned,
  ]);

  return <PricesContext.Provider value={value}>{children}</PricesContext.Provider>;
}

export function usePrices(): PricesContextValue {
  const context = useContext(PricesContext);
  if (!context) throw new Error('usePrices debe usarse dentro de <PricesProvider>');
  return context;
}
