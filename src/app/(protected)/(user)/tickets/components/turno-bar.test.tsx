/** @jest-environment jsdom */
import React from 'react';
import { configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { writeFileSync } from 'node:fs';
import { useSession } from 'next-auth/react';
import { getCashContextAction } from '@/actions/turnos/cash-context.action';
import { closeTurnoAction } from '@/actions/turnos/close-turno.action';
import { openTurnoAction } from '@/actions/turnos/open-turno.action';
import { CashContext, CajaContext, OpenTurno } from '@/types/turno.type';
import { TurnoBar, CashMovementForm } from './turno-bar';
import { addCashMovementAction } from '@/actions/turnos/cajas.action';
import { getEstadiasAbiertasTurnoAction } from '@/actions/turnos/estadias-abiertas.action';
import { getConciliacionAction } from '@/actions/turnos/conciliacion.action';
import { compararConteoAction } from '@/actions/turnos/comparar-conteo.action';
jest.mock('next-auth/react', () => ({ useSession: jest.fn() }));
// El sueldo está apagado en el producto (src/lib/sueldos.ts); estas pruebas cubren las dos posiciones.
const mockSueldos = { activos: true };
jest.mock('@/lib/sueldos', () => ({ get SUELDOS_ACTIVOS() { return mockSueldos.activos; } }));
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }), usePathname: () => '/tickets' }));
jest.mock('@/actions/turnos/cash-context.action', () => ({ getCashContextAction: jest.fn() }));
jest.mock('@/actions/turnos/close-turno.action', () => ({ closeTurnoAction: jest.fn() }));
jest.mock('@/actions/turnos/open-turno.action', () => ({ openTurnoAction: jest.fn() }));
jest.mock('@/actions/turnos/cajas.action', () => ({ addCashMovementAction: jest.fn() }));
jest.mock('@/lib/toast', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock('@/actions/turnos/estadias-abiertas.action', () => ({ getEstadiasAbiertasTurnoAction: jest.fn().mockResolvedValue([]) }));
jest.mock('@/actions/turnos/conciliacion.action', () => ({ getConciliacionAction: jest.fn().mockResolvedValue(null) }));
jest.mock('@/actions/turnos/comparar-conteo.action', () => ({ compararConteoAction: jest.fn() }));
// «Era por día» en el cobro (PasarAPase).
jest.mock('@/actions/tickets/corregir-pase.action', () => ({ pasarAPaseAction: jest.fn() }));
jest.mock('@/actions/tickets/precios-pases.action', () => ({ preciosPasesAction: jest.fn().mockResolvedValue([]) }));
// El servidor compara con el saldo de la caja del turno: acá, el efectivoDisponible del contexto simulado.
const esperadoSimulado = async (id: string) => {
  const ctx = (await jest.mocked(getCashContextAction).mock.results.at(-1)?.value)?.context as CashContext | undefined;
  const turno = ctx?.active?.id === id ? ctx.active : ctx?.openTurnos.find(x => x.id === id);
  return turno?.efectivoDisponible ?? 900;
};
// Con la suite completa corriendo en paralelo, recargar la caja puede tardar más de 1 s.
configure({ asyncUtilTimeout: 4000 });
const user = { id: 'yo', email: 'yo@test', firstName: 'Ana', lastName: 'López', role: 'ADMIN' };
const other = { id: 'otro', email: 'otro@test', firstName: 'Luis', lastName: 'Pérez', role: 'USER' };
const caja = { id: 'principal', nombre: 'Caja principal', principal: true, activa: true, session: null, pending: { id: 'cierre-de-luis', efectivoParaSiguiente: 40000 }, legacyPending: null, efectivoDisponible: 40000, traspaso: { operador: 'Luis Pérez', fechaCierre: '2026-10-05T10:00:00Z', vehiculosDejados: 10, vehiculosActivos: 10 }, operadores: [] } as unknown as CajaContext;
const shift = (owner = user): OpenTurno => ({ id: owner.id + '-turno', usuarioApertura: owner, nombre: owner.firstName, fechaApertura: '2026-10-05T10:00:00Z', estado: 'ABIERTO', caja, cajaId: caja.id, cashSessionId: 'sesion', efectivoDisponible: 900 } as unknown as OpenTurno);
const context = (active: OpenTurno | null = null): CashContext => ({ active, pending: null, efectivoDisponible: active ? 900 : 40000, openTurnos: [shift(other)], cajas: [caja], multipleShiftsEnabled: false });
// Arqueo ciego por billetes: no hay atajo con el importe esperado; se escribe cuántos hay de cada
// denominación (acá, el menor número de billetes que da el monto).
const pesosTest = (n: number) => '$ ' + new Intl.NumberFormat('es-AR').format(n);
const DENOMINACIONES = [20000, 10000, 2000, 1000, 500, 200, 100, 50, 20, 10, 5, 2, 1];
const desgloseDe = (monto: number) => {
  let resto = monto;
  return DENOMINACIONES.flatMap((denominacion) => {
    const cantidad = Math.floor(resto / denominacion);
    resto -= cantidad * denominacion;
    return cantidad ? [{ denominacion, cantidad }] : [];
  });
};
// El total se escribe directo (es lo que aparece primero).
const escribirTotal = async (monto: number) => {
  const input = await screen.findByLabelText('Total que contaste, incluido el fondo');
  await waitFor(() => expect(input).toBeEnabled());
  fireEvent.change(input, { target: { value: String(monto) } });
};
// Contar por billetes es la alternativa: se elige y se carga cuántos hay de cada uno.
const cargarBilletes = async (monto: number) => {
  // Con el paso de conteo todavía cargando, se espera la opción.
  if (!screen.queryByLabelText('$ 20.000')) fireEvent.click(await screen.findByRole('button', { name: /^Contar por billetes/ }));
  const primera = await screen.findByLabelText('$ 20.000');
  await waitFor(() => expect(primera).toBeEnabled());
  const desglose = desgloseDe(monto);
  if (desglose.some((f) => f.denominacion <= 50) && !screen.queryByLabelText('$ 50')) fireEvent.click(screen.getByRole('button', { name: /Billetes de \$ 50 o menos/ }));
  for (const denominacion of DENOMINACIONES) {
    const input = screen.queryByLabelText(pesosTest(denominacion));
    const fila = desglose.find((f) => f.denominacion === denominacion);
    if (input) fireEvent.change(input, { target: { value: fila ? String(fila.cantidad) : '' } });
  }
};
// Cuánto se deja no viene elegido: hay que indicarlo para poder confirmar el cierre.
const dejar = (monto: number) => fireEvent.change(screen.getByLabelText('Cuánto dejás para el próximo turno'), { target: { value: String(monto) } });
const contar = async (monto: number) => {
  // Si ya se está contando por billetes, se cargan los billetes; si no, el total.
  if (screen.queryByLabelText('$ 20.000')) await cargarBilletes(monto); else await escribirTotal(monto);
  // El arqueo es ciego hasta comparar; si ya se comparó (corrección), el botón no está.
  const comparar = screen.queryByRole('button', { name: 'Comparar con lo esperado' });
  if (comparar) {
    fireEvent.click(comparar);
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Compar/ })).not.toBeInTheDocument());
  }
};
// «Comparar» le pregunta al servidor: se espera a que llegue el resultado.
const compararYEsperar = async () => {
  fireEvent.click(screen.getByRole('button', { name: /^Comparar con lo esperado$/ }));
  await waitFor(() => expect(screen.queryByRole('button', { name: /^Compar/ })).not.toBeInTheDocument());
};
// La apertura con un cierre anterior también es ciega: lo que dejó aparece al comparar.
const compararRecibido = () => fireEvent.click(screen.getByRole('button', { name: 'Comparar con lo que dejó' }));
beforeEach(() => { mockSueldos.activos = true; jest.clearAllMocks(); jest.mocked(useSession).mockReturnValue({ data: { user }, status: 'authenticated' } as ReturnType<typeof useSession>); jest.mocked(getCashContextAction).mockResolvedValue({ context: context() }); jest.mocked(openTurnoAction).mockResolvedValue({ error: 'Prueba' }); jest.mocked(closeTurnoAction).mockResolvedValue({ error: 'Prueba' });
  jest.mocked(compararConteoAction).mockImplementation(async (id, conteo) => {
    const esperado = await esperadoSimulado(id);
    const contado = conteo.efectivoContado ?? (conteo.desglose ?? []).reduce((s, f) => s + f.denominacion * f.cantidad, 0);
    return { contado, esperado, diferencia: esperado - contado };
  });
});

test('exige confirmar el fondo del último cierre antes de abrir la caja', async () => {
  render(<TurnoBar />);
  fireEvent.click(await screen.findByRole('button', { name: 'Abrir mi turno' }));
  const input = await screen.findByLabelText('Efectivo que recibís');
  await waitFor(() => expect(input).toBeEnabled());
  expect(input).toHaveValue(null);
  expect(screen.getByRole('heading', { name: '¿Cuánto efectivo recibiste?' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /Abrir caja y mi turno/ })).toBeDisabled();
  expect(screen.queryByRole('button', { name: /^Recibí todo/ })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Sin efectivo recibido' })).toHaveAttribute('aria-pressed', 'false');
  if (process.env.TURNOS_VISUAL_QA) writeFileSync('../estacionamiento-back-demo/.tmp/turnos-confirmar.html', document.body.innerHTML);
  fireEvent.submit(input.closest('form')!);
  expect(openTurnoAction).not.toHaveBeenCalled();
  fireEvent.change(input, { target: { value: '40000' } });
  expect(input).toHaveValue(40000);
  // Lo que dejó el turno anterior no se ve hasta comparar: si no, se copiaba sin contar.
  expect(screen.getByText('Se muestra después de contar')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /^Abrir caja y mi turno/ })).toBeDisabled();
  compararRecibido();
  expect(screen.queryByText('Se muestra después de contar')).not.toBeInTheDocument();
  // Recibió lo mismo que dejó: se dice claro, con el tilde verde.
  expect(screen.getByRole('status')).toHaveTextContent('Coincide');
  expect(screen.queryByLabelText('¿En qué caja vas a trabajar?')).not.toBeInTheDocument();
  expect(screen.getByText('Luis Pérez')).toBeInTheDocument();
  expect(screen.getByText('Vehículos que dejó dentro')).toBeInTheDocument();
  expect(screen.getByRole('region', { name: 'Lo que recibís del turno anterior' })).toHaveTextContent('10');
  // Mientras recarga la caja el botón dice «Abriendo…»: se espera a que vuelva a su texto.
  const submit = await screen.findByRole('button', { name: 'Abrir caja y mi turno' });
  await waitFor(() => expect(submit).toBeEnabled());
  if (process.env.TURNOS_VISUAL_QA) writeFileSync('../estacionamiento-back-demo/.tmp/turnos-open.html', document.body.innerHTML);
  fireEvent.click(submit);
  await waitFor(() => expect(openTurnoAction).toHaveBeenCalledWith(expect.objectContaining({ fondoInicial: 40000, sesionAnteriorId: 'cierre-de-luis', cajaId: 'principal' })));
});

test('caja cerrada por el sistema a las 00:00: dice que nadie la contó y compara con lo esperado', async () => {
  jest.mocked(getCashContextAction).mockResolvedValue({ context: { ...context(), cajas: [{ ...caja, traspaso: { ...caja.traspaso!, cierreAutomatico: true } } as CajaContext] } });
  render(<TurnoBar />);
  fireEvent.click(await screen.findByRole('button', { name: 'Abrir mi turno' }));
  const input = await screen.findByLabelText('Efectivo que recibís');
  await waitFor(() => expect(input).toBeEnabled());
  const region = screen.getByRole('region', { name: 'Lo que recibís del turno anterior' });
  expect(region).toHaveTextContent('Cerrada a las 00:00 sin contar');
  expect(region).toHaveTextContent('Turno de Luis Pérez');
  expect(region).toHaveTextContent('Efectivo esperado');
  expect(region).not.toHaveTextContent('dejó la caja');
  fireEvent.change(input, { target: { value: '39000' } });
  compararRecibido();
  expect(await screen.findByText('Motivo de la diferencia al recibir')).toBeInTheDocument();
});

test('en la primera apertura el fondo sugerido es referencia y exige escribir lo recibido', async () => {
  jest.mocked(getCashContextAction).mockResolvedValue({ context: { ...context(), cajas: [{ ...caja, pending: null, fondoObjetivo: 20000, efectivoDisponible: 0 } as CajaContext] } });
  render(<TurnoBar />);
  fireEvent.click(await screen.findByRole('button', { name: 'Abrir mi turno' }));
  const input = await screen.findByLabelText('Efectivo que recibís');
  await waitFor(() => expect(input).toBeEnabled());
  // Antes mostraba «Efectivo inicial $0» y solo «Sin efectivo recibido».
  expect(screen.getByRole('region', { name: 'Lo que recibís del turno anterior' })).toHaveTextContent(/Fondo sugerido/);
  expect(screen.queryByRole('button', { name: /^Fondo sugerido/ })).not.toBeInTheDocument();
  fireEvent.change(input, { target: { value: '20000' } });
  expect(input).toHaveValue(20000);
  expect(screen.queryByLabelText('Motivo de la diferencia al recibir')).not.toBeInTheDocument();
  const submit = await screen.findByRole('button', { name: 'Abrir caja y mi turno' }); await waitFor(() => expect(submit).toBeEnabled()); fireEvent.click(submit);
  await waitFor(() => expect(openTurnoAction).toHaveBeenCalledWith(expect.objectContaining({ fondoInicial: 20000 })));
});

test('permite recibir menos que el esperado cuando se explica la diferencia', async () => {
  render(<TurnoBar />); fireEvent.click(await screen.findByRole('button', { name: 'Abrir mi turno' }));
  const input = await screen.findByLabelText('Efectivo que recibís'); await waitFor(() => expect(input).toBeEnabled());
  fireEvent.change(input, { target: { value: '39000' } });
  expect(screen.queryByLabelText('Motivo de la diferencia al recibir')).not.toBeInTheDocument();
  compararRecibido();
  // El motivo también se elige con botones.
  const rapidosApertura = within(screen.getByRole('group', { name: 'Motivos rápidos' })).getAllByRole('button').map(b => b.textContent);
  expect(rapidosApertura).toContain('Error del sistema');
  const submit = await screen.findByRole('button', { name: /^Abrir caja y mi turno/ }); expect(submit).toBeDisabled();
  // El botón dice qué falta (en rojo) y el campo no usa la validación nativa del navegador, que
  // mostraba «Please fill out this field.» en inglés.
  expect(submit).toHaveTextContent('Falta el motivo de la diferencia');
  expect(screen.getByLabelText('Motivo de la diferencia al recibir')).not.toHaveAttribute('required');
  fireEvent.change(screen.getByLabelText('Motivo de la diferencia al recibir'), { target: { value: 'Faltante al recibir' } });
  expect(submit).not.toHaveTextContent('Falta el motivo');
  fireEvent.click(submit);
  await waitFor(() => expect(openTurnoAction).toHaveBeenCalledWith(expect.objectContaining({ fondoInicial: 39000, motivoApertura: 'Faltante al recibir' })));
});

test('incluso sin fondo anterior exige elegir cero y vuelve a pedir confirmación al reabrir', async () => {
  jest.mocked(getCashContextAction).mockResolvedValue({ context: { ...context(), cajas: [{ ...caja, pending: null, efectivoDisponible: 0 }] } });
  render(<TurnoBar />);
  fireEvent.click(await screen.findByRole('button', { name: 'Abrir mi turno' }));
  const input = await screen.findByLabelText('Efectivo que recibís');
  await waitFor(() => expect(input).toBeEnabled());
  expect(input).toHaveValue(null);
  expect(screen.getByRole('button', { name: /Abrir caja y mi turno/ })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Sin efectivo recibido' }));
  expect(input).toHaveValue(0);
  expect(screen.getByRole('button', { name: 'Abrir caja y mi turno' })).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
  fireEvent.click(screen.getByRole('button', { name: 'Abrir mi turno' }));
  await waitFor(() => expect(screen.getByLabelText('Efectivo que recibís')).toBeEnabled());
  expect(screen.getByLabelText('Efectivo que recibís')).toHaveValue(null);
  expect(screen.getByRole('button', { name: /Abrir caja y mi turno/ })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Sin efectivo recibido' }));
  fireEvent.click(screen.getByRole('button', { name: 'Abrir caja y mi turno' }));
  await waitFor(() => expect(openTurnoAction).toHaveBeenCalledWith(expect.objectContaining({ fondoInicial: 0 })));
});

test('una caja en uso es de quien la abrió: dice quién la tiene y no deja abrir otro turno en ella', async () => {
  jest.mocked(getCashContextAction).mockResolvedValue({ context: { ...context(), multipleShiftsEnabled: true, cajas: [{ ...caja, session: { id: 'de-luis' } as CajaContext['session'], efectivoDisponible: null, operadores: [{ turnoId: 'otro-turno', id: 'otro', nombre: 'Luis Pérez' }] }] } });
  render(<TurnoBar />); fireEvent.click(screen.getByRole('button', { name: 'Abrir mi turno' }));
  expect(await screen.findByText('Caja principal la está usando Luis Pérez.')).toBeInTheDocument();
  expect(screen.queryByLabelText('Efectivo que recibís')).not.toBeInTheDocument();
  const submit = await screen.findByRole('button', { name: /^Abrir caja y mi turno/ });
  expect(submit).toBeDisabled();
  expect(submit).toHaveTextContent('Elegí una caja libre');
  expect(openTurnoAction).not.toHaveBeenCalled();
});

test('para cerrar hay que marcar los autos de más de 4 horas como que siguen, o cobrarlos', async () => {
  jest.mocked(getEstadiasAbiertasTurnoAction).mockResolvedValueOnce([
    { id: 'vieja', patente: 'AF876EB', vehicleType: 'AUTO', entryDay: '2026-10-05', entryTime: '07:11:00', anticipo: 0 },
  ]);
  jest.mocked(getCashContextAction).mockResolvedValue({ context: context(shift()) });
  const onCobrarEstadia = jest.fn();
  render(<TurnoBar onCobrarEstadia={onCobrarEstadia} />); fireEvent.click(await screen.findByRole('button', { name: 'Mi turno' }));
  const close = await screen.findByRole('button', { name: 'Cerrar mi turno y contar la caja' }); await waitFor(() => expect(close).toBeEnabled()); fireEvent.click(close);
  // Primer paso del cierre: solo los autos. «Seguir» espera a que estén todos revisados.
  expect(await screen.findByRole('heading', { name: '¿Sigue en la playa?' })).toBeInTheDocument();
  const seguir = screen.getByRole('button', { name: /^Seguir/ });
  expect(seguir).toBeDisabled();
  expect(seguir).toHaveTextContent('Falta 1 auto');
  expect(screen.queryByRole('button', { name: /^Confirmar cierre/ })).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Efectivo que contaste')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'AF876EB: sigue en la playa' }));
  await waitFor(() => expect(seguir).toBeEnabled());
  fireEvent.click(seguir);
  expect(await screen.findByRole('heading', { name: '¿Cuánto efectivo hay en el cajón?' })).toBeInTheDocument();
  // Se puede volver a los autos y cobrar el que se fue.
  fireEvent.click(screen.getByRole('button', { name: 'Volver a los autos' }));
  fireEvent.click(screen.getByRole('button', { name: 'AF876EB: se fue, cobrar' }));
  expect(onCobrarEstadia).toHaveBeenCalledWith('vieja');
});

test('con arqueo, si contó de más ofrece revisar los autos de más de 4 h', async () => {
  jest.mocked(getEstadiasAbiertasTurnoAction).mockResolvedValueOnce([
    { id: 'otra', patente: 'AB123CD', vehicleType: 'AUTO', entryDay: '2026-10-05', entryTime: '07:11:00', anticipo: 0 },
  ]);
  jest.mocked(getCashContextAction).mockResolvedValue({ context: context(shift()) });
  render(<TurnoBar />); fireEvent.click(await screen.findByRole('button', { name: 'Mi turno' }));
  const close = await screen.findByRole('button', { name: 'Cerrar mi turno y contar la caja' }); await waitFor(() => expect(close).toBeEnabled()); fireEvent.click(close);
  fireEvent.click(await screen.findByRole('button', { name: 'AB123CD: sigue en la playa' }));
  fireEvent.click(screen.getByRole('button', { name: /^Seguir/ }));
  await contar(1000);
  expect(screen.getByRole('status')).toHaveTextContent(/Sobran .*100/);
  expect(screen.getByText('Puede ser un auto que pagó y se fue sin registrar la salida.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Revisar los autos' }));
  expect(screen.getByRole('heading', { name: '¿Sigue en la playa?' })).toBeInTheDocument();
});

test('al contar recuerda el fondo con que arrancó la caja, sin mostrar lo esperado', async () => {
  const casos: [Partial<OpenTurno>, RegExp][] = [
    [{ fondoCaja: 25000, abrioLaCaja: true }, /Incluí los .*25\.000 que recibiste al empezar, más todo lo cobrado en efectivo/],
    [{ fondoCaja: 25000, abrioLaCaja: false }, /Incluí los .*25\.000 con que se abrió la caja/],
    [{ fondoCaja: 0, abrioLaCaja: true }, /Empezaste sin fondo: contá todo lo cobrado en efectivo/],
  ];
  for (const [extra, texto] of casos) {
    jest.mocked(getCashContextAction).mockResolvedValue({ context: context({ ...shift(), ...extra } as OpenTurno) });
    const vista = render(<TurnoBar />);
    fireEvent.click(await screen.findByRole('button', { name: 'Mi turno' }));
    const close = await screen.findByRole('button', { name: 'Cerrar mi turno y contar la caja' }); await waitFor(() => expect(close).toBeEnabled()); fireEvent.click(close);
    await screen.findByRole('heading', { name: '¿Cuánto efectivo hay en el cajón?' });
    const nota = screen.getByRole('note');
    expect(nota).toHaveTextContent(texto);
    // El esperado (900) no aparece antes de comparar.
    expect(nota).not.toHaveTextContent('900');
    vista.unmount();
  }
});

test('el administrador cierra el último turno con arqueo y motivo, preservando el formulario si falla', async () => {
  render(<TurnoBar turnoId="otro-turno" />); fireEvent.click(screen.getByRole('button', { name: 'Cerrar turno' }));
  await cargarBilletes(900);
  // Cierra el turno de otro: se dice de quién y no «lo que recibiste».
  expect(screen.getByText('Turno de Luis')).toBeInTheDocument();
  expect(screen.getByRole('note')).not.toHaveTextContent('recibiste');
  await compararYEsperar();
  dejar(0);
  const submit = await screen.findByRole('button', { name: /^Confirmar cierre de turno y caja/ }); expect(submit).toBeDisabled(); fireEvent.change(screen.getByLabelText('¿Por qué cerrás el turno de otra persona?'), { target: { value: 'Fin de jornada' } }); fireEvent.click(submit);
  await waitFor(() => expect(closeTurnoAction).toHaveBeenCalledWith('otro-turno', expect.objectContaining({ cerrarCaja: true, efectivoContado: 900, efectivoEsperado: 900, motivoCierreForzado: 'Fin de jornada', desglose: desgloseDe(900) })));
  // Si el servidor lo rechaza, se conserva lo cargado.
  expect(screen.getByLabelText('¿Por qué cerrás el turno de otra persona?')).toHaveValue('Fin de jornada');
  // Mientras recarga la caja después del rechazo, «Volver» está deshabilitado.
  const volver = screen.getByRole('button', { name: 'Volver al conteo' });
  await waitFor(() => expect(volver).toBeEnabled());
  fireEvent.click(volver);
  expect(screen.getByLabelText('$ 500')).toHaveValue('1');
  expect(screen.getByLabelText('$ 200')).toHaveValue('2');
});

test('un turno ya cerrado muestra un error y no ofrece abrir uno ajeno', async () => {
  jest.mocked(getCashContextAction).mockResolvedValue({ context: { ...context(), openTurnos: [] } });
  render(<TurnoBar turnoId="otro-turno" />); fireEvent.click(screen.getByRole('button', { name: 'Cerrar turno' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Este turno ya no está abierto');
});


test('arqueo ciego: el esperado aparece después de cargar lo contado y la diferencia pide motivo', async () => {
  jest.mocked(getCashContextAction).mockResolvedValue({ context: context(shift()) });
  render(<TurnoBar />);
  fireEvent.click(await screen.findByRole('button', { name: 'Mi turno' }));
  const close = await screen.findByRole('button', { name: 'Cerrar mi turno y contar la caja' });
  await waitFor(() => expect(close).toBeEnabled()); fireEvent.click(close);
  // Primero el total, vacío; nada que copie lo esperado.
  const total = await screen.findByLabelText('Total que contaste, incluido el fondo');
  await waitFor(() => expect(total).toBeEnabled());
  expect(total).toHaveValue(null);
  expect(screen.queryByText(/esperaba/)).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /^Conté todo/ })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: /^Comparar con lo esperado/ })).toBeDisabled();
  expect(screen.getByRole('button', { name: /^Comparar con lo esperado/ })).toHaveTextContent('Escribí el total que contaste');
  // Por billetes, la alternativa: tampoco precarga nada.
  fireEvent.click(screen.getByRole('button', { name: /^Contar por billetes/ }));
  for (const d of DENOMINACIONES.filter((d) => d > 50)) expect(screen.getByLabelText(pesosTest(d))).toHaveValue('');
  expect(screen.getByRole('button', { name: 'No hay efectivo' })).toBeInTheDocument();
  await cargarBilletes(800);
  // Subtotales y total contado, sin el esperado.
  expect(screen.getByText('Total contado').parentElement).toHaveTextContent(/800$/);
  // Escribir no alcanza: con cualquier número se averiguaba el esperado. Aparece al comparar.
  expect(screen.queryByText(/esperaba/)).not.toBeInTheDocument();
  expect(screen.queryByText(/Faltan/)).not.toBeInTheDocument();
  await compararYEsperar();
  // El resultado, una sola vez y en grande: cuánto falta, lo contado y lo esperado.
  const resultado = screen.getByRole('status');
  expect(resultado).toHaveTextContent(/Faltan .*100/);
  expect(resultado).toHaveTextContent(/Total que contaste, incluido el fondo: .*800 · se esperaba .*900/);
  expect(screen.getAllByText(/Faltan/)).toHaveLength(1);
  // Con diferencia, el motivo es un paso propio: «Seguir» espera el motivo.
  expect(screen.getByText('Paso 2 de 3')).toBeInTheDocument();
  const seguir = screen.getByRole('button', { name: /^Seguir/ });
  expect(seguir).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Motivo de la diferencia'), { target: { value: 'Faltante al contar' } });
  fireEvent.click(seguir);
  // Último paso: cuánto se deja, con la diferencia y su motivo arriba. Sin elegirlo no se confirma.
  expect(await screen.findByText('Paso 3 de 3')).toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent(/Faltan .*100.*Faltante al contar/);
  const confirmar = screen.getByRole('button', { name: /^Confirmar cierre de turno y caja/ });
  expect(confirmar).toBeDisabled();
  expect(confirmar).toHaveTextContent('Elegí cuánto dejás en caja');
  dejar(0);
  await waitFor(() => expect(confirmar).toBeEnabled());
  if (process.env.TURNOS_VISUAL_QA) {
    const snapshot = document.body.cloneNode(true) as HTMLElement;
    const inputs = document.body.querySelectorAll('input');
    snapshot.querySelectorAll('input').forEach((element, index) => element.setAttribute('value', inputs[index].value));
    writeFileSync('../estacionamiento-back-demo/.tmp/turnos-arqueo-ciego.html', snapshot.innerHTML);
  }
  fireEvent.click(confirmar);
  await waitFor(() => expect(closeTurnoAction).toHaveBeenCalledWith('yo-turno', expect.objectContaining({ efectivoContado: 800, efectivoEsperado: 900, observaciones: 'Faltante al contar',
    desglose: [{ denominacion: 500, cantidad: 1 }, { denominacion: 200, cantidad: 1 }, { denominacion: 100, cantidad: 1 }], primerConteoDesglose: [{ denominacion: 500, cantidad: 1 }, { denominacion: 200, cantidad: 1 }, { denominacion: 100, cantidad: 1 }] })));
});

// Un operador no pudo cerrar: el motivo estaba al final del diálogo y el botón quedaba gris sin
// decir por qué. Ahora va enseguida del resultado, con motivos rápidos, y el botón dice qué falta.
test('con diferencia, el motivo va debajo del resultado, el botón dice qué falta y «No sé el motivo» destraba', async () => {
  jest.mocked(getCashContextAction).mockResolvedValue({ context: context(shift()) });
  render(<TurnoBar />); fireEvent.click(await screen.findByRole('button', { name: 'Mi turno' }));
  const close = await screen.findByRole('button', { name: 'Cerrar mi turno y contar la caja' });
  await waitFor(() => expect(close).toBeEnabled()); fireEvent.click(close);
  await contar(800);
  const seguir = screen.getByRole('button', { name: /^Seguir/ });
  expect(seguir).toBeDisabled();
  expect(seguir).toHaveTextContent('Falta el motivo de la diferencia');
  // El motivo va enseguida del resultado, en su propio paso; lo que se deja en caja viene después.
  const motivo = screen.getByLabelText('Motivo de la diferencia');
  expect(screen.queryByLabelText('Cuánto dejás para el próximo turno')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Nota del turno (opcional)')).not.toBeInTheDocument();
  expect(screen.getByText('Queda en el historial y en Avisos.')).toBeInTheDocument();
  const rapidos = within(screen.getByRole('group', { name: 'Motivos rápidos' })).getAllByRole('button');
  expect(rapidos.map(b => b.textContent)).toEqual(['Error en un vuelto', 'Cobro sin registrar', 'Cobro registrado dos veces', 'Pago por transferencia anotado como efectivo', 'Retiro de efectivo sin registrar', 'Gasto sin registrar', 'Error del sistema', 'No sé el motivo']);
  const noSe = screen.getByRole('button', { name: 'No sé el motivo' });
  fireEvent.click(noSe);
  expect(noSe).toHaveAttribute('aria-pressed', 'true');
  expect(motivo).toHaveValue('No sé el motivo');
  expect(seguir).toBeEnabled();
  // Tocarlo de nuevo lo saca y vuelve a faltar.
  fireEvent.click(noSe);
  expect(motivo).toHaveValue('');
  expect(seguir).toBeDisabled();
  fireEvent.click(noSe);
  fireEvent.click(seguir);
  // Recién en el último paso: cuánto se deja (sin la nota opcional, el motivo ya la cubre).
  expect(screen.queryByLabelText('Nota del turno (opcional)')).not.toBeInTheDocument();
  dejar(0);
  const confirmar = screen.getByRole('button', { name: /^Confirmar cierre de turno y caja/ });
  await waitFor(() => expect(confirmar).toBeEnabled());
  // Un clic posterior al de «Seguir» (no el segundo de un doble clic).
  jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 5000);
  fireEvent.click(confirmar);
  jest.mocked(Date.now).mockRestore();
  await waitFor(() => expect(closeTurnoAction).toHaveBeenCalledWith('yo-turno', expect.objectContaining({ efectivoContado: 800, observaciones: 'No sé el motivo' })));
});

test('antes de contar, el botón pide el importe; si coincide no hay motivos rápidos', async () => {
  jest.mocked(getCashContextAction).mockResolvedValue({ context: context(shift()) });
  render(<TurnoBar />); fireEvent.click(await screen.findByRole('button', { name: 'Mi turno' }));
  const close = await screen.findByRole('button', { name: 'Cerrar mi turno y contar la caja' });
  await waitFor(() => expect(close).toBeEnabled()); fireEvent.click(close);
  await screen.findByLabelText('Total que contaste, incluido el fondo');
  await waitFor(() => expect(screen.getByRole('button', { name: /^Comparar con lo esperado/ })).toHaveTextContent('Escribí el total que contaste'));
  expect(screen.getByRole('button', { name: /^Comparar con lo esperado/ })).toBeDisabled();
  await contar(900);
  expect(screen.queryByRole('group', { name: 'Motivos rápidos' })).not.toBeInTheDocument();
  expect(screen.getByLabelText('Nota del turno (opcional)')).not.toBeRequired();
  // Coincide, pero cuánto se deja no viene elegido: el botón lo pide.
  expect(screen.getByLabelText('Cuánto dejás para el próximo turno')).toHaveValue(null);
  expect(screen.getByRole('button', { name: /^Confirmar cierre de turno y caja/ })).toBeDisabled();
  expect(screen.getByRole('button', { name: /^Confirmar cierre de turno y caja/ })).toHaveTextContent('Elegí cuánto dejás en caja');
  dejar(900);
  expect(screen.getByRole('button', { name: /^Confirmar cierre de turno y caja/ })).toBeEnabled();
});

test('si hay menos que el fondo sugerido, propone dejar todo sin exigir ese fondo', async () => {
  // El fondo sugerido es el de la caja (ya no hay uno inventado si la caja no lo trae).
  jest.mocked(getCashContextAction).mockResolvedValue({ context: context({ ...shift(), fondoObjetivo: 15000 } as OpenTurno) });
  render(<TurnoBar />); fireEvent.click(await screen.findByRole('button', { name: 'Mi turno' }));
  const close = await screen.findByRole('button', { name: 'Cerrar mi turno y contar la caja' });
  await waitFor(() => expect(close).toBeEnabled()); fireEvent.click(close);
  // El paso 2 no se ve hasta comparar el conteo.
  await screen.findByLabelText('Total que contaste, incluido el fondo');
  expect(screen.queryByLabelText('Cuánto dejás para el próximo turno')).not.toBeInTheDocument();
  await contar(900);
  expect(screen.getByLabelText('Cuánto dejás para el próximo turno')).toBeEnabled();
  expect(screen.getByRole('button', { name: /^Usar sugerido/ })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: /^Dejar todo/ }));
  expect(screen.getByLabelText('Cuánto dejás para el próximo turno')).toHaveValue(900);
  if (process.env.TURNOS_VISUAL_QA) writeFileSync('../estacionamiento-back-demo/.tmp/turnos-close.html', document.body.innerHTML);
  fireEvent.click(screen.getByRole('button', { name: /^Confirmar cierre de turno y caja/ }));
  await waitFor(() => expect(closeTurnoAction).toHaveBeenCalledWith('yo-turno', expect.objectContaining({ efectivoContado: 900, efectivoEsperado: 900, efectivoParaSiguiente: 900 })));
});

test('confirma el fondo recibido y suma cambio con botones, conservando diferencias', async () => {
  render(<TurnoBar />); fireEvent.click(await screen.findByRole('button', { name: 'Abrir mi turno' }));
  const received = await screen.findByLabelText('Efectivo que recibís'); await waitFor(() => expect(received).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Sin efectivo recibido' }));
  expect(received).toHaveValue(0);
  compararRecibido();
  expect(screen.getByLabelText('Motivo de la diferencia al recibir')).toBeInTheDocument();
  fireEvent.change(received, { target: { value: '40000' } });
  fireEvent.click(screen.getByRole('button', { name: /500$/ }));
  fireEvent.click(screen.getByRole('button', { name: /1.000$/ }));
  expect(screen.getByLabelText('Cambio que agregás ahora')).toHaveValue(1500);
  fireEvent.click(screen.getByRole('button', { name: 'No agrego cambio' }));
  expect(screen.getByLabelText('Cambio que agregás ahora')).toHaveValue(0);
  fireEvent.click(screen.getByRole('button', { name: /1.000$/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Abrir caja y mi turno' }));
  await waitFor(() => expect(openTurnoAction).toHaveBeenCalledWith(expect.objectContaining({ fondoInicial: 41000, cambioAgregado: 1000 })));
});

test('operadores no ven las acciones de retiro ni aporte, incluso en su propia caja', async () => {
  jest.mocked(useSession).mockReturnValue({ data: { user: { ...user, role: 'USER' } }, status: 'authenticated' } as ReturnType<typeof useSession>);
  jest.mocked(getCashContextAction).mockResolvedValue({ context: context(shift()) });
  render(<><TurnoBar /><CashMovementForm sesionId="sesion" expected={900} onUpdated={jest.fn()} /></>);
  fireEvent.click(await screen.findByRole('button', { name: 'Mi turno' }));
  expect(await screen.findByRole('button', { name: 'Cerrar mi turno y contar la caja' })).toBeInTheDocument();
  // Arqueo ciego: el operador no ve el esperado antes de contar.
  expect(screen.queryByText('Efectivo esperado en la caja')).not.toBeInTheDocument();
  expect(screen.getByText('Lo contás al cerrar')).toBeInTheDocument();
  expect(screen.queryByRole('region', { name: 'Movimientos de efectivo' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Retirar efectivo' })).not.toBeInTheDocument();
});

test('el administrador tampoco ve el esperado ni los cobros antes de contar su turno', async () => {
  const resumen = { efectivoCobrado: 220000, mercadoPagoAlias: 0, mercadoPagoQr: 0, transferencias: 0, gastosEfectivo: 0, sueldoRetirado: 0, retirosRecaudacion: 0, totalRetirado: 0, vehiculosInicio: 3, salidas: 5, vehiculosFin: null, efectivoParaSiguiente: null, movimientos: [] };
  jest.mocked(getCashContextAction).mockResolvedValue({ context: context({ ...shift(), resumen } as unknown as OpenTurno) });
  render(<TurnoBar />);
  fireEvent.click(await screen.findByRole('button', { name: 'Mi turno' }));
  expect(await screen.findByRole('button', { name: 'Cerrar mi turno y contar la caja' })).toBeInTheDocument();
  expect(screen.getByText('Lo contás al cerrar')).toBeInTheDocument();
  expect(screen.queryByText('Efectivo esperado en la caja')).not.toBeInTheDocument();
  // El resumen sigue (vehículos, retiros), sin lo cobrado: el efectivo cobrado dejaría adivinar el esperado.
  expect(screen.getByRole('region', { name: 'Resumen del turno' })).toBeInTheDocument();
  expect(screen.queryByText('Cobros del turno')).not.toBeInTheDocument();
  expect(screen.queryByText('$ 220.000')).not.toBeInTheDocument();
});

test('administración puede retirar todo con motivo y revisar el saldo resultante', async () => {
  const onUpdated = jest.fn();
  jest.mocked(addCashMovementAction).mockResolvedValue({ success: true });
  const view = render(<CashMovementForm sesionId="sesion" expected={900} onUpdated={onUpdated} />);
  fireEvent.click(screen.getByRole('button', { name: 'Retirar efectivo' }));
  fireEvent.click(screen.getByRole('button', { name: /^Retirar todo/ }));
  expect(screen.getByRole('button', { name: 'Confirmar retiro' })).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Motivo del retiro'), { target: { value: 'Entrega al encargado' } });
  expect(screen.getByText('Efectivo después del movimiento')).toBeInTheDocument();
  if (process.env.TURNOS_VISUAL_QA) writeFileSync('../estacionamiento-back-demo/.tmp/turnos-movement.html', view.container.innerHTML);
  fireEvent.click(screen.getByRole('button', { name: 'Confirmar retiro' }));
  await waitFor(() => expect(addCashMovementAction).toHaveBeenCalledWith('sesion', { tipo: 'RETIRO', importe: 900, efectivoEsperado: 900, motivo: 'Entrega al encargado' }));
  expect(onUpdated).toHaveBeenCalled();
});


test('el selector permite elegir otra caja y utiliza exclusivamente su fondo', async () => {
  global.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  HTMLElement.prototype.scrollIntoView = jest.fn();
  const lateral = { ...caja, id: 'lateral', nombre: 'Entrada lateral', principal: false, efectivoDisponible: 20000, pending: { ...caja.pending!, id: 'cierre-lateral', efectivoParaSiguiente: 20000 } };
  jest.mocked(getCashContextAction).mockResolvedValue({ context: { ...context(), multipleShiftsEnabled: true, cajas: [caja, lateral] } });
  render(<TurnoBar />); fireEvent.click(await screen.findByRole('button', { name: 'Abrir mi turno' }));
  const select = await screen.findByRole('combobox', { name: '¿En qué caja vas a trabajar?' });
  await waitFor(() => expect(select).toBeEnabled());
  fireEvent.change(screen.getByLabelText('Efectivo que recibís'), { target: { value: '40000' } });
  expect(screen.getByLabelText('Efectivo que recibís')).toHaveValue(40000);
  fireEvent.keyDown(select, { key: 'ArrowDown' });
  const option = await screen.findByRole('option', { name: 'Entrada lateral · Libre' });
  if (process.env.TURNOS_VISUAL_QA) writeFileSync('../estacionamiento-back-demo/.tmp/turnos-select.html', document.body.innerHTML);
  fireEvent.click(option);
  await waitFor(() => expect(screen.getByLabelText('Efectivo que recibís')).toHaveValue(null));
  await waitFor(() => expect(screen.getByLabelText('Efectivo que recibís')).toBeEnabled());
  expect(screen.getByRole('button', { name: /Abrir caja y mi turno/ })).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Efectivo que recibís'), { target: { value: '20000' } });
  expect(screen.getByLabelText('Efectivo que recibís')).toHaveValue(20000);
  compararRecibido();
  const submit = await screen.findByRole('button', { name: 'Abrir caja y mi turno' }); await waitFor(() => expect(submit).toBeEnabled()); fireEvent.click(submit);
  await waitFor(() => expect(openTurnoAction).toHaveBeenCalledWith(expect.objectContaining({ cajaId: 'lateral', sesionAnteriorId: 'cierre-lateral', fondoInicial: 20000 })));
});


test.each([{ counted: 105000, salary: 25000, withdrawn: 65000 }, { counted: 23000, salary: 0, withdrawn: 8000 }])('sueldo protege el fondo al contar $counted', async ({ counted, salary, withdrawn }) => {
  const active = { ...shift(), efectivoDisponible: counted, fondoObjetivo: 15000, sueldoPrevisto: 25000 };
  jest.mocked(getCashContextAction).mockResolvedValue({ context: context(active) });
  render(<TurnoBar />);
  fireEvent.click(await screen.findByRole('button', { name: 'Mi turno' }));
  const close = await screen.findByRole('button', { name: 'Cerrar mi turno y contar la caja' });
  await waitFor(() => expect(close).toBeEnabled()); fireEvent.click(close);
  await contar(active.efectivoDisponible);
  expect(screen.getByLabelText('Cuánto dejás para el próximo turno')).toHaveValue(null);
  fireEvent.click(screen.getByRole('button', { name: /^Usar sugerido/ }));
  expect(screen.getByLabelText('Cuánto dejás para el próximo turno')).toHaveValue(15000);
  expect(screen.getByRole('region', { name: 'Cómo queda la caja' })).toHaveTextContent(new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(withdrawn).replace(/\s/g, ' '));
  if (!salary) expect(screen.getByRole('alert')).toHaveTextContent('No se descontará el sueldo');
  if (process.env.TURNOS_VISUAL_QA) writeFileSync(`../estacionamiento-back-demo/.tmp/sueldo-${counted}.html`, document.body.innerHTML);
  const confirmar = screen.getByRole('button', { name: /^Confirmar cierre de turno y caja/ }); await waitFor(() => expect(confirmar).toBeEnabled()); fireEvent.click(confirmar);
  await waitFor(() => expect(closeTurnoAction).toHaveBeenCalledWith(active.id, expect.objectContaining({ sueldoEsperado: salary, efectivoParaSiguiente: 15000 })));
});

test('una caja sin fondo no sugiere fondo y propone dejar $0', async () => {
  const active = { ...shift(), efectivoDisponible: 30000, fondoObjetivo: 0, sueldoPrevisto: 25000 };
  jest.mocked(getCashContextAction).mockResolvedValue({ context: context(active) });
  render(<TurnoBar />);
  fireEvent.click(await screen.findByRole('button', { name: 'Mi turno' }));
  const close = await screen.findByRole('button', { name: 'Cerrar mi turno y contar la caja' });
  await waitFor(() => expect(close).toBeEnabled()); fireEvent.click(close);
  await contar(30000);
  expect(screen.queryByRole('button', { name: /^Usar sugerido/ })).toBeNull();
  expect(screen.queryByText(/Fondo de referencia/)).toBeNull();
  expect(screen.getByText(/configurada sin fondo/)).toBeInTheDocument();
  expect(screen.getByLabelText('Cuánto dejás para el próximo turno')).toHaveValue(null);
  // Sin fondo, la opción rápida es no dejar nada.
  fireEvent.click(screen.getByRole('button', { name: /^No dejo nada/ }));
  expect(screen.getByLabelText('Cuánto dejás para el próximo turno')).toHaveValue(0);
  const confirmar = screen.getByRole('button', { name: /^Confirmar cierre de turno y caja/ }); await waitFor(() => expect(confirmar).toBeEnabled()); fireEvent.click(confirmar);
  await waitFor(() => expect(closeTurnoAction).toHaveBeenCalledWith(active.id, expect.objectContaining({ sueldoEsperado: 25000, efectivoParaSiguiente: 0 })));
});

test('al confirmar el arqueo queda un resumen del cierre hasta tocar «Listo»', async () => {
  jest.mocked(getCashContextAction).mockResolvedValue({ context: context(shift()) });
  jest.mocked(closeTurnoAction).mockResolvedValue({ turno: { alertaSueldo: null } } as never);
  render(<TurnoBar />);
  fireEvent.click(await screen.findByRole('button', { name: 'Mi turno' }));
  const close = await screen.findByRole('button', { name: 'Cerrar mi turno y contar la caja' });
  await waitFor(() => expect(close).toBeEnabled()); fireEvent.click(close);
  await contar(900);
  dejar(0);
  const confirmar = screen.getByRole('button', { name: /^Confirmar cierre de turno y caja/ }); await waitFor(() => expect(confirmar).toBeEnabled()); fireEvent.click(confirmar);
  // Antes era un aviso de unos segundos; ahora el resumen queda en pantalla.
  const resumen = await screen.findByRole('region', { name: 'Resumen del cierre' });
  expect(resumen).toHaveTextContent('Conteo: Coincide');
  expect(resumen).toHaveTextContent('Queda para el próximo turno');
  expect(screen.getByRole('heading', { name: 'Turno y caja cerrados' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Listo' }));
  await waitFor(() => expect(screen.queryByRole('region', { name: 'Resumen del cierre' })).not.toBeInTheDocument());
});

test('dejando menos que el fondo aparece el sueldo: se compara con lo que queda en la caja', async () => {
  // Contó 15.000 (= fondo) y el sueldo es 5.000: con el fondo no alcanza; dejando 10.000, sí.
  const active = { ...shift(), efectivoDisponible: 15000, fondoObjetivo: 15000, sueldoPrevisto: 5000 };
  jest.mocked(getCashContextAction).mockResolvedValue({ context: context(active) });
  render(<TurnoBar />);
  fireEvent.click(await screen.findByRole('button', { name: 'Mi turno' }));
  const close = await screen.findByRole('button', { name: 'Cerrar mi turno y contar la caja' });
  await waitFor(() => expect(close).toBeEnabled()); fireEvent.click(close);
  await contar(15000);
  expect(screen.getByRole('alert')).toHaveTextContent(/dejá .*10\.000 o menos/);
  expect(screen.queryByRole('switch', { name: /Retirar mi sueldo/ })).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Cuánto dejás para el próximo turno'), { target: { value: '10000' } });
  expect(screen.getByRole('switch', { name: /Retirar mi sueldo/ })).toHaveAttribute('aria-checked', 'true');
  const confirmar = screen.getByRole('button', { name: /^Confirmar cierre de turno y caja/ }); await waitFor(() => expect(confirmar).toBeEnabled()); fireEvent.click(confirmar);
  await waitFor(() => expect(closeTurnoAction).toHaveBeenCalledWith(active.id, expect.objectContaining({ sueldoEsperado: 5000, efectivoContado: 15000, efectivoParaSiguiente: 10000 })));
});

test('si el efectivo alcanza, se puede elegir no retirar el sueldo y queda para el retiro', async () => {
  const active = { ...shift(), efectivoDisponible: 105000, fondoObjetivo: 15000, sueldoPrevisto: 25000 };
  jest.mocked(getCashContextAction).mockResolvedValue({ context: context(active) });
  render(<TurnoBar />);
  fireEvent.click(await screen.findByRole('button', { name: 'Mi turno' }));
  const close = await screen.findByRole('button', { name: 'Cerrar mi turno y contar la caja' });
  await waitFor(() => expect(close).toBeEnabled()); fireEvent.click(close);
  await contar(active.efectivoDisponible);
  // «Cambiar importe» va al medio de lo que se deja en caja.
  const dejar = within(screen.getByRole('group', { name: 'Opciones rápidas: Cuánto dejás para el próximo turno' })).getAllByRole('button');
  expect(dejar.map(o => o.textContent?.replace(/\$.*/, '').trim())).toEqual(['Usar sugerido', 'Cambiar importe', 'Dejar todo']);
  fireEvent.click(dejar[0]);
  const sueldo = screen.getByRole('switch', { name: /Retirar mi sueldo/ });
  expect(sueldo).toHaveAttribute('aria-checked', 'true');
  expect(sueldo).toHaveTextContent('25.000');
  fireEvent.click(sueldo);
  expect(sueldo).toHaveAttribute('aria-checked', 'false');
  expect(sueldo).toHaveTextContent('Queda en la caja');
  // Sin sueldo, el retiro de recaudación incluye esos $25.000: 105.000 − 15.000.
  expect(screen.getByRole('region', { name: 'Cómo queda la caja' })).toHaveTextContent(new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(90000).replace(/\s/g, ' '));
  const confirmar = screen.getByRole('button', { name: /^Confirmar cierre de turno y caja/ }); await waitFor(() => expect(confirmar).toBeEnabled()); fireEvent.click(confirmar);
  await waitFor(() => expect(closeTurnoAction).toHaveBeenCalledWith(active.id, expect.objectContaining({ sueldoEsperado: 0, sinSueldo: true, efectivoParaSiguiente: 15000 })));
});

test.each([0, 10000, 20000, 80000])('el operador elige dejar %i y el retiro se calcula separado del sueldo', async (paraSiguiente) => {
  const active = { ...shift(), efectivoDisponible: 105000, fondoObjetivo: 15000, sueldoPrevisto: 25000 };
  jest.mocked(getCashContextAction).mockResolvedValue({ context: context(active) });
  render(<TurnoBar />);
  fireEvent.click(await screen.findByRole('button', { name: 'Mi turno' }));
  const close = await screen.findByRole('button', { name: 'Cerrar mi turno y contar la caja' });
  await waitFor(() => expect(close).toBeEnabled()); fireEvent.click(close);
  await contar(active.efectivoDisponible);
  const input = screen.getByLabelText('Cuánto dejás para el próximo turno');
  // No viene elegido: el sugerido es una opción, no un valor cargado.
  expect(input).toHaveValue(null);
  expect(screen.getByText(/Sugerido .*15\.000: podés dejar más, menos o \$0/)).toBeInTheDocument();
  // «Cambiar importe» está una sola vez, entre las opciones (antes también arriba del importe).
  expect(screen.getAllByRole('button', { name: /Cambiar importe/ })).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'Cambiar importe' }));
  expect(input).toHaveFocus();
  fireEvent.change(input, { target: { value: String(paraSiguiente) } });
  const resumen = screen.getByRole('region', { name: 'Cómo queda la caja' });
  const importe = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(80000 - paraSiguiente).replace(/\s/g, ' ');
  expect(within(resumen).getByText('Sacás: recaudación').parentElement).toHaveTextContent(importe);
  const confirmar = screen.getByRole('button', { name: /^Confirmar cierre de turno y caja/ });
  await waitFor(() => expect(confirmar).toBeEnabled());
  if (process.env.TURNOS_VISUAL_QA && paraSiguiente === 20000) {
    const snapshot = document.body.cloneNode(true) as HTMLElement;
    // innerHTML conserva el atributo inicial; la captura tiene que mostrar el importe editado.
    const inputs = document.body.querySelectorAll('input');
    snapshot.querySelectorAll('input').forEach((input, index) => input.setAttribute('value', inputs[index].value));
    writeFileSync('../estacionamiento-back-demo/.tmp/turnos-dejar-importe.html', snapshot.innerHTML);
  }
  fireEvent.click(confirmar);
  await waitFor(() => expect(closeTurnoAction).toHaveBeenCalledWith(active.id, expect.objectContaining({ sueldoEsperado: 25000, efectivoContado: 105000, efectivoParaSiguiente: paraSiguiente })));
  // Si el servidor pide revisar el cierre, se conserva la elección del operador.
  expect(input).toHaveValue(paraSiguiente);
});

test('conserva lo que eligió dejar al corregir el conteo y permite volver al sugerido', async () => {
  const active = { ...shift(), efectivoDisponible: 105000, fondoObjetivo: 15000, sueldoPrevisto: 25000 };
  jest.mocked(getCashContextAction).mockResolvedValue({ context: context(active) });
  render(<TurnoBar />);
  fireEvent.click(await screen.findByRole('button', { name: 'Mi turno' }));
  const close = await screen.findByRole('button', { name: 'Cerrar mi turno y contar la caja' });
  await waitFor(() => expect(close).toBeEnabled()); fireEvent.click(close);
  await contar(active.efectivoDisponible);
  const input = screen.getByLabelText('Cuánto dejás para el próximo turno');
  fireEvent.change(input, { target: { value: '20000' } });
  // Corrige el conteo: vuelve al paso anterior, cambia el importe y compara de nuevo.
  fireEvent.click(screen.getByRole('button', { name: 'Volver al conteo' }));
  // El total que escribió sigue ahí para corregirlo.
  expect(screen.getByLabelText('Total que contaste, incluido el fondo')).toHaveValue(105000);
  await contar(110000);
  // Con diferencia, lo que se deja va después del paso del motivo; lo elegido se conserva.
  expect(screen.queryByLabelText('Cuánto dejás para el próximo turno')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: /^Seguir/ })).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Motivo de la diferencia'), { target: { value: 'Sobrante al contar' } });
  fireEvent.click(screen.getByRole('button', { name: /^Seguir/ }));
  const deja = screen.getByLabelText('Cuánto dejás para el próximo turno');
  expect(deja).toHaveValue(20000);
  await waitFor(() => expect(screen.getByRole('button', { name: /^Confirmar cierre de turno y caja/ })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: /^Usar sugerido/ }));
  expect(deja).toHaveValue(15000);
  fireEvent.click(screen.getByRole('button', { name: /^Dejar todo/ }));
  expect(deja).toHaveValue(85000);
});

test('no confirma un cierre con importe vacío, negativo, fraccionario o mayor al efectivo después del sueldo', async () => {
  const active = { ...shift(), efectivoDisponible: 105000, fondoObjetivo: 15000, sueldoPrevisto: 25000 };
  jest.mocked(getCashContextAction).mockResolvedValue({ context: context(active) });
  render(<TurnoBar />);
  fireEvent.click(await screen.findByRole('button', { name: 'Mi turno' }));
  const close = await screen.findByRole('button', { name: 'Cerrar mi turno y contar la caja' });
  await waitFor(() => expect(close).toBeEnabled()); fireEvent.click(close);
  await contar(active.efectivoDisponible);
  const input = screen.getByLabelText('Cuánto dejás para el próximo turno');
  for (const value of ['', '-1', '1.5', '80001']) {
    fireEvent.change(input, { target: { value } });
    expect(screen.getByRole('button', { name: /^Confirmar cierre de turno y caja/ })).toBeDisabled();
    fireEvent.submit(input.closest('form')!);
    expect(closeTurnoAction).not.toHaveBeenCalled();
  }
  expect(screen.getByRole('alert')).toHaveTextContent('No podés dejar más de');
});


test('cierre con efectivo coincidente permite dejar una nota para el próximo turno', async () => {
  jest.mocked(getCashContextAction).mockResolvedValue({ context: context(shift()) });
  render(<TurnoBar />); fireEvent.click(await screen.findByRole('button', { name: 'Mi turno' }));
  const close = await screen.findByRole('button', { name: 'Cerrar mi turno y contar la caja' });
  await waitFor(() => expect(close).toBeEnabled()); fireEvent.click(close);
  await contar(900);
  fireEvent.change(screen.getByLabelText('Nota del turno (opcional)'), { target: { value: 'Revisar la camioneta que quedó dentro' } });
  expect(screen.getByText('Se publica automáticamente en Avisos.')).toBeInTheDocument();
  dejar(0);
  fireEvent.click(screen.getByRole('button', { name: /^Confirmar cierre de turno y caja/ }));
  await waitFor(() => expect(closeTurnoAction).toHaveBeenCalledWith('yo-turno', expect.objectContaining({ efectivoContado: 900, observaciones: 'Revisar la camioneta que quedó dentro' })));
});

// Al desbloquear el celular el reloj de la caja dispara antes de que vuelva la red. La consulta que
// falla con «Failed to fetch» corre en una transición: si se escapaba, React la mandaba a la
// pantalla de error y la app entera quedaba en «La aplicación tuvo un error».
test('una consulta de la caja que falla por la red no tira la pantalla de error', async () => {
  class Atrapa extends React.Component<{ children: React.ReactNode }, { roto: boolean }> {
    state = { roto: false };
    static getDerivedStateFromError() { return { roto: true }; }
    render() { return this.state.roto ? <p>pantalla de error</p> : this.props.children; }
  }
  render(<Atrapa><TurnoBar /></Atrapa>);
  expect(await screen.findByRole('button', { name: 'Abrir mi turno' })).toBeInTheDocument();
  const antes = jest.mocked(getCashContextAction).mock.calls.length;
  jest.mocked(getCashContextAction).mockRejectedValue(new TypeError('Failed to fetch'));
  window.dispatchEvent(new Event('online'));
  await waitFor(() => expect(jest.mocked(getCashContextAction).mock.calls.length).toBeGreaterThan(antes));
  await new Promise((r) => setTimeout(r, 50));
  expect(screen.queryByText('pantalla de error')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Abrir mi turno' })).toBeInTheDocument();
});

test('arqueo: la conciliación se pide recién al comparar y se envía el primer conteo aunque se corrija', async () => {
  jest.mocked(getCashContextAction).mockResolvedValue({ context: context(shift()) });
  render(<TurnoBar />);
  fireEvent.click(await screen.findByRole('button', { name: 'Mi turno' }));
  const close = await screen.findByRole('button', { name: 'Cerrar mi turno y contar la caja' });
  await waitFor(() => expect(close).toBeEnabled()); fireEvent.click(close);
  await cargarBilletes(800);
  // Antes de comparar no viaja nada de lo esperado.
  expect(getConciliacionAction).not.toHaveBeenCalled();
  await compararYEsperar();
  expect(getConciliacionAction).toHaveBeenCalledWith('yo-turno');
  // Vio «Faltan $100», volvió a contar y corrigió a lo esperado: el cierre lleva los dos importes.
  fireEvent.click(screen.getByRole('button', { name: 'Volver a contar' }));
  await contar(900);
  dejar(0);
  const confirmar = screen.getByRole('button', { name: /^Confirmar cierre de turno y caja/ }); await waitFor(() => expect(confirmar).toBeEnabled()); fireEvent.click(confirmar);
  // Y los billetes de cada conteo: el primero (800) y el final (900).
  await waitFor(() => expect(closeTurnoAction).toHaveBeenCalledWith('yo-turno', expect.objectContaining({ efectivoContado: 900, primerConteo: 800,
    primerConteoDesglose: desgloseDe(800), desglose: desgloseDe(900) })));
});

test('un doble clic en «Comparar» no cierra la caja: primero se ve cuánto se deja y el sueldo', async () => {
  jest.mocked(getCashContextAction).mockResolvedValue({ context: context(shift()) });
  render(<TurnoBar />);
  fireEvent.click(await screen.findByRole('button', { name: 'Mi turno' }));
  const close = await screen.findByRole('button', { name: 'Cerrar mi turno y contar la caja' });
  await waitFor(() => expect(close).toBeEnabled()); fireEvent.click(close);
  await cargarBilletes(900);
  const comparar = screen.getByRole('button', { name: 'Comparar con lo esperado' });
  const reloj = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
  comparar.focus();
  fireEvent.click(comparar, { detail: 1 });
  // «Confirmar» aparece en el mismo lugar, pero es otro botón y el foco pasa al resultado.
  const confirmar = await screen.findByRole('button', { name: /^Confirmar cierre de turno y caja/ });
  expect(confirmar).not.toBe(comparar);
  expect(confirmar).not.toHaveFocus();
  expect(screen.getByText('Coincide').closest('[role="status"]')).toHaveFocus();
  dejar(0);
  await waitFor(() => expect(confirmar).toBeEnabled());
  // El segundo clic del doble clic no cierra.
  fireEvent.click(confirmar, { detail: 2 });
  expect(closeTurnoAction).not.toHaveBeenCalled();
  expect(screen.getByLabelText('Cuánto dejás para el próximo turno')).toBeInTheDocument();
  // Un clic posterior, ya con el resultado a la vista, sí.
  reloj.mockReturnValue(1_001_000);
  fireEvent.click(confirmar, { detail: 1 });
  reloj.mockRestore();
  await waitFor(() => expect(closeTurnoAction).toHaveBeenCalledWith('yo-turno', expect.objectContaining({ efectivoContado: 900 })));
});

test('el super admin no abre turnos de caja: lo explica y no deja abrir', async () => {
  jest.mocked(useSession).mockReturnValue({ data: { user: { ...user, role: 'SUPER_ADMIN' } }, status: 'authenticated' } as ReturnType<typeof useSession>);
  render(<TurnoBar />);
  fireEvent.click(await screen.findByRole('button', { name: 'Abrir mi turno' }));
  expect(await screen.findByText(/El super admin no abre turnos de caja/)).toBeInTheDocument();
  const input = await screen.findByLabelText('Efectivo que recibís'); await waitFor(() => expect(input).toBeEnabled());
  fireEvent.change(input, { target: { value: '40000' } });
  fireEvent.click(screen.getByRole('button', { name: 'Comparar con lo que dejó' }));
  expect(screen.getByRole('button', { name: /^Abrir caja y mi turno/ })).toBeDisabled();
});

test('al cerrar, si lo contado coincide, se ve «Coincide» y no pide motivo', async () => {
  jest.mocked(getCashContextAction).mockResolvedValue({ context: context(shift()) });
  render(<TurnoBar />);
  fireEvent.click(await screen.findByRole('button', { name: 'Mi turno' }));
  const close = await screen.findByRole('button', { name: 'Cerrar mi turno y contar la caja' });
  await waitFor(() => expect(close).toBeEnabled()); fireEvent.click(close);
  expect(await screen.findByLabelText('Total que contaste, incluido el fondo')).toBeInTheDocument();
  await contar(900);
  expect(within(screen.getAllByRole('status').find(e => e.textContent?.includes('Coincide'))!).getByText('Coincide')).toBeInTheDocument();
  expect(screen.queryByRole('group', { name: 'Motivos rápidos' })).not.toBeInTheDocument();
});

test('aunque coincida, después de comparar se ven los cobros digitales sin verificar', async () => {
  jest.mocked(getConciliacionAction).mockResolvedValueOnce({ fondoInicial: 0, ingresos: 900, egresos: 0, esperado: 900, movimientos: [],
    sinVerificar: [{ tipo: 'TRANSFERENCIA', id: 't1', hora: '10:15', concepto: 'AB123CD', operador: 'Ana', importe: 4000 }] } as never);
  jest.mocked(getCashContextAction).mockResolvedValue({ context: context(shift()) });
  render(<TurnoBar />); fireEvent.click(await screen.findByRole('button', { name: 'Mi turno' }));
  const close = await screen.findByRole('button', { name: 'Cerrar mi turno y contar la caja' });
  await waitFor(() => expect(close).toBeEnabled()); fireEvent.click(close);
  await contar(900);
  expect(screen.getByRole('status')).toHaveTextContent('Coincide');
  expect(await screen.findByRole('heading', { name: /Cobros digitales sin verificar/ })).toBeInTheDocument();
});

test('cierre con el total escrito: no manda billetes y separa lo contado de lo que se deja', async () => {
  jest.mocked(getCashContextAction).mockResolvedValue({ context: context(shift()) });
  render(<TurnoBar />);
  fireEvent.click(await screen.findByRole('button', { name: 'Mi turno' }));
  const close = await screen.findByRole('button', { name: 'Cerrar mi turno y contar la caja' });
  await waitFor(() => expect(close).toBeEnabled()); fireEvent.click(close);
  await contar(900);
  // El total contado y lo que se deja son dos cosas distintas, cada una con su nombre.
  const caja = screen.getByRole('region', { name: 'Cómo queda la caja' });
  expect(caja).toHaveTextContent(/Total que contaste, incluido el fondo\$\s?900/);
  expect(screen.getByLabelText('Cuánto dejás para el próximo turno')).toHaveValue(null);
  expect(screen.getByText(/Sale del total que contaste/)).toBeInTheDocument();
  dejar(300);
  expect(caja).toHaveTextContent(/Queda para el próximo turno\$\s?300/);
  const confirmar = screen.getByRole('button', { name: /^Confirmar cierre de turno y caja/ }); await waitFor(() => expect(confirmar).toBeEnabled()); fireEvent.click(confirmar);
  await waitFor(() => expect(closeTurnoAction).toHaveBeenCalled());
  const enviado = jest.mocked(closeTurnoAction).mock.calls[0][1] as Record<string, unknown>;
  expect(enviado).toMatchObject({ efectivoContado: 900, primerConteo: 900, efectivoParaSiguiente: 300 });
  expect(enviado).not.toHaveProperty('desglose');
  expect(enviado).not.toHaveProperty('primerConteoDesglose');
});

test('de los billetes se puede volver al total, que queda con lo que sumaron', async () => {
  jest.mocked(getCashContextAction).mockResolvedValue({ context: context(shift()) });
  render(<TurnoBar />);
  fireEvent.click(await screen.findByRole('button', { name: 'Mi turno' }));
  const close = await screen.findByRole('button', { name: 'Cerrar mi turno y contar la caja' });
  await waitFor(() => expect(close).toBeEnabled()); fireEvent.click(close);
  await cargarBilletes(800);
  fireEvent.click(screen.getByRole('button', { name: 'Escribir el total' }));
  expect(screen.getByLabelText('Total que contaste, incluido el fondo')).toHaveValue(800);
  expect(screen.queryByLabelText('$ 20.000')).not.toBeInTheDocument();
});

test('con el sueldo apagado, un turno que lo tenía previsto cierra sin ofrecerlo ni retirarlo', async () => {
  mockSueldos.activos = false;
  const active = { ...shift(), efectivoDisponible: 105000, fondoObjetivo: 15000, sueldoPrevisto: 25000 };
  jest.mocked(getCashContextAction).mockResolvedValue({ context: context(active) });
  render(<TurnoBar />);
  fireEvent.click(await screen.findByRole('button', { name: 'Mi turno' }));
  const close = await screen.findByRole('button', { name: 'Cerrar mi turno y contar la caja' });
  await waitFor(() => expect(close).toBeEnabled()); fireEvent.click(close);
  await contar(active.efectivoDisponible);
  fireEvent.click(within(screen.getByRole('group', { name: 'Opciones rápidas: Cuánto dejás para el próximo turno' })).getAllByRole('button')[0]);
  expect(screen.queryByRole('switch', { name: /sueldo/i })).not.toBeInTheDocument();
  expect(screen.queryByText(/sueldo/i)).not.toBeInTheDocument();
  // Todo lo que no queda en la caja es retiro de recaudación: 105.000 − 15.000.
  expect(screen.getByRole('region', { name: 'Cómo queda la caja' })).toHaveTextContent(new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(90000).replace(/\s/g, ' '));
  const confirmar = screen.getByRole('button', { name: /^Confirmar cierre de turno y caja/ }); await waitFor(() => expect(confirmar).toBeEnabled()); fireEvent.click(confirmar);
  await waitFor(() => expect(closeTurnoAction).toHaveBeenCalledWith(active.id, expect.objectContaining({ sueldoEsperado: 0, sinSueldo: false, efectivoParaSiguiente: 15000 })));
});
