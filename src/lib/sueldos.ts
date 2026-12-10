// El retiro de sueldo de la caja, apagado por ahora (2026-12-10: «no lo necesitamos»). Oculta la
// sección de Configuración → Turnos de caja y el bloque «Retirar mi sueldo» del cierre de turno. No
// se borra nada: la configuración guardada de cada playa queda como estaba. Para volver a usarlo,
// poner esto en true junto con SUELDOS_ACTIVOS del backend (src/turnos/sueldos.ts), que es el que
// decide si un turno prevé y retira sueldo.
export const SUELDOS_ACTIVOS = false;
