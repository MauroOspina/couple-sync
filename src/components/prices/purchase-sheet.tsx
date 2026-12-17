import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { ActivityIndicator, Alert, Linking, Pressable, View } from 'react-native';

import { ProductPicker } from '@/components/prices/product-picker';
import { AppText, Banner, Button, Chip, Icon, IconButton, Sheet, TextField } from '@/components/ui';
import { radius, spacing } from '@/constants/theme';
import { addDays, formatDayLabel, formatShortDate, priceWhen, todayISO } from '@/domain/dates';
import { formatMoney, formatPresentation, knownPresentation, parseMoney, parsePresentation, type PendingPurchase } from '@/domain/prices';
import { assignReceipt, parsePastedReceipt, receiptLabel, receiptPrompt, type Receipt } from '@/domain/receipt';
import { capitalize } from '@/domain/text';
import { makeStyles, useAppTheme } from '@/hooks/use-app-theme';
import { usePrices, type PurchaseItemDraft } from '@/providers/prices-provider';
import { pickReceiptPhoto, readReceiptPhoto, type ReceiptSource } from '@/services/receipt-ocr';

const GEMINI_URL = 'https://gemini.google.com/app';

interface PurchaseSheetProps {
  visible: boolean;
  /** Compra pendiente a completar. Sin ella, se anota una factura nueva desde cero. */
  pending?: PendingPurchase | null;
  onClose: () => void;
}

/**
 * Anotar lo que se pagó en una compra, con la factura en la mano: a mano, leyendo la foto en el
 * teléfono o pegando lo que devolvió Gemini. Todo se corrige antes de guardar.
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
  units: number;
  /** Texto de la factura: se guarda para reconocer la línea la próxima vez. */
  raw?: string;
  /** Leída de la factura sin reconocer el producto: la persona escribe cuál es. */
  review?: boolean;
  /** Quitada con la ✕: queda en su lugar con "Deshacer" y no cuenta para el total ni se guarda. */
  removed?: boolean;
}

let lineCounter = 0;
const newKey = () => `l${(lineCounter += 1)}`;

function PurchaseForm({ pending, onClose }: { pending: PendingPurchase | null; onClose: () => void }) {
  const styles = useStyles();
  const { colors } = useAppTheme();
  const { stores, statsFor, savePurchase, discardPurchase, matchReceipt, suggestReceipt, searchProducts } = usePrices();
  const today = todayISO();
  const [store, setStore] = useState(pending?.purchase.store || stores[0] || '');
  const [date, setDate] = useState(pending?.purchase.purchasedOn ?? today);
  const [newName, setNewName] = useState('');
  const [reading, setReading] = useState(false);
  const [geminiOpen, setGeminiOpen] = useState(false);
  const [pasted, setPasted] = useState('');
  /** Se usó una factura (foto o Gemini): la compra queda marcada como leída de factura. */
  const [fromReceipt, setFromReceipt] = useState(false);
  const [receiptTotal, setReceiptTotal] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  /** Línea en la que se está cambiando el producto (las no reconocidas lo muestran siempre). */
  const [editing, setEditing] = useState<string | null>(null);

  const lineFor = (name: string, presentation?: string): LineState => {
    const stats = statsFor(name);
    const known = knownPresentation(stats);
    return { key: newKey(), name, presentation: presentation || (known ? formatPresentation(known) : ''), price: '', units: 1 };
  };

  const [lines, setLines] = useState<LineState[]>(() =>
    (pending?.items ?? []).map(item => ({
      ...lineFor(item.itemName, formatPresentation(item)),
      id: item.id,
      price: item.price ? String(item.price) : '',
    })),
  );

  const update = (key: string, patch: Partial<LineState>) =>
    setLines(current => current.map(line => (line.key === key ? { ...line, ...patch } : line)));

  const addLine = () => {
    const name = capitalize(newName);
    if (!name) {
      Alert.alert('Escribe el producto', 'Escribe primero el nombre en "Agregar algo de la factura" y luego toca +.');
      return;
    }
    setLines(current => [...current, lineFor(name)]);
    setNewName('');
  };

  /** Lo leído de la factura llena los productos de la compra y agrega lo que no estaba. */
  const applyReceipt = (receipt: Receipt) => {
    if (receipt.lines.length === 0) {
      Alert.alert('No encontramos productos', 'Prueba con otra foto (buena luz, la factura estirada y completa) o usa "Pegar de Gemini".');
      return;
    }
    const assignments = assignReceipt(
      lines.map(line => ({ name: line.name, hasPrice: line.removed === true || parseMoney(line.price) !== null })),
      receipt.lines,
      matchReceipt,
    );
    const next = [...lines];
    const added: LineState[] = [];
    for (const { line, item, target } of assignments) {
      const patch = { price: String(line.price), raw: line.raw, units: line.units, ...(line.presentation ? { presentation: line.presentation } : {}) };
      if (target !== null) next[target] = { ...next[target], ...patch };
      else added.push({ ...lineFor(item ?? line.description, line.presentation), ...patch, review: item === null });
    }
    setLines([...next, ...added]);
    if (receipt.store) setStore(receipt.store);
    if (receipt.total !== null) setReceiptTotal(receipt.total);
    setFromReceipt(true);
    const unknown = assignments.filter(entry => entry.item === null).length;
    setNotice(
      `Leí ${receipt.lines.length} ${receipt.lines.length === 1 ? 'producto' : 'productos'}.` +
        (unknown ? ` ${unknown} sin reconocer: escribe cuál es (la próxima vez lo recuerdo).` : ' Revisa y guarda.'),
    );
  };

  const readPhoto = async (source: ReceiptSource) => {
    try {
      const uri = await pickReceiptPhoto(source);
      if (!uri) return;
      setReading(true);
      applyReceipt(await readReceiptPhoto(uri));
    } catch (error) {
      Alert.alert('No se pudo leer la factura', error instanceof Error ? error.message : 'Inténtalo de nuevo o usa "Pegar de Gemini".');
    } finally {
      setReading(false);
    }
  };

  const askPhoto = () =>
    Alert.alert('Leer la factura', 'Con buena luz, la factura estirada y completa. Si es muy larga, léela en varias fotos.', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Galería', onPress: () => void readPhoto('library') },
      { text: 'Tomar foto', onPress: () => void readPhoto('camera') },
    ]);

  const copyPrompt = async () => {
    await Clipboard.setStringAsync(receiptPrompt());
    Alert.alert('Instrucciones copiadas', 'En Gemini: pega las instrucciones, adjunta la foto de la factura y envía. Luego copia la respuesta y pégala aquí.', [
      { text: 'Abrir Gemini', onPress: () => void Linking.openURL(GEMINI_URL) },
      { text: 'Listo', style: 'cancel' },
    ]);
  };

  const readPasted = () => {
    applyReceipt(parsePastedReceipt(pasted));
    setPasted('');
    setGeminiOpen(false);
  };

  const active = lines.filter(line => !line.removed);
  const total = active.reduce((sum, line) => sum + (parseMoney(line.price) ?? 0), 0);
  const filled = active.filter(line => parseMoney(line.price) !== null).length;

  const save = () => {
    if (filled === 0) {
      Alert.alert('Sin precios', 'Escribe al menos un precio, o lee la factura. Si no la vas a anotar, toca "Después".');
      return;
    }
    const commit = () => {
      const items: PurchaseItemDraft[] = active.map(line => {
        const { quantity, unit, pack } = parsePresentation(line.presentation);
        return {
          id: line.id,
          itemName: capitalize(line.name),
          // El texto de la factura se guarda tal cual: así la próxima factura se reconoce sola.
          label: line.raw ?? [line.name, line.presentation.trim()].filter(Boolean).join(' '),
          quantity,
          unit,
          pack,
          units: line.units,
          price: parseMoney(line.price),
        };
      });
      savePurchase({ id: pending?.purchase.id, store, purchasedOn: date, source: fromReceipt ? 'receipt' : undefined, items });
      onClose();
    };
    const empty = active.length - filled;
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

  const totalMismatch = receiptTotal !== null && Math.abs(receiptTotal - total) >= 1;

  return (
    <>
      <View style={styles.receiptActions}>
        <Button label="Leer factura" icon="receipt" onPress={askPhoto} disabled={reading} style={styles.flex} />
        <Button label="Pegar de Gemini" icon="sparkles" variant="secondary" onPress={() => setGeminiOpen(open => !open)} style={styles.flex} />
      </View>
      {reading ? (
        <View style={styles.reading}>
          <ActivityIndicator color={colors.primary} />
          <AppText variant="small" tone="muted">
            Leyendo la factura…
          </AppText>
        </View>
      ) : null}

      {geminiOpen ? (
        <View style={styles.gemini}>
          <AppText variant="small" tone="muted">
            1. Copia las instrucciones y ábrelas en Gemini. 2. Adjunta la foto de la factura. 3. Copia la respuesta y pégala aquí.
          </AppText>
          <View style={styles.receiptActions}>
            <Button label="Copiar instrucciones" icon="share" variant="secondary" compact onPress={() => void copyPrompt()} style={styles.flex} />
            <Button
              label="Pegar respuesta"
              icon="add"
              variant="secondary"
              compact
              onPress={() => void Clipboard.getStringAsync().then(setPasted)}
              style={styles.flex}
            />
          </View>
          <TextField value={pasted} onChangeText={setPasted} placeholder="Atún en aceite | 3 und | 12500" multiline />
          <Button label="Leer lo pegado" icon="check" compact onPress={readPasted} disabled={!pasted.trim()} />
        </View>
      ) : null}

      {notice ? <Banner icon="info" tone="info" message={notice} /> : null}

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
        <View style={styles.dateRow}>
          <IconButton icon="back" variant="tonal" size={36} accessibilityLabel="Día anterior" onPress={() => setDate(addDays(date, -1))} />
          <AppText variant="bodyStrong" style={styles.dateLabel} accessibilityLiveRegion="polite">
            {formatDayLabel(date, today)}
          </AppText>
          <IconButton
            icon="chevronRight"
            variant="tonal"
            size={36}
            accessibilityLabel="Día siguiente"
            disabled={date >= today}
            onPress={() => setDate(addDays(date, 1))}
          />
        </View>
        <View style={styles.chips}>
          <Chip label="Hoy" selected={date === today} onPress={() => setDate(today)} />
          <Chip label="Ayer" selected={date === addDays(today, -1)} onPress={() => setDate(addDays(today, -1))} />
          <Chip label="Hace una semana" selected={date === addDays(today, -7)} onPress={() => setDate(addDays(today, -7))} />
        </View>
      </View>

      {lines.map(line => {
        if (line.removed) {
          return (
            <View key={line.key} style={styles.removed}>
              <AppText variant="caption" tone="muted" style={styles.flex} numberOfLines={1}>
                Quitaste {line.name}
              </AppText>
              <Button label="Deshacer" icon="undo" variant="ghost" compact onPress={() => update(line.key, { removed: false })} />
            </View>
          );
        }
        const stats = statsFor(line.name);
        return (
          <View key={line.key} style={[styles.line, line.review && styles.lineReview]}>
            <View style={styles.lineTop}>
              <Pressable
                onPress={() => setEditing(current => (current === line.key ? null : line.key))}
                style={({ pressed }) => [styles.flex, styles.nameButton, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel={`Cambiar el producto ${line.name}`}
                accessibilityHint="Busca en la despensa o escribe otro nombre"
              >
                <AppText variant="bodyStrong" style={styles.flex} numberOfLines={2}>
                  {line.name}
                </AppText>
                <Icon name="edit" size={18} color={colors.textSubtle} />
              </Pressable>
              <IconButton
                icon="close"
                variant="plain"
                size={32}
                accessibilityLabel={`Quitar ${line.name} de la compra`}
                onPress={() => {
                  update(line.key, { removed: true });
                  if (editing === line.key) setEditing(null);
                }}
              />
            </View>
            {line.raw ? (
              <AppText variant="caption" tone="subtle" numberOfLines={2}>
                Factura: {receiptLabel(line.raw)}
                {line.units > 1 ? ` · ${line.units} und` : ''}
              </AppText>
            ) : null}
            <AppText variant="caption" tone={line.review ? 'muted' : 'subtle'}>
              {line.review
                ? 'No lo reconocí: búscalo en la despensa, toca un parecido o escribe el nombre.'
                : stats
                  ? `Última vez ${formatMoney(stats.last.price)} · ${priceWhen(stats.last)}`
                  : 'Primera vez que se anota'}
            </AppText>
            {line.review || editing === line.key ? (
              <ProductPicker
                key={`${line.key}-picker`}
                suggestions={line.raw ? suggestReceipt(line.raw) : []}
                search={searchProducts}
                onPick={name => {
                  // Sin presentación, se trae la de la última compra de ese producto.
                  const known = knownPresentation(statsFor(name));
                  const presentation = line.presentation.trim() || (known ? formatPresentation(known) : '');
                  update(line.key, { name, review: false, presentation });
                  setEditing(null);
                }}
                onCancel={line.review ? undefined : () => setEditing(null)}
                autoFocus={editing === line.key}
              />
            ) : null}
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
        );
      })}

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

      <View>
        <AppText variant="heading" style={styles.total}>
          Total: {formatMoney(total)}
        </AppText>
        {totalMismatch ? (
          <AppText variant="caption" tone="muted" style={styles.total}>
            La factura dice {formatMoney(receiptTotal)}: revisa precios o productos que falten.
          </AppText>
        ) : null}
      </View>
      <View style={styles.actions}>
        <Button label={`Guardar compra${filled ? ` · ${filled}` : ''}`} icon="check" onPress={save} />
        <Button label="Después" variant="ghost" onPress={onClose} />
        {pending ? <Button label="Descartar compra" icon="delete" variant="ghost" onPress={discard} /> : null}
      </View>
    </>
  );
}

const useStyles = makeStyles(theme => ({
  receiptActions: { flexDirection: 'row', gap: spacing.sm },
  reading: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  gemini: { gap: spacing.sm, padding: spacing.md, borderRadius: radius.md, backgroundColor: theme.colors.surfaceAlt },
  group: { gap: spacing.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  dateRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  dateLabel: { flex: 1, textAlign: 'center' },
  line: { gap: spacing.xs },
  lineReview: { padding: spacing.sm, borderRadius: radius.md, backgroundColor: theme.colors.warningSoft },
  lineTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  nameButton: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, minHeight: 44 },
  pressed: { opacity: 0.6 },
  removed: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingLeft: spacing.md,
    borderRadius: radius.md,
    backgroundColor: theme.colors.surfaceAlt,
  },
  inputs: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  price: { width: 120 },
  flex: { flex: 1 },
  total: { textAlign: 'right' },
  actions: { gap: spacing.sm },
}));
