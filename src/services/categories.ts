import { CUSTOM_CATEGORY_EMOJI, type CustomCategory } from '@/domain/categories';
import { asyncStorageCache, type CollectionAdapter } from '@/services/collection';
import { asNullableString, asString } from '@/services/rows';

export const categoriesAdapter: CollectionAdapter<CustomCategory> = {
  table: 'categories',
  fromRow: row => ({
    id: asString(row.id),
    name: asString(row.name),
    emoji: asString(row.emoji, CUSTOM_CATEGORY_EMOJI) || CUSTOM_CATEGORY_EMOJI,
    updatedAt: asNullableString(row.updated_at),
  }),
  toRow: (category, householdId) => ({
    id: category.id,
    household_id: householdId,
    name: category.name,
    emoji: category.emoji,
    updated_at: category.updatedAt ?? new Date().toISOString(),
  }),
  ...asyncStorageCache<CustomCategory>('categories'),
};
