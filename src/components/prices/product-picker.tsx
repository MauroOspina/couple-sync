import { useState } from 'react';
import { View } from 'react-native';

import { AppText, Button, Chip, TextField } from '@/components/ui';
import { spacing } from '@/constants/theme';
import { capitalize, matchKey } from '@/domain/text';
import { makeStyles } from '@/hooks/use-app-theme';

interface ProductPickerProps {
  /** Parecidos para elegir sin escribir (los de la línea de la factura). */
  suggestions: string[];
  search: (query: string) => string[];
  onPick: (name: string) => void;
  /** Sin él no se muestra "Cancelar" (la línea aún no tiene producto elegido). */
  onCancel?: () => void;
  /** Abre el teclado (al tocar el nombre; no en las líneas no reconocidas, que pueden ser varias). */
  autoFocus?: boolean;
}

/** Elegir el producto de una línea: busca en la despensa por nombre o usa lo escrito tal cual. */
export function ProductPicker({ suggestions, search, onPick, onCancel, autoFocus = false }: ProductPickerProps) {
  const styles = useStyles();
  const [query, setQuery] = useState('');
  const typed = capitalize(query);
  const results = typed ? search(typed) : suggestions;
  const exact = results.some(name => matchKey(name) === matchKey(typed));

  return (
    <View style={styles.picker}>
      {/* La lista va arriba del buscador: abajo la tapa el teclado mientras se escribe. */}
      {results.length > 0 ? (
        <View style={styles.chips}>
          {results.map(name => (
            <Chip key={name} label={name} onPress={() => onPick(name)} />
          ))}
        </View>
      ) : typed ? (
        <AppText variant="caption" tone="subtle">
          No está en la despensa ni en compras anteriores.
        </AppText>
      ) : null}
      <View style={styles.actions}>
        {typed && !exact ? <Button label={`Usar «${typed}»`} icon="check" variant="secondary" compact onPress={() => onPick(typed)} /> : null}
        {onCancel ? <Button label="Cancelar" variant="ghost" compact onPress={onCancel} /> : null}
      </View>
      <TextField
        icon="search"
        value={query}
        onChangeText={setQuery}
        onClear={() => setQuery('')}
        placeholder="Busca en la despensa o escribe el nombre"
        autoCapitalize="sentences"
        autoFocus={autoFocus}
        returnKeyType="done"
        onSubmitEditing={() => (results.length === 1 ? onPick(results[0]) : typed ? onPick(typed) : undefined)}
        accessibilityLabel="Buscar producto"
      />
    </View>
  );
}

const useStyles = makeStyles(() => ({
  picker: { gap: spacing.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
}));
