import { Pressable, View } from 'react-native';

import { StatusPill, statusColors } from '@/components/inventory/status-pill';
import { AppText, Icon, IconButton } from '@/components/ui';
import { STATUS_LABELS } from '@/constants/catalog';
import { cardShadow, radius, spacing } from '@/constants/theme';
import { productEmoji, type Product } from '@/domain/inventory';
import { makeStyles, useAppTheme } from '@/hooks/use-app-theme';
import { useInventory } from '@/providers/inventory-provider';

interface ProductRowProps {
  product: Product;
  /** pantry: tocar cambia el estado · market: tocar lo mete/saca del carrito · offList: tocar lo agrega a la lista */
  mode: 'pantry' | 'market' | 'offList';
  onPress: () => void;
  onEdit: () => void;
  /** Muestra el botón "No comprar esta vez" (solo en la lista del mercado). */
  onRemove?: () => void;
  showCategory?: boolean;
  /** Línea extra debajo del nombre (p. ej. el precio de referencia). */
  note?: string;
}

export function ProductRow({ product, mode, onPress, onEdit, onRemove, showCategory = false, note }: ProductRowProps) {
  const styles = useStyles();
  const theme = useAppTheme();
  const { categoryEmojis } = useInventory();
  const inCart = mode === 'market' && Boolean(product.inCart);
  const accent = statusColors(theme, product.status).fg;

  const label =
    mode === 'market'
      ? `${product.name}, ${inCart ? 'en el carrito' : 'por comprar'}`
      : `${product.name}, ${STATUS_LABELS[product.status]}${mode === 'offList' ? ', fuera de la lista' : ''}`;
  const hint = {
    market: 'Toca para marcarlo en el carrito',
    offList: 'Toca para agregarlo a la lista del mercado',
    pantry: 'Toca para cambiar el estado',
  }[mode];

  return (
    <View style={[styles.row, mode === 'pantry' && { borderLeftColor: accent }, inCart && styles.rowInCart]}>
      <Pressable
        accessibilityRole={mode === 'market' ? 'checkbox' : 'button'}
        accessibilityState={mode === 'market' ? { checked: inCart } : undefined}
        accessibilityLabel={label}
        accessibilityHint={hint}
        onPress={onPress}
        onLongPress={onEdit}
        style={({ pressed }) => [styles.main, pressed && styles.pressed]}>
        {mode === 'market' ? (
          <Icon name={inCart ? 'checkCircle' : 'circle'} size={26} color={inCart ? theme.colors.primary : theme.colors.textSubtle} />
        ) : null}
        {mode === 'offList' ? <Icon name="cartAdd" size={24} color={theme.colors.primary} /> : null}
        <AppText style={styles.emoji}>{productEmoji(product, categoryEmojis)}</AppText>
        <View style={styles.texts}>
          <AppText variant="bodyStrong" numberOfLines={2} style={inCart && styles.nameInCart}>
            {product.name}
          </AppText>
          {showCategory ? (
            <AppText variant="caption" tone="subtle" numberOfLines={1}>
              {product.category}
            </AppText>
          ) : null}
          {note ? (
            <AppText variant="caption" tone="muted" numberOfLines={1}>
              {note}
            </AppText>
          ) : null}
        </View>
        {inCart ? null : <StatusPill status={product.status} />}
      </Pressable>
      {onRemove ? (
        <IconButton icon="cartRemove" variant="plain" size={36} accessibilityLabel={`No comprar ${product.name} esta vez`} onPress={onRemove} />
      ) : null}
      <IconButton icon="edit" variant="plain" size={36} accessibilityLabel={`Editar ${product.name}`} onPress={onEdit} />
    </View>
  );
}

const useStyles = makeStyles(theme => ({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.surface,
    borderRadius: radius.md,
    borderLeftWidth: 4,
    borderLeftColor: 'transparent',
    paddingRight: spacing.xs,
    borderWidth: theme.dark ? 1 : 0,
    borderColor: theme.colors.border,
    ...cardShadow(theme),
  },
  rowInCart: { backgroundColor: theme.colors.primarySoft },
  main: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
    paddingLeft: spacing.md,
    minHeight: 60,
  },
  pressed: { opacity: 0.7 },
  emoji: { fontSize: 24, lineHeight: 30 },
  texts: { flex: 1, gap: 2 },
  nameInCart: { textDecorationLine: 'line-through', color: theme.colors.textMuted },
}));
