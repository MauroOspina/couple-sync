import { createContext, useContext, useMemo, type PropsWithChildren } from 'react';

import { todayISO } from '@/domain/dates';
import {
  priceStatsByItem,
  recentStores,
  type PriceStats,
  type Purchase,
  type PurchaseItem,
  type PurchaseSource,
} from '@/domain/prices';
import { matchKey } from '@/domain/text';
import { useSyncedCollection } from '@/hooks/use-synced-collection';
import { createId } from '@/lib/id';
import { useSession } from '@/providers/session-provider';
import { purchaseItemsAdapter, purchasesAdapter } from '@/services/purchases';

/** Un precio para guardar: producto, presentación y lo pagado. */
export type PurchaseItemDraft = Omit<PurchaseItem, 'id' | 'purchaseId' | 'updatedAt'>;

export interface PurchaseDraft {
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
  /** Guarda una compra con sus precios. El total es la suma de los precios. */
  savePurchase: (draft: PurchaseDraft) => Purchase | null;
}

const PricesContext = createContext<PricesContextValue | null>(null);

export function PricesProvider({ children }: PropsWithChildren) {
  const { household } = useSession();
  const householdId = household?.id ?? null;
  const { items: purchases, ready: purchasesReady, save: savePurchaseRow } = useSyncedCollection(purchasesAdapter, householdId);
  const { items, ready: itemsReady, save: saveItems } = useSyncedCollection(purchaseItemsAdapter, householdId);

  const stats = useMemo(() => priceStatsByItem(items, purchases), [items, purchases]);
  const stores = useMemo(() => recentStores(purchases), [purchases]);

  const value = useMemo<PricesContextValue>(
    () => ({
      ready: purchasesReady && itemsReady,
      purchases,
      stats,
      statsFor: name => stats.get(matchKey(name)),
      stores,
      savePurchase: draft => {
        const lines = draft.items.filter(item => item.itemName.trim() && item.price > 0);
        if (lines.length === 0) return null;
        const purchase: Purchase = {
          id: createId(),
          store: draft.store.trim(),
          purchasedOn: draft.purchasedOn ?? todayISO(),
          total: lines.reduce((sum, item) => sum + item.price, 0),
          source: draft.source ?? 'manual',
        };
        // Primero la compra: sus precios dependen de ella en la base de datos.
        savePurchaseRow(purchase);
        saveItems(lines.map(item => ({ ...item, id: createId(), purchaseId: purchase.id, itemName: item.itemName.trim() })));
        return purchase;
      },
    }),
    [purchasesReady, itemsReady, purchases, stats, stores, savePurchaseRow, saveItems],
  );

  return <PricesContext.Provider value={value}>{children}</PricesContext.Provider>;
}

export function usePrices(): PricesContextValue {
  const context = useContext(PricesContext);
  if (!context) throw new Error('usePrices debe usarse dentro de <PricesProvider>');
  return context;
}
