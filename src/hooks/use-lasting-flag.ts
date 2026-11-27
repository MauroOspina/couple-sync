import { useEffect, useState } from 'react';

/**
 * `true` solo si `value` lleva al menos `delayMs` en `true`; vuelve a `false` en cuanto `value` lo hace.
 * Sirve para avisos que no deben parpadear, como "cambios por enviar": con conexión, cada cambio
 * queda pendiente una fracción de segundo y el aviso movería la lista sin motivo.
 */
export function useLastingFlag(value: boolean, delayMs: number): boolean {
  const [lasting, setLasting] = useState(false);

  useEffect(() => {
    if (!value) return;
    const timer = setTimeout(() => setLasting(true), delayMs);
    return () => {
      clearTimeout(timer);
      setLasting(false);
    };
  }, [value, delayMs]);

  return value && lasting;
}
