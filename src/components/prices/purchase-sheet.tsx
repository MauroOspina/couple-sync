import { useState } from 'react';
import { Alert, View } from 'react-native';

import { AppText, Button, Chip, Sheet, TextField } from '@/components/ui';
import { spacing } from '@/constants/theme';
import { formatMoney, formatPresentation, parseMoney, parsePresentation } from '@/domain/prices';
import { makeStyles } from '@/hooks/use-app-theme';
import { usePrices, type PurchaseItemDraft } from '@/providers/prices-provider';

/** Un producto comprado, tal como llega al formulario (de la lista del mercado o, luego, de una factura). */
export interface PurchaseLineInput {
  name: string;
  /** Presentación sugerida ("1 kg"); si falta, se usa la de la última compra. */
  presentation?: string;
  price?: number;
}

interface PurchaseSheetProps {
  visible: boolean;
  lines: PurchaseLineInput[];
  title?: string;
  onClose: () => void;
  /** Botón extra al final, p. ej. "Deshacer mercado". */
  secondaryAction?: { label: string; onPress: () => void };
}

/** Anotar lo que se pagó en una compra. Todo se puede corregir antes de guardar; lo vacío no se guarda. */
export function PurchaseSheet({ visible, lines, title = '¿Cuánto costó?', onClose, secondaryAction }: PurchaseSheetProps) {
  return (
    <Sheet visible={visible} onClose={onClose} title={title}>
      {visible ? <PurchaseForm lines={lines} onClose={onClose} secondaryAction={secondaryAction} /> : null}
    </Sheet>
  );
}

interface LineState {
  name: string;
  presentation: string;
  price: string;
  /** Precio de la última vez, como ayuda. */
  hint: string;
}

function PurchaseForm({ lines, onClose, secondaryAction }: Omit<PurchaseSheetProps, 'visible' | 'title'>) {
  const styles = useStyles();
  const { stores, statsFor, savePurchase } = usePrices();
  const [store, setStore] = useState(stores[0] ?? '');
  const [state, setState] = useState<LineState[]>(() =>
    lines.map(line => {
      const stats = statsFor(line.name);
      return {
        name: line.name,
        presentation: line.presentation ?? (stats ? formatPresentation(stats.last) : ''),
        price: line.price ? String(line.price) : '',
        hint: stats ? `Última ${formatMoney(stats.last.price)}` : 'Sin precio aún',
      };
    }),
  );

  const update = (index: number, patch: Partial<LineState>) =>
    setState(current => current.map((line, i) => (i === index ? { ...line, ...patch } : line)));

  const total = state.reduce((sum, line) => sum + (parseMoney(line.price) ?? 0), 0);
  const filled = state.filter(line => parseMoney(line.price) !== null).length;

  const save = () => {
    if (filled === 0) {
      Alert.alert('Sin precios', 'Escribe al menos un precio, o toca "Omitir".');
      return;
    }
    const items: PurchaseItemDraft[] = state.flatMap(line => {
      const price = parseMoney(line.price);
      if (price === null) return [];
      const { quantity, unit, pack } = parsePresentation(line.presentation);
      return [{ itemName: line.name, label: [line.name, line.presentation.trim()].filter(Boolean).join(' '), quantity, unit, pack, units: 1, price }];
    });
    savePurchase({ store, items });
    onClose();
  };

  return (
    <>
      <TextField label="Tienda" value={store} onChangeText={setStore} placeholder="Ej: D1, Éxito, la plaza" autoCapitalize="words" />
      {stores.length > 0 ? (
        <View style={styles.chips}>
          {stores.map(option => (
            <Chip key={option} label={option} selected={option === store} onPress={() => setStore(option)} />
          ))}
        </View>
      ) : null}

      <AppText variant="caption" tone="subtle">
        Escribe lo que pagaste por cada uno y su presentación (1 kg, 6 und, 500 ml). Lo que dejes vacío no se guarda.
      </AppText>

      {state.map((line, index) => (
        <View key={`${line.name}-${index}`} style={styles.line}>
          <View style={styles.lineTop}>
            <AppText variant="bodyStrong" style={styles.flex} numberOfLines={1}>
              {line.name}
            </AppText>
            <AppText variant="caption" tone="subtle">
              {line.hint}
            </AppText>
          </View>
          <View style={styles.inputs}>
            <View style={styles.flex}>
              <TextField
                value={line.presentation}
                onChangeText={presentation => update(index, { presentation })}
                placeholder="Presentación"
                autoCorrect={false}
                accessibilityLabel={`Presentación de ${line.name}`}
              />
            </View>
            <View style={styles.price}>
              <TextField
                value={line.price}
                onChangeText={price => update(index, { price })}
                placeholder="$"
                keyboardType="number-pad"
                accessibilityLabel={`Precio de ${line.name}`}
              />
            </View>
          </View>
        </View>
      ))}

      <AppText variant="heading" style={styles.total}>
        Total: {formatMoney(total)}
      </AppText>
      <View style={styles.actions}>
        <Button label={`Guardar compra${filled ? ` · ${filled}` : ''}`} icon="check" onPress={save} />
        <Button label="Omitir" variant="ghost" onPress={onClose} />
        {secondaryAction ? <Button label={secondaryAction.label} variant="ghost" onPress={secondaryAction.onPress} /> : null}
      </View>
    </>
  );
}

const useStyles = makeStyles(() => ({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  line: { gap: spacing.xs },
  lineTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  inputs: { flexDirection: 'row', gap: spacing.sm },
  price: { width: 120 },
  flex: { flex: 1 },
  total: { textAlign: 'right' },
  actions: { gap: spacing.sm },
}));
