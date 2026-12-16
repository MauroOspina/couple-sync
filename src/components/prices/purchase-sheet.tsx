import { useState } from 'react';
import { Alert, View } from 'react-native';

import { AppText, Button, Chip, IconButton, Sheet, TextField } from '@/components/ui';
import { spacing } from '@/constants/theme';
import { addDays, formatShortDate, todayISO } from '@/domain/dates';
import { formatMoney, formatPresentation, parseMoney, parsePresentation, type PendingPurchase } from '@/domain/prices';
import { capitalize } from '@/domain/text';
import { makeStyles } from '@/hooks/use-app-theme';
import { usePrices, type PurchaseItemDraft } from '@/providers/prices-provider';

interface PurchaseSheetProps {
  visible: boolean;
  /** Compra pendiente a completar. Sin ella, se anota una factura nueva desde cero. */
  pending?: PendingPurchase | null;
  onClose: () => void;
}

/**
 * Anotar lo que se pagó en una compra, con la factura en la mano. Todo se corrige antes de guardar:
 * tienda, fecha, productos (se pueden agregar o quitar), presentación y precio.
 */
export function PurchaseSheet({ visible, pending, onClose }: PurchaseSheetProps) {
  const date = pending ? formatShortDate(pending.purchase.purchasedOn, todayISO()) : null;
  return (
    <Sheet visible={visible} onClose={onClose} title={date ? `Compra del ${date}` : 'Anotar una factura'}>
      {visible ? <PurchaseForm key={pending?.purchase.id ?? 'nueva'} pending={pending ?? null} onClose={onClose} /> : null}
    </Sheet>
  );
}

interface LineState {
  key: string;
  id?: string;
  name: string;
  presentation: string;
  price: string;
  /** Precio de la última vez, como ayuda. */
  hint: string;
}

let lineCounter = 0;
const newKey = () => `l${(lineCounter += 1)}`;

function PurchaseForm({ pending, onClose }: { pending: PendingPurchase | null; onClose: () => void }) {
  const styles = useStyles();
  const { stores, statsFor, savePurchase, discardPurchase } = usePrices();
  const today = todayISO();
  const [store, setStore] = useState(pending?.purchase.store || stores[0] || '');
  const [date, setDate] = useState(pending?.purchase.purchasedOn ?? today);
  const [newName, setNewName] = useState('');

  const lineFor = (name: string, presentation?: string, id?: string, price?: number | null): LineState => {
    const stats = statsFor(name);
    return {
      key: newKey(),
      id,
      name,
      presentation: presentation || (stats ? formatPresentation(stats.last) : ''),
      price: price ? String(price) : '',
      hint: stats ? `Última ${formatMoney(stats.last.price)}` : 'Sin precio aún',
    };
  };

  const [lines, setLines] = useState<LineState[]>(() =>
    (pending?.items ?? []).map(item => lineFor(item.itemName, formatPresentation(item), item.id, item.price)),
  );

  const update = (key: string, patch: Partial<LineState>) =>
    setLines(current => current.map(line => (line.key === key ? { ...line, ...patch } : line)));

  const addLine = () => {
    const name = capitalize(newName);
    if (!name) return;
    setLines(current => [...current, lineFor(name)]);
    setNewName('');
  };

  const total = lines.reduce((sum, line) => sum + (parseMoney(line.price) ?? 0), 0);
  const filled = lines.filter(line => parseMoney(line.price) !== null).length;

  const save = () => {
    if (filled === 0) {
      Alert.alert('Sin precios', 'Escribe al menos un precio. Si no la vas a anotar, toca "Después".');
      return;
    }
    const commit = () => {
      const items: PurchaseItemDraft[] = lines.map(line => {
        const { quantity, unit, pack } = parsePresentation(line.presentation);
        return {
          id: line.id,
          itemName: line.name,
          label: [line.name, line.presentation.trim()].filter(Boolean).join(' '),
          quantity,
          unit,
          pack,
          units: 1,
          price: parseMoney(line.price),
        };
      });
      savePurchase({ id: pending?.purchase.id, store, purchasedOn: date, items });
      onClose();
    };
    const empty = lines.length - filled;
    if (empty > 0) {
      Alert.alert(
        `${empty} sin precio`,
        `${empty === 1 ? 'Ese producto no quedará' : 'Esos productos no quedarán'} en la compra. ¿Guardar así?`,
        [
          { text: 'Seguir anotando', style: 'cancel' },
          { text: 'Guardar', onPress: commit },
        ],
      );
      return;
    }
    commit();
  };

  const discard = () => {
    if (!pending) return;
    Alert.alert('¿Descartar esta compra?', 'Se borra la compra pendiente; la despensa no cambia.', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Descartar',
        style: 'destructive',
        onPress: () => {
          discardPurchase(pending.purchase.id);
          onClose();
        },
      },
    ]);
  };

  const dateOptions = [...new Set([today, addDays(today, -1), addDays(today, -2), date])].sort().reverse();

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

      <View style={styles.group}>
        <AppText variant="label" tone="muted">
          Fecha
        </AppText>
        <View style={styles.chips}>
          {dateOptions.map(option => (
            <Chip
              key={option}
              label={option === today ? 'Hoy' : option === addDays(today, -1) ? 'Ayer' : formatShortDate(option, today)}
              selected={option === date}
              onPress={() => setDate(option)}
            />
          ))}
        </View>
      </View>

      <AppText variant="caption" tone="subtle">
        Con la factura en la mano: el precio de cada producto y su presentación (1 kg, 6 und, 500 ml). Lo que quede sin precio no se
        guarda.
      </AppText>

      {lines.map(line => (
        <View key={line.key} style={styles.line}>
          <View style={styles.lineTop}>
            <AppText variant="bodyStrong" style={styles.flex} numberOfLines={1}>
              {line.name}
            </AppText>
            <AppText variant="caption" tone="subtle">
              {line.hint}
            </AppText>
            <IconButton
              icon="close"
              variant="plain"
              size={32}
              accessibilityLabel={`Quitar ${line.name} de la compra`}
              onPress={() => setLines(current => current.filter(item => item.key !== line.key))}
            />
          </View>
          <View style={styles.inputs}>
            <View style={styles.flex}>
              <TextField
                value={line.presentation}
                onChangeText={presentation => update(line.key, { presentation })}
                placeholder="Presentación"
                autoCorrect={false}
                accessibilityLabel={`Presentación de ${line.name}`}
              />
            </View>
            <View style={styles.price}>
              <TextField
                value={line.price}
                onChangeText={price => update(line.key, { price })}
                placeholder="$"
                keyboardType="number-pad"
                accessibilityLabel={`Precio de ${line.name}`}
              />
            </View>
          </View>
        </View>
      ))}

      <View style={styles.inputs}>
        <View style={styles.flex}>
          <TextField
            value={newName}
            onChangeText={setNewName}
            placeholder="Agregar algo de la factura"
            autoCapitalize="sentences"
            returnKeyType="done"
            onSubmitEditing={addLine}
          />
        </View>
        <IconButton icon="add" variant="tonal" accessibilityLabel="Agregar a la compra" onPress={addLine} />
      </View>

      <AppText variant="heading" style={styles.total}>
        Total: {formatMoney(total)}
      </AppText>
      <View style={styles.actions}>
        <Button label={`Guardar compra${filled ? ` · ${filled}` : ''}`} icon="check" onPress={save} />
        <Button label="Después" variant="ghost" onPress={onClose} />
        {pending ? <Button label="Descartar compra" icon="delete" variant="ghost" onPress={discard} /> : null}
      </View>
    </>
  );
}

const useStyles = makeStyles(() => ({
  group: { gap: spacing.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  line: { gap: spacing.xs },
  lineTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  inputs: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  price: { width: 120 },
  flex: { flex: 1 },
  total: { textAlign: 'right' },
  actions: { gap: spacing.sm },
}));
