import { z } from 'zod';
export const openTurnoSchema = z.object({
  fondoInicial: z.coerce.number().int().min(0, 'Debe ser mayor o igual a 0'),
  cajaId: z.string().uuid().optional(),
  sesionAnteriorId: z.string().uuid().optional(),
  cambioAgregado: z.coerce.number().int().min(0).optional(),
  motivoApertura: z.string().max(255).optional(),
  turnoAnteriorId: z.string().uuid().optional(),
});
export type OpenTurnoSchemaType = z.infer<typeof openTurnoSchema>;
const conteoBillete = z.object({ denominacion: z.number().int().positive(), cantidad: z.number().int().min(0).max(100000) });
export const closeTurnoSchema = z.object({
  sueldoEsperado: z.number().int().min(0).optional(),
  // El operador eligió no retirar el sueldo aunque el efectivo alcanzaba.
  sinSueldo: z.boolean().optional(),
  cerrarCaja: z.boolean().optional(),
  efectivoContado: z.coerce.number().int().min(0, 'Debe ser mayor o igual a 0').optional(),
  efectivoParaSiguiente: z.coerce.number().int().min(0).optional(),
  efectivoEsperado: z.number().int().optional(),
  observaciones: z.string().optional(),
  motivoCierreForzado: z.string().max(255).optional(),
  // Arqueo: el primer importe comparado con lo esperado (si después se corrigió, queda anotado).
  primerConteo: z.number().int().min(0).optional(),
  // Arqueo final por billetes: el conteo final y el primero comparado. El servidor recalcula los totales.
  desglose: z.array(conteoBillete).max(13).optional(),
  primerConteoDesglose: z.array(conteoBillete).max(13).optional(),
}).refine(v => v.efectivoContado === undefined ? v.efectivoParaSiguiente === undefined : (v.efectivoParaSiguiente ?? 0) <= v.efectivoContado, { path: ['efectivoParaSiguiente'], message: 'No puede superar el efectivo contado.' });
export type CloseTurnoSchemaType = z.infer<typeof closeTurnoSchema>;
