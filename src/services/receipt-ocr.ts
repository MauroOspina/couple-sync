import * as ImagePicker from 'expo-image-picker';

import { parseReceiptRows, rowsFromOcr, type OcrLine, type Receipt } from '@/domain/receipt';

/**
 * Foto de la factura → texto, todo en el teléfono (ML Kit de Google, sin conexión ni costo).
 * La foto no sale del teléfono.
 */

export type ReceiptSource = 'camera' | 'library';

/** Abre la cámara o la galería. `null` si la persona cancela. Lanza error si no hay permiso de cámara. */
export async function pickReceiptPhoto(source: ReceiptSource): Promise<string | null> {
  if (source === 'camera') {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) throw new Error('Para tomar la foto, permite el uso de la cámara en los ajustes del teléfono.');
  }
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1 };
  const result = source === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  return result.canceled ? null : (result.assets[0]?.uri ?? null);
}

/** Lee la factura de la foto. Lanza error si este teléfono no puede leer texto (p. ej. en Expo Go). */
export async function readReceiptPhoto(uri: string): Promise<Receipt> {
  let recognizeText: (path: string) => Promise<{ blocks: { lines: OcrLine[] }[] }>;
  try {
    // Se carga al usarlo: en Expo Go o en un APK sin el módulo, la app sigue funcionando.
    ({ recognizeText } = await import('@infinitered/react-native-mlkit-text-recognition'));
  } catch {
    throw new Error('Esta versión de la app no puede leer fotos. Actualízala, o usa "Pegar de Gemini".');
  }
  const result = await recognizeText(uri);
  const lines = result.blocks.flatMap(block => block.lines);
  return parseReceiptRows(rowsFromOcr(lines));
}
