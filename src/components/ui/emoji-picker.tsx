import { useRef } from 'react';
import { Pressable, ScrollView, TextInput } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { radius, spacing } from '@/constants/theme';
import { lastEmoji } from '@/domain/emoji';
import { makeStyles, useAppTheme } from '@/hooks/use-app-theme';

interface EmojiPickerProps {
  options: string[];
  value: string;
  onChange: (emoji: string) => void;
  /**
   * Agrega al inicio una casilla "+" que abre el teclado para escribir cualquier emoji.
   * Si `value` no está en `options`, se muestra ahí, seleccionado.
   */
  allowCustom?: boolean;
}

export function EmojiPicker({ options, value, onChange, allowCustom = false }: EmojiPickerProps) {
  const styles = useStyles();
  const { colors } = useAppTheme();
  const input = useRef<TextInput>(null);
  const custom = allowCustom && value && !options.includes(value) ? value : null;

  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.row}>
      {allowCustom ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={custom ? `Ícono ${custom}. Toca para escribir otro emoji` : 'Escribir cualquier emoji con el teclado'}
          accessibilityState={{ selected: custom !== null }}
          onPress={() => input.current?.focus()}
          style={[styles.option, custom !== null && styles.selected]}>
          {/* El campo queda vacío: cada emoji que se escribe reemplaza al anterior. */}
          <TextInput
            ref={input}
            value=""
            onChangeText={text => {
              const emoji = lastEmoji(text);
              if (emoji) {
                onChange(emoji);
                input.current?.blur();
              }
            }}
            placeholder={custom ?? '+'}
            placeholderTextColor={custom ? colors.text : colors.textMuted}
            caretHidden
            autoCorrect={false}
            autoCapitalize="none"
            maxFontSizeMultiplier={1.2}
            style={styles.input}
          />
        </Pressable>
      ) : null}
      {options.map(emoji => {
        const selected = emoji === value;
        return (
          <Pressable
            key={emoji}
            accessibilityRole="button"
            accessibilityLabel={`Ícono ${emoji}`}
            accessibilityState={{ selected }}
            onPress={() => onChange(emoji)}
            style={[styles.option, selected && styles.selected]}>
            <AppText style={styles.emoji}>{emoji}</AppText>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const useStyles = makeStyles(theme => ({
  row: { gap: spacing.sm },
  option: {
    width: 48,
    height: 48,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.surfaceAlt,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  selected: { borderColor: theme.colors.primary, backgroundColor: theme.colors.primarySoft },
  emoji: { fontSize: 24, lineHeight: 30 },
  input: { width: 44, height: 44, padding: 0, fontSize: 24, textAlign: 'center', color: theme.colors.text },
}));
