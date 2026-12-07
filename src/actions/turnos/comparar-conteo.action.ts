'use server';

import { compararConteo } from '@/services/turnos.service';
import type { ConteoBillete } from '@/utils/conteo-billetes';

// La diferencia del arqueo la calcula el servidor: el celular no tiene el esperado (arqueo ciego).
export async function compararConteoAction(turnoId: string, conteo: { efectivoContado?: number; desglose?: ConteoBillete[] }) {
  return compararConteo(turnoId, conteo);
}
