import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { auth } from '@/auth';
import { contextoOperativo } from '@/lib/configuracion-inicial.server';
import { normalizarModalidad, type Modalidad } from '@/lib/modalidad';

// La modalidad de la playa elegida, para páginas del servidor (las del cliente usan useTenant).
// Elige la playa igual que (protected)/layout.tsx. Ante un error queda «con cobro», que es lo que
// el backend sigue validando de todos modos.
export async function modalidadActual(): Promise<Modalidad> {
  try {
    const session = await auth();
    // El mismo pedido del layout (cache por render): una consulta menos al backend por página.
    const context = await contextoOperativo();
    const selected = (await cookies()).get('parking-playa')?.value;
    const playa = context.role === 'USER'
      ? (context.playas.length === 1 ? context.playas[0] : undefined)
      : context.playas.find((p) => selected === `${session?.user?.id}:${p.id}`) ?? (context.playas.length === 1 ? context.playas[0] : undefined);
    return normalizarModalidad(playa?.modalidad);
  } catch {
    return 'CON_COBRO';
  }
}

// Las pantallas de vehículos de rotación (entradas y salidas, tarifas, planilla, frecuentes, tipos
// de vehículo): una playa solo de cocheras mensuales no las tiene y va directo a Inquilinos, que
// es su mostrador. El backend rechaza igual cada operación.
export async function exigirTickets() {
  if ((await modalidadActual()) === 'SOLO_INQUILINOS') redirect('/renters');
}
