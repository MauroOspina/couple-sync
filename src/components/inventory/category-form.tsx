import { useState } from 'react';
import { Alert, View } from 'react-native';

import { AppText, Button, EmojiPicker, Sheet, TextField } from '@/components/ui';
import { DEFAULT_CATEGORY } from '@/constants/catalog';
import { spacing } from '@/constants/theme';
import { CATEGORY_EMOJI_SUGGESTIONS, CUSTOM_CATEGORY_EMOJI, isBuiltInCategory, MAX_CATEGORY_NAME } from '@/domain/categories';
import { makeStyles } from '@/hooks/use-app-theme';
import { useInventory } from '@/providers/inventory-provider';

interface CategoryFormProps {
  /** Categoría a editar; sin ella se crea una nueva. */
  category?: { name: string; emoji: string };
  /** Recibe el nombre final (al crear una que ya existía, el de esa). */
  onDone: (name: string) => void;
  onCancel?: () => void;
}

/** Nombre y emoji (cualquiera del teclado) de una categoría. Las de la app solo cambian el emoji. */
export function CategoryForm({ category, onDone, onCancel }: CategoryFormProps) {
  const styles = useStyles();
  const { saveCategory, deleteCategory, products } = useInventory();
  const editing = category !== undefined;
  const builtIn = editing && isBuiltInCategory(category.name);
  const [name, setName] = useState(category?.name ?? '');
  const [emoji, setEmoji] = useState(category?.emoji ?? CUSTOM_CATEGORY_EMOJI);

  const submit = () => {
    try {
      onDone(saveCategory(name, emoji, category?.name));
    } catch (error) {
      Alert.alert('No se pudo guardar', error instanceof Error ? error.message : 'Inténtalo de nuevo.');
    }
  };

  const confirmDelete = () => {
    if (!category) return;
    const count = products.filter(product => product.category === category.name).length;
    Alert.alert(
      `¿Borrar "${category.name}"?`,
      count ? `${count === 1 ? 'Su producto pasa' : `Sus ${count} productos pasan`} a "${DEFAULT_CATEGORY}".` : 'No tiene productos.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Borrar',
          style: 'destructive',
          onPress: () => {
            deleteCategory(category.name);
            onDone(DEFAULT_CATEGORY);
          },
        },
      ],
    );
  };

  return (
    <View style={styles.form}>
      {builtIn ? null : (
        <TextField
          label="Nombre"
          value={name}
          onChangeText={setName}
          placeholder="Ej: Bebé, Fiesta, Jardín"
          autoCapitalize="sentences"
          maxLength={MAX_CATEGORY_NAME}
        />
      )}
      <View style={styles.group}>
        <AppText variant="label" tone="muted">
          Emoji
        </AppText>
        <EmojiPicker options={CATEGORY_EMOJI_SUGGESTIONS} value={emoji} onChange={setEmoji} allowCustom />
        <AppText variant="caption" tone="subtle">
          Toca «+» y elige cualquier emoji del teclado.
        </AppText>
      </View>
      <View style={styles.actions}>
        <Button label={editing ? 'Guardar' : 'Crear categoría'} icon="check" onPress={submit} />
        {onCancel ? <Button label="Cancelar" variant="ghost" onPress={onCancel} /> : null}
        {editing && !builtIn && category.name !== DEFAULT_CATEGORY ? (
          <Button label="Borrar categoría" icon="delete" variant="danger" onPress={confirmDelete} />
        ) : null}
      </View>
    </View>
  );
}

interface CategoryEditSheetProps {
  category: { name: string; emoji: string } | null;
  onClose: () => void;
  /** Nombre final, por si cambió (renombrar o borrar). */
  onSaved: (name: string) => void;
}

export function CategoryEditSheet({ category, onClose, onSaved }: CategoryEditSheetProps) {
  return (
    <Sheet visible={category !== null} onClose={onClose} title="Editar categoría">
      {category ? (
        <CategoryForm
          key={category.name}
          category={category}
          onDone={name => {
            onSaved(name);
            onClose();
          }}
        />
      ) : null}
    </Sheet>
  );
}

const useStyles = makeStyles(() => ({
  form: { gap: spacing.lg },
  group: { gap: spacing.sm },
  actions: { gap: spacing.sm },
}));
