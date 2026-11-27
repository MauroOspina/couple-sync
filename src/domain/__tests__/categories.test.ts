import { CATEGORIES } from '@/constants/catalog';
import {
  categoryEmojis,
  categoryOptions,
  cleanCategoryName,
  emojiOfCategory,
  findCategoryName,
  type CustomCategory,
} from '@/domain/categories';
import { productEmoji } from '@/domain/inventory';

const custom = (id: string, name: string, emoji: string, updatedAt = '2026-11-27T10:00:00Z'): CustomCategory => ({
  id,
  name,
  emoji,
  updatedAt,
});

describe('categories', () => {
  it('limpia el nombre', () => {
    expect(cleanCategoryName('  vinos   y  licores ')).toBe('Vinos y licores');
    expect(cleanCategoryName('ñame')).toBe('Ñame');
    expect(cleanCategoryName('   ')).toBe('');
    expect(cleanCategoryName('x'.repeat(60))).toHaveLength(40);
  });

  it('encuentra nombres sin importar mayúsculas ni tildes', () => {
    expect(findCategoryName(['Lácteos y Huevos', 'Bebé'], 'lacteos y huevos')).toBe('Lácteos y Huevos');
    expect(findCategoryName(['Bebé'], 'BEBE')).toBe('Bebé');
    expect(findCategoryName(['Bebé'], 'Fiesta')).toBeUndefined();
  });

  it('agrega las del hogar y cambia el emoji de las de la app', () => {
    const emojis = categoryEmojis([custom('1', 'Bebé', '👶'), custom('2', 'frutas', '🍓')]);
    expect(emojis['Bebé']).toBe('👶');
    expect(emojis['Frutas']).toBe('🍓');
    expect(emojis['frutas']).toBeUndefined();
    expect(emojis['Farmacia']).toBe(CATEGORIES['Farmacia']);
  });

  it('si dos teléfonos crearon la misma, gana el último cambio', () => {
    const emojis = categoryEmojis([
      custom('2', 'bebe', '🍼', '2026-11-27T12:00:00Z'),
      custom('1', 'Bebé', '👶', '2026-11-27T10:00:00Z'),
    ]);
    expect(emojis['Bebé']).toBe('🍼');
    expect(Object.keys(emojis).filter(name => findCategoryName([name], 'bebe'))).toEqual(['Bebé']);
  });

  it('una categoría desconocida usa el emoji de Otros', () => {
    expect(emojiOfCategory('Algo viejo')).toBe(CATEGORIES['Otros']);
  });

  it('lista las opciones en orden, con Otros al final y las usadas por productos', () => {
    const options = categoryOptions(categoryEmojis([custom('1', 'Bebé', '👶')]), ['Viejita', 'frutas']);
    const names = options.map(option => option.name);
    expect(names[names.length - 1]).toBe('Otros');
    expect(names).toContain('Bebé');
    expect(names).toContain('Viejita');
    expect(names.filter(name => name.toLowerCase() === 'frutas')).toEqual(['Frutas']);
    expect(options.find(option => option.name === 'Bebé')).toMatchObject({ emoji: '👶', custom: true });
    expect(options.find(option => option.name === 'Frutas')?.custom).toBe(false);
  });

  it('el producto usa su propio emoji o el de la categoría', () => {
    const emojis = categoryEmojis([custom('1', 'Bebé', '👶')]);
    expect(productEmoji({ category: 'Bebé', emoji: null }, emojis)).toBe('👶');
    expect(productEmoji({ category: 'Bebé', emoji: '🍼' }, emojis)).toBe('🍼');
  });
});
