import { CATEGORIES, DEFAULT_CATEGORY } from '@/constants/catalog';
import type { SyncedItem } from '@/domain/collection';
import { matchKey } from '@/domain/text';

/**
 * Categorías de la despensa. Las que trae la app están en `CATEGORIES`; el hogar puede crear las
 * suyas o cambiarle el emoji a cualquiera (tabla `categories`). Los productos guardan el nombre.
 */
export interface CustomCategory extends SyncedItem {
  name: string;
  emoji: string;
}

/** Nombre de categoría → emoji. */
export type CategoryEmojis = Record<string, string>;

export interface CategoryOption {
  name: string;
  emoji: string;
  /** La creó el hogar (se puede renombrar o borrar). */
  custom: boolean;
}

export const CUSTOM_CATEGORY_EMOJI = '🏷️';
export const MAX_CATEGORY_NAME = 40;
/** Sugerencias al crear una categoría; con "+" se puede escribir cualquier otro emoji. */
export const CATEGORY_EMOJI_SUGGESTIONS = ['🏷️', '🎉', '👶', '🌱', '🔧', '🎁', '🧴', '🍷', '🥖', '🐟', '🧃', '🧻'];

export const isBuiltInCategory = (name: string) => Object.prototype.hasOwnProperty.call(CATEGORIES, name);

/** "  vinos   y  licores " → "Vinos y licores". */
export function cleanCategoryName(name: string): string {
  const clean = name.replace(/\s+/g, ' ').trim().slice(0, MAX_CATEGORY_NAME).trim();
  return clean.charAt(0).toLocaleUpperCase('es') + clean.slice(1);
}

/** El nombre ya existente que coincide (sin importar mayúsculas ni tildes), si lo hay. */
export function findCategoryName(names: string[], name: string): string | undefined {
  const key = matchKey(name);
  return names.find(existing => matchKey(existing) === key);
}

/** Emojis de todas las categorías: los de la app, cambiados por los que eligió el hogar. */
export function categoryEmojis(custom: CustomCategory[]): CategoryEmojis {
  const emojis: CategoryEmojis = { ...CATEGORIES };
  // Si dos teléfonos crearon la misma categoría, gana el último cambio.
  const sorted = [...custom].sort((a, b) => (a.updatedAt ?? '').localeCompare(b.updatedAt ?? ''));
  for (const category of sorted) {
    const name = findCategoryName(Object.keys(emojis), category.name) ?? category.name;
    emojis[name] = category.emoji;
  }
  return emojis;
}

/** Emoji de una categoría. Una que no se conoce usa el de "Otros". */
export function emojiOfCategory(category: string, emojis: CategoryEmojis = CATEGORIES): string {
  return emojis[category] ?? emojis[DEFAULT_CATEGORY] ?? CATEGORIES[DEFAULT_CATEGORY];
}

/**
 * Categorías para elegir: las de la app, las del hogar y las que usen los productos aunque no
 * estén en la lista (p. ej. de versiones viejas). En orden alfabético y "Otros" al final.
 */
export function categoryOptions(emojis: CategoryEmojis, usedNames: string[] = []): CategoryOption[] {
  const names = [...Object.keys(emojis)];
  for (const used of usedNames) {
    if (used && !findCategoryName(names, used)) names.push(used);
  }
  return names
    .filter(name => name !== DEFAULT_CATEGORY)
    .sort((a, b) => a.localeCompare(b, 'es'))
    .concat(DEFAULT_CATEGORY)
    .map(name => ({ name, emoji: emojiOfCategory(name, emojis), custom: !isBuiltInCategory(name) }));
}
