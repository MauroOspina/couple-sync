import { View } from 'react-native';

import { AppText } from '@/components/ui';
import { radius, spacing } from '@/constants/theme';
import { formatShortDate, todayISO } from '@/domain/dates';
import { BASE_LABEL, formatMoney } from '@/domain/prices';
import { makeStyles } from '@/hooks/use-app-theme';
import { usePrices } from '@/providers/prices-provider';

/**
 * Precios de referencia de un producto: por kg / L / und (para comparar presentaciones) y lo que
 * ha costado cada presentación.
 */
export function PriceSummary({ name }: { name: string }) {
  const styles = useStyles();
  const { statsFor } = usePrices();
  const stats = statsFor(name);
  const today = todayISO();

  if (!stats) {
    return (
      <AppText variant="caption" tone="subtle">
        Aún no hay precios de este producto. Se anotan al terminar el mercado.
      </AppText>
    );
  }

  return (
    <View style={styles.wrapper}>
      {stats.perUnit && stats.base ? (
        <View style={styles.box}>
          <AppText variant="smallStrong">
            Por {BASE_LABEL[stats.base]}: mediana {formatMoney(stats.perUnit.median)}
          </AppText>
          <AppText variant="caption" tone="muted">
            Mín {formatMoney(stats.perUnit.min)} · máx {formatMoney(stats.perUnit.max)} · promedio {formatMoney(stats.perUnit.mean)} ·{' '}
            {stats.perUnit.count} {stats.perUnit.count === 1 ? 'precio' : 'precios'}
          </AppText>
        </View>
      ) : null}
      {stats.presentations.map(presentation => (
        <View key={presentation.title} style={styles.row}>
          <View style={styles.rowTop}>
            <AppText variant="smallStrong" style={styles.flex} numberOfLines={1}>
              {presentation.title}
            </AppText>
            <AppText variant="smallStrong" tone="primary">
              {presentation.prices.count > 1 && presentation.prices.max > presentation.prices.min
                ? `${formatMoney(presentation.prices.min)} – ${formatMoney(presentation.prices.max)}`
                : formatMoney(presentation.prices.median)}
            </AppText>
          </View>
          <AppText variant="caption" tone="subtle">
            {presentation.prices.count > 1 ? `Mediana ${formatMoney(presentation.prices.median)} · ` : ''}
            Última {formatMoney(presentation.last.price)} · {presentation.last.store || 'sin tienda'} ·{' '}
            {formatShortDate(presentation.last.date, today)}
          </AppText>
        </View>
      ))}
    </View>
  );
}

const useStyles = makeStyles(theme => ({
  wrapper: { gap: spacing.sm },
  box: { gap: spacing.xs, padding: spacing.md, borderRadius: radius.md, backgroundColor: theme.colors.primarySoft },
  row: { gap: 2, paddingVertical: spacing.xs, borderBottomWidth: 1, borderBottomColor: theme.colors.border },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  flex: { flex: 1 },
}));
