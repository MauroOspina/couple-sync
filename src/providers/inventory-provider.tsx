import { createContext, useContext, useMemo, type PropsWithChildren } from 'react';

import {
  finishShopping,
  findProduct,
  guessCategory,
  isInCart,
  isOnList,
  NEXT_STATUS,
  withStatus,
  type Product,
  type StockStatus,
} from '@/domain/inventory';
import { DEFAULT_CATEGORY } from '@/constants/catalog';
import {
  categoryEmojis,
  categoryOptions,
  cleanCategoryName,
  findCategoryName,
  isBuiltInCategory,
  type CategoryEmojis,
  type CategoryOption,
} from '@/domain/categories';
import { capitalize, cleanIngredientName, matchKey } from '@/domain/text';
import { useSyncedCollection } from '@/hooks/use-synced-collection';
import { createId } from '@/lib/id';
import { useSession } from '@/providers/session-provider';
import { categoriesAdapter } from '@/services/categories';
import { productsAdapter } from '@/services/products';

interface InventoryContextValue {
  products: Product[];
  ready: boolean;
  pendingCount: number;
  /** Productos en la lista del mercado. */
  toBuyCount: number;
  /** Si ya existe un producto con ese nombre, lo devuelve en vez de duplicarlo. */
  addProduct: (name: string, category?: string, status?: StockStatus) => Product | null;
  updateProduct: (product: Product) => void;
  deleteProduct: (id: string) => void;
  cycleStatus: (id: string) => void;
  setStatus: (id: string, status: StockStatus) => void;
  toggleCart: (id: string) => void;
  /** Mete o saca un producto de la lista del mercado sin cambiar su estado en la despensa. */
  setOnList: (id: string, onList: boolean) => void;
  /** Lo del carrito pasa a "Hay". Devuelve qué se compró y cómo dejarlo como estaba. */
  finishShopping: () => { items: string[]; undo: () => void };
  /** Crea en "Falta" los ingredientes que no están en la despensa. Devuelve cuántos agregó. */
  addMissingToMarket: (ingredients: string[]) => number;
  refresh: () => Promise<void>;
  /** Emoji de cada categoría (las de la app con los cambios del hogar, más las propias). */
  categoryEmojis: CategoryEmojis;
  /** Categorías para elegir, en orden y con "Otros" al final. */
  categoryOptions: CategoryOption[];
  /**
   * Crea una categoría o le cambia el emoji. Con `previousName` (una propia) también la renombra
   * y mueve sus productos. Devuelve el nombre final; si ya existía una igual, devuelve esa.
   */
  saveCategory: (name: string, emoji: string, previousName?: string) => string;
  /** Borra una categoría propia; sus productos pasan a "Otros". */
  deleteCategory: (name: string) => void;
}

const InventoryContext = createContext<InventoryContextValue | null>(null);

export function InventoryProvider({ children }: PropsWithChildren) {
  const { household } = useSession();
  const { items: products, ready, pendingCount, save, remove, refresh } = useSyncedCollection(
    productsAdapter,
    household?.id ?? null,
  );
  const {
    items: customCategories,
    save: saveCategoryRow,
    remove: removeCategoryRow,
  } = useSyncedCollection(categoriesAdapter, household?.id ?? null);

  const emojis = useMemo(() => categoryEmojis(customCategories), [customCategories]);
  const options = useMemo(
    () => categoryOptions(emojis, [...new Set(products.map(product => product.category))]),
    [emojis, products],
  );

  const value = useMemo<InventoryContextValue>(() => {
    const byId = (id: string) => products.find(product => product.id === id);
    const optionNames = options.map(option => option.name);
    const rowsNamed = (name: string) => customCategories.filter(row => findCategoryName([row.name], name));
    const moveProducts = (from: string, to: string) =>
      save(products.filter(product => product.category === from).map(product => ({ ...product, category: to })));

    const createProduct = (name: string, category: string | undefined, status: StockStatus): Product => ({
      id: createId(),
      name,
      category: category ?? guessCategory(name),
      status,
      inCart: false,
    });

    return {
      products,
      ready,
      pendingCount,
      toBuyCount: products.filter(isOnList).length,
      addProduct: (rawName, category, status = 'ok') => {
        const name = capitalize(rawName);
        if (!name) return null;
        const duplicate = products.find(product => matchKey(product.name) === matchKey(name));
        if (duplicate) {
          // Si lo vuelven a pedir, vuelve a la lista aunque antes lo hubieran quitado.
          if (status !== 'ok') {
            const updated = { ...withStatus(duplicate, status), onList: null };
            if (updated.status !== duplicate.status || (duplicate.onList ?? null) !== null) save(updated);
          }
          return duplicate;
        }
        const product = createProduct(name, category, status);
        save(product);
        return product;
      },
      updateProduct: product => save(product),
      deleteProduct: id => remove(id),
      cycleStatus: id => {
        const product = byId(id);
        if (product) save(withStatus(product, NEXT_STATUS[product.status]));
      },
      setStatus: (id, status) => {
        const product = byId(id);
        if (product && product.status !== status) save(withStatus(product, status));
      },
      toggleCart: id => {
        const product = byId(id);
        if (product) save({ ...product, inCart: !product.inCart });
      },
      setOnList: (id, onList) => {
        const product = byId(id);
        if (product) save({ ...product, onList, inCart: onList ? product.inCart : false });
      },
      finishShopping: () => {
        const before = products.filter(isInCart);
        const bought = finishShopping(products);
        save(bought);
        return { items: bought.map(product => product.name), undo: () => save(before) };
      },
      addMissingToMarket: ingredients => {
        const created: Product[] = [];
        for (const ingredient of ingredients) {
          const name = cleanIngredientName(ingredient);
          if (!name || findProduct([...products, ...created], name)) continue;
          created.push(createProduct(name, undefined, 'out'));
        }
        save(created);
        return created.length;
      },
      refresh,
      categoryEmojis: emojis,
      categoryOptions: options,
      saveCategory: (rawName, emoji, previousName) => {
        const clean = cleanCategoryName(rawName);
        if (!clean) throw new Error('Escribe un nombre para la categoría.');
        const renaming = previousName !== undefined && findCategoryName([previousName], clean) === undefined;
        if (renaming && isBuiltInCategory(previousName)) throw new Error('Las categorías de la app no se pueden renombrar.');
        const existing = findCategoryName(optionNames, clean);
        if (renaming && existing) throw new Error(`Ya existe la categoría "${existing}".`);
        // Crear una que ya existe: se usa esa, sin cambiarle nada.
        if (previousName === undefined && existing) return existing;

        const name = renaming ? clean : (existing ?? previousName ?? clean);
        const [row, ...duplicates] = rowsNamed(previousName ?? name);
        if (renaming && previousName) moveProducts(previousName, name);
        saveCategoryRow({ id: row?.id ?? createId(), name, emoji });
        duplicates.forEach(duplicate => removeCategoryRow(duplicate.id));
        return name;
      },
      deleteCategory: name => {
        if (isBuiltInCategory(name)) return;
        moveProducts(name, DEFAULT_CATEGORY);
        rowsNamed(name).forEach(row => removeCategoryRow(row.id));
      },
    };
  }, [products, ready, pendingCount, save, remove, refresh, emojis, options, customCategories, saveCategoryRow, removeCategoryRow]);

  return <InventoryContext.Provider value={value}>{children}</InventoryContext.Provider>;
}

export function useInventory(): InventoryContextValue {
  const context = useContext(InventoryContext);
  if (!context) throw new Error('useInventory debe usarse dentro de <InventoryProvider>');
  return context;
}
