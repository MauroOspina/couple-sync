import { useState } from 'react';
import { Alert } from 'react-native';

import { AppText, Button, Sheet, TextField } from '@/components/ui';
import { useSession } from '@/providers/session-provider';

const MAX_NAME = 60;

interface RenameHouseholdSheetProps {
  visible: boolean;
  onClose: () => void;
}

/** Cambiar el nombre del hogar. Lo puede hacer cualquier miembro y la pareja lo ve en vivo. */
export function RenameHouseholdSheet({ visible, onClose }: RenameHouseholdSheetProps) {
  const { household } = useSession();
  return (
    <Sheet visible={visible} onClose={onClose} title="Nombre del hogar">
      {visible && household ? <RenameForm key={household.id} current={household.name} onClose={onClose} /> : null}
    </Sheet>
  );
}

function RenameForm({ current, onClose }: { current: string; onClose: () => void }) {
  const { renameHousehold } = useSession();
  const [name, setName] = useState(current);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    const clean = name.trim();
    if (!clean) {
      Alert.alert('Falta el nombre', 'Escribe cómo se llama su hogar.');
      return;
    }
    if (clean === current) {
      onClose();
      return;
    }
    try {
      setSaving(true);
      await renameHousehold(clean);
      onClose();
    } catch (error) {
      Alert.alert('No se pudo cambiar el nombre', error instanceof Error ? error.message : 'Inténtalo de nuevo.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <TextField
        label="Nombre"
        value={name}
        onChangeText={setName}
        placeholder="Ej: Nuestro nido"
        autoCapitalize="sentences"
        maxLength={MAX_NAME}
        autoFocus
        returnKeyType="done"
        onSubmitEditing={() => void save()}
      />
      <AppText variant="caption" tone="subtle">
        Lo ven todos los del hogar. El código de invitación no cambia.
      </AppText>
      <Button label="Guardar" icon="check" loading={saving} onPress={() => void save()} />
    </>
  );
}
