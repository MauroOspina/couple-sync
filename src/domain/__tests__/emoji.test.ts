import { emojiClusters, lastEmoji } from '@/domain/emoji';

describe('emoji', () => {
  it('separa emojis simples y compuestos', () => {
    expect(emojiClusters('🍎🥦')).toEqual(['🍎', '🥦']);
    expect(emojiClusters('👍🏽')).toEqual(['👍🏽']);
    expect(emojiClusters('👨‍👩‍👧')).toEqual(['👨‍👩‍👧']);
    expect(emojiClusters('🇨🇴🇲🇽')).toEqual(['🇨🇴', '🇲🇽']);
    expect(emojiClusters('❤️')).toEqual(['❤️']);
    expect(emojiClusters('1️⃣')).toEqual(['1️⃣']);
    expect(emojiClusters('🏳️‍🌈')).toEqual(['🏳️‍🌈']);
  });

  it('ignora letras (también con tilde), números y espacios', () => {
    expect(emojiClusters('hola ñandú 123')).toEqual([]);
    expect(emojiClusters('a🍕b')).toEqual(['🍕']);
  });

  it('toma el último emoji escrito', () => {
    expect(lastEmoji('🧹🛋️')).toBe('🛋️');
    expect(lastEmoji('casa')).toBeNull();
    expect(lastEmoji('')).toBeNull();
  });
});
