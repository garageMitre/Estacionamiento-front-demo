'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import {
  Bell,
  Box,
  Building2,
  ChevronDown,
  LayoutDashboard,
  LogOut,
  MapPin,
  Banknote,
  Plus,
  TicketIcon,
  TriangleAlert,
  Users,
} from 'lucide-react';

import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { estiloRol } from '@/components/rol-avatar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { signOut } from 'next-auth/react';
import Link from 'next/link';
import { useTenant } from '@/components/tenant-provider';
import { seccionesAdmin } from './secciones-admin';
import { User } from 'next-auth';
import { BoxListDialog } from '../box-list-dialog';
import { CreateOtherPaymentDialog } from '@/app/(protected)/admin/other-payments/components/create-other-payment-dialog';
import { useNotifications } from '@/hooks/use-notification';
import { useDeudores } from '@/hooks/use-deudores';
import { corto } from '@/components/plataforma/formato';
import { cn } from '@/lib/utils';
import { InstallAppMenuItem } from './install-app-menu-item';
import { HojaDeRama, Rama as RamaMenu } from './branched-menu';
import DesktopBranchedMenu, { type BranchedMenuItem } from './desktop-branched-menu';
import { ParkingMark } from '@/components/brand/logo';
import { ACCESS_SELECTION_ROUTE } from '@/lib/access-scope';

type RamaId = 'operacion' | 'clientes' | 'admin';

// Las mismas secciones que el sidebar de administración, para que el menú no quede atrás
// cuando ahí se agregue una.
const SECCIONES_CLIENTES = [
  { label: 'Propietarios', url: '/owners' },
  { label: 'Inquilinos', url: '/renters' },
  { label: 'Particulares', url: '/privates' },
];


export type UserNav = {
  name: string;
  email: string;
  avatar: string;
  role: User['role'];
};

// Los avisos sin leer los trae quien arma la barra (una sola consulta para la pestaña Avisos y
// para el contador del botón de la cuenta).
export function OperationalNavUser({
  userNav,
  notas,
}: {
  userNav: UserNav;
  notas: Pick<ReturnType<typeof useNotifications>, 'unreadIds' | 'loaded'>;
}) {
  const [openBoxDialog, setOpenBoxDialog] = useState(false);
  // En una playa gratuita no hay planilla de caja, gastos e ingresos, tarifas ni inquilinos.
  // Solo cocheras mensuales: sin Entradas y salidas.
  const { inquilinosEnabled, cobroHabilitado, ticketsHabilitados = true } = useTenant();
  const SECCIONES_ADMIN = seccionesAdmin(cobroHabilitado, userNav.role === 'SUPER_ADMIN', false, ticketsHabilitados);
  const [openPaymentsDialog, setOpenPaymentsDialog] = useState(false);
  const unreadCount = notas.unreadIds.length;
  const hasNewNoteAlert = unreadCount > 0;
  const counter = unreadCount > 99 ? '99+' : String(unreadCount);
  const alertLabel = `Tenés ${unreadCount} ${unreadCount === 1 ? 'aviso' : 'avisos'} para revisar`;
  // Aparte de los avisos y en rojo: deudas de inquilinos que esta persona todavía no vio (solo
  // administración). Abrir Avisos → Inquilinos las da por vistas y el número desaparece.
  const deudores = useDeudores();
  const nuevas = deudores?.nuevos ?? 0;
  const hayDeudores = nuevas > 0;
  const contadorDeudores = nuevas > 99 ? '99+' : String(nuevas);
  const deudoresLabel = hayDeudores ? `${nuevas} ${nuevas === 1 ? 'deuda nueva' : 'deudas nuevas'} de inquilinos` : '';
  const [isOpen, setIsOpen] = useState(false);
  const pathname = usePathname();
  const esAdmin = userNav.role === 'ADMIN' || userNav.role === 'SUPER_ADMIN';

  // Se abre una rama por vez. Con Administración desplegada son siete hijos: las tres ramas
  // abiertas a la vez pasarían de alto la pantalla en un monitor chico.
  const [rama, setRama] = useState<RamaId | null>(null);
  const alternarRama = (id: RamaId) => setRama((actual) => (actual === id ? null : id));

  // El operador carga gastos e ingresos desde Operación: abre el diálogo encima de donde está.
  // El administrador los tiene en Administración, con su pantalla.
  const gastosOperador = !esAdmin && cobroHabilitado;
  const abrirGastos = () => { setIsOpen(false); setOpenPaymentsDialog(true); };

  useEffect(() => {
    setIsOpen(false);
  }, [pathname]);

  // Al abrir el menú, se despliega la rama donde estás parado: el menú muestra dónde estás en
  // vez de obligarte a buscarlo.
  useEffect(() => {
    if (!isOpen) return;
    if (pathname === '/notes') setRama(hasNewNoteAlert ? null : 'operacion');
    else if (pathname.startsWith('/renters')) setRama('operacion');
    else if (pathname.startsWith('/admin')) setRama('admin');
    else if (SECCIONES_CLIENTES.some((s) => pathname.startsWith(s.url))) setRama('clientes');
    else setRama('operacion');
  }, [isOpen, pathname, hasNewNoteAlert]);

  const desktopItems: BranchedMenuItem[] = [
    {
      label: 'Operación',
      children: [
        // El mismo nombre que el título de la pantalla: «Tickets» no aparecía en ningún otro lado.
        ...(ticketsHabilitados ? [{ value: '/tickets', label: 'Entradas y salidas', icon: <TicketIcon /> }] : []),
        ...(inquilinosEnabled ? [{ value: '/renters', label: 'Inquilinos', icon: <Users /> }] : []),
        ...(gastosOperador ? [{ label: 'Gastos e ingresos', icon: <Banknote />, accion: abrirGastos }] : []),
        ...(!hasNewNoteAlert ? [{ value: '/notes', label: 'Avisos', icon: <Bell /> }] : []),
      ],
    },
    ...(esAdmin ? [{ label: 'Administración', children: SECCIONES_ADMIN.map(section => ({ value: section.url, label: section.label })) }] : []),
  ];
  const desktopActive = desktopItems.flatMap(section => section.children ?? []).find(item =>
    pathname === item.value || pathname.startsWith(item.value + '/')
  )?.value ?? pathname;
  const desktopSection = desktopItems.findIndex(section => section.children?.some(item => item.value === desktopActive));

  // Sin foto, una personita del color de su rol (amarillo administrador, naranja operador).
  const rol = estiloRol(userNav.role);

  return (
    <>
      {/* modal={false}: no bloquea el scroll de la página. Con el bloqueo (y html:has(body[data-scroll-locked]) en globals.css) el menú no abría bien con la página desplazada. */}
      <DropdownMenu modal={false} open={isOpen} onOpenChange={setIsOpen}>
        <DropdownMenuTrigger asChild>
          {/* En la barra: avatar, nombre y rol (en el celular, solo el avatar). */}
          <button
            aria-label={`Tu cuenta y el menú: ${userNav.name.trim() || 'Usuario'}${hasNewNoteAlert ? `. ${alertLabel}` : ''}${hayDeudores ? `. ${deudoresLabel}` : ''}`}
            className={cn(
              'group flex h-11 shrink-0 items-center gap-2.5 rounded-[14px] p-1 text-left text-sm transition-colors duration-200 lg:pr-3',
              'hover:bg-white/[0.05]',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gm-yellow',
              isOpen && 'bg-white/[0.07]',
            )}
          >
            <span className="relative shrink-0">
              <Avatar className="size-9 rounded-xl">
                <AvatarImage src={userNav.avatar} alt="" />
                <AvatarFallback className={cn('rounded-xl', rol.fondo)}>
                  <rol.Icono className="size-5" strokeWidth={2.2} aria-hidden />
                </AvatarFallback>
              </Avatar>
              {/* Dos números que no se confunden: arriba, en amarillo, los avisos para revisar; abajo,
                  en rojo, los inquilinos con deuda vencida. */}
              {hasNewNoteAlert && (
                <span aria-hidden className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-gm-yellow px-1 text-[11px] font-bold leading-none text-gm-ink ring-[3px] ring-gm-hondo">{counter}</span>
              )}
              {hayDeudores && (
                <span aria-hidden className="absolute -bottom-1.5 -right-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#C93630] px-1 text-[11px] font-bold leading-none text-white ring-[3px] ring-gm-hondo">{contadorDeudores}</span>
              )}
            </span>

            <span className="hidden min-w-0 flex-col leading-tight lg:flex">
              <span className="max-w-[150px] truncate text-[14px] font-semibold text-foreground">
                {userNav.name.trim() || 'Usuario'}
              </span>
              <span className="text-[12px] text-muted-foreground">
                {userNav.role === 'SUPER_ADMIN' ? 'Super admin' : esAdmin ? 'Administrador' : 'Operador'}
              </span>
            </span>
            <ChevronDown className={cn('hidden size-4 shrink-0 text-muted-foreground transition-transform duration-200 lg:block', isOpen && 'rotate-180')} aria-hidden />
          </button>
        </DropdownMenuTrigger>

        <DropdownMenuContent
          align="end"
          sideOffset={8}
          // El mismo negro de la barra flotante: el menú se lee como parte de ella.
          className="max-h-[calc(100dvh-110px)] w-[min(304px,calc(100vw-24px))] overflow-y-auto rounded-2xl border border-white/[0.07] bg-gm-hondo/95 p-1.5 shadow-[0_24px_60px_-20px_rgba(0,0,0,0.9),inset_0_1px_0_rgba(255,255,255,0.03)] backdrop-blur-xl lg:w-[260px] lg:max-w-[calc(100vw-24px)] lg:p-2"
        >
          {/* User info header */}
          <div className="mb-1 flex items-center gap-2.5 rounded-lg bg-white/[0.04] px-2.5 py-2 lg:mb-0.5 lg:px-2 lg:py-1.5">
            <Avatar className="h-7 w-7 rounded-lg">
              <AvatarImage src={userNav.avatar} alt="" />
              <AvatarFallback className={cn('rounded-lg', rol.fondo)}>
                <rol.Icono className="size-4" strokeWidth={2.2} aria-hidden />
              </AvatarFallback>
            </Avatar>
            <div className="flex flex-1 flex-col min-w-0">
              <span className="text-[13px] font-medium text-foreground truncate leading-tight">
                {userNav.name.trim() || 'Usuario'}
              </span>
              <span className="text-[11px] text-muted-foreground truncate leading-tight">
                {userNav.email}
              </span>
            </div>
            <span className="text-[11px] font-bold uppercase tracking-[0.06em] text-gm-yellow">
              {userNav.role === 'SUPER_ADMIN' ? 'Super' : esAdmin ? 'Admin' : 'Op.'}
            </span>
          </div>

          {hasNewNoteAlert && <DropdownMenuItem asChild onSelect={() => setIsOpen(false)} className={cn(
            'mb-2 mt-2 min-h-12 cursor-pointer gap-3 rounded-xl border px-3 py-2 text-foreground focus:bg-gm-yellow/15',
            'border-gm-yellow/35 bg-gm-yellow/[0.08]',
            pathname === '/notes' && 'border-gm-yellow/40',
          )}>
            <Link href="/notes" aria-current={pathname === '/notes' ? 'page' : undefined} aria-label={`Avisos. ${alertLabel}`}>
              <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-gm-yellow/15 text-gm-yellow"><Bell className="size-4" aria-hidden /></span>
              <span className="min-w-0 flex-1 text-[14px] font-semibold">Avisos</span>
              <span aria-hidden className="shrink-0 rounded-md bg-gm-yellow px-2 py-1 text-[11px] font-bold leading-none text-gm-ink">{counter} para revisar</span>
            </Link>
          </DropdownMenuItem>}

          {/* Debajo de Avisos y en rojo: lleva a Avisos → Inquilinos, que las da por vistas. */}
          {hayDeudores && deudores && <DropdownMenuItem asChild onSelect={() => setIsOpen(false)} className={cn(
            'mb-2 min-h-12 cursor-pointer gap-3 rounded-xl border border-[#C93630]/45 bg-[#C93630]/[0.1] px-3 py-2 text-foreground focus:bg-[#C93630]/20',
            !hasNewNoteAlert && 'mt-2',
          )}>
            <Link href="/notes?tab=inquilinos" aria-label={`Deudas. ${deudoresLabel}: ${corto(deudores.total)} vencido en total${deudores.masDe60 ? `, ${deudores.masDe60} hace más de 60 días` : ''}`}>
              <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-[#C93630]/20 text-[#F0716B]"><TriangleAlert className="size-4" aria-hidden /></span>
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-semibold leading-tight">Deudas</span>
                <span className="block truncate text-[11px] text-muted-foreground">{corto(deudores.total)} vencido</span>
              </span>
              <span aria-hidden className="shrink-0 rounded-md bg-[#C93630] px-2 py-1 text-[11px] font-bold leading-none text-white">{contadorDeudores} {nuevas === 1 ? 'nueva' : 'nuevas'}</span>
            </Link>
          </DropdownMenuItem>}

          <div className="hidden w-full lg:block">
            <DesktopBranchedMenu
              key={hasNewNoteAlert ? 'pending-notes' : 'no-pending-notes'}
              items={desktopItems}
              defaultOpen={pathname === '/notes' && hasNewNoteAlert ? -1 : desktopSection >= 0 ? desktopSection : 0}
              defaultActive={desktopActive}
              onSelect={() => {
                setIsOpen(false);
              }}
            />
          </div>
          <div className="lg:hidden">
          <RamaMenu
            label="Operación"
            abierta={rama === 'operacion'}
            activa={pathname === '/tickets' || pathname.startsWith('/renters') || (!hasNewNoteAlert && pathname === '/notes')}
            onAlternar={() => alternarRama('operacion')}
          >
            {ticketsHabilitados && (
              <Link href="/tickets">
                <HojaDeRama activa={pathname === '/tickets'}>
                  <TicketIcon className="size-3.5" />
                  Tickets
                </HojaDeRama>
              </Link>
            )}

            {/* Sección opcional: la prende el super admin en cada playa. */}
            {inquilinosEnabled && (
              <Link href="/renters">
                <HojaDeRama activa={pathname.startsWith('/renters')}>
                  <Users className="size-3.5" />
                  Inquilinos
                </HojaDeRama>
              </Link>
            )}

            {gastosOperador && (
              <HojaDeRama onSelect={abrirGastos}>
                <Banknote className="size-3.5" />
                Gastos e ingresos
              </HojaDeRama>
            )}

            {!hasNewNoteAlert && (
              <Link href="/notes">
                <HojaDeRama activa={pathname === '/notes'}>
                  <Bell className="size-3.5" />
                  Avisos
                </HojaDeRama>
              </Link>
            )}
          </RamaMenu>

          {/* Clientes y Administración son de encargado: el operador no las ve */}
          {/* {esAdmin && (
            <RamaMenu
              label="Clientes"
              abierta={rama === 'clientes'}
              onAlternar={() => alternarRama('clientes')}
            >
              {SECCIONES_CLIENTES.map((seccion) => (
                <Link key={seccion.url} href={seccion.items?.[0]?.url ?? seccion.url}>
                  <HojaDeRama activa={pathname === seccion.url || pathname.startsWith(seccion.url + '/')}>
                    {seccion.label}
                  </HojaDeRama>
                </Link>
              ))}
            </RamaMenu>
          )} */}

          {esAdmin && (
            <RamaMenu
              label="Administración"
              abierta={rama === 'admin'}
              activa={pathname.startsWith('/admin')}
              onAlternar={() => alternarRama('admin')}
            >
              {SECCIONES_ADMIN.map((seccion) => (
                <Link key={seccion.url} href={seccion.items?.[0]?.url ?? seccion.url}>
                  <HojaDeRama activa={pathname === seccion.url || pathname.startsWith(seccion.url + '/')}>
                    {seccion.label}
                  </HojaDeRama>
                </Link>
              ))}
            </RamaMenu>
          )}

          </div>

          <DropdownMenuSeparator className="bg-border/40 -mx-1.5 my-1 lg:my-0.5" />

          {/* Hojas sueltas, sin codo: son acciones, no destinos. Las ramas llevan a una
              pantalla; esto abre algo encima de donde ya estás, así que colgarlo de un codo
              haría que el árbol mienta sobre lo que es. */}
          {cobroHabilitado && <DropdownMenuItem
            onClick={() => setOpenBoxDialog(true)}
            className="desktop-user-action min-h-11 cursor-pointer gap-3 rounded-lg px-3 py-2 text-sm text-foreground transition-colors duration-150 hover:bg-white/[0.08] focus:bg-white/[0.08] lg:min-h-[38px] lg:gap-2.5 lg:px-2.5 lg:py-1.5 lg:text-[13px]"
          >
            <Box className="size-3.5 text-muted-foreground" />
            Planilla de caja
          </DropdownMenuItem>}

          {cobroHabilitado && <DropdownMenuItem asChild className="desktop-user-action min-h-11 cursor-pointer gap-3 rounded-lg px-3 py-2 text-sm text-foreground transition-colors duration-150 hover:bg-white/[0.08] focus:bg-white/[0.08] lg:min-h-[38px] lg:gap-2.5 lg:px-2.5 lg:py-1.5 lg:text-[13px]">
            <a href="https://estacionamiento-demo-landing.vercel.app/aprender" target="_blank" rel="noopener noreferrer" aria-label="Centro de aprendizaje (se abre en una pestaña nueva)">
              <ParkingMark size="sm" className="size-3.5 shrink-0" />
              Centro de aprendizaje
            </a>
          </DropdownMenuItem>}

          <InstallAppMenuItem />

          <DropdownMenuSeparator className="bg-border/40 -mx-1.5 my-1" />

          {/* Logout */}
          {userNav.role === 'SUPER_ADMIN' && <DropdownMenuItem asChild className="min-h-11 cursor-pointer gap-3 rounded-lg px-3 py-2 text-sm lg:min-h-[38px] lg:text-[13px]">
            <a href={ACCESS_SELECTION_ROUTE}>
              <MapPin className="size-3.5 text-muted-foreground" />
              Cambiar de playa
            </a>
          </DropdownMenuItem>}
          <DropdownMenuItem
            onClick={() => signOut()}
            className="desktop-user-action desktop-user-action--danger min-h-11 cursor-pointer gap-3 rounded-lg px-3 py-2 text-sm text-gm-peligro transition-colors duration-150 hover:bg-destructive/15 focus:bg-destructive/15 lg:min-h-[38px] lg:gap-2.5 lg:px-2.5 lg:py-1.5 lg:text-[13px]"
          >
            <LogOut className="size-3.5" />
            Cerrar sesión
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <BoxListDialog open={openBoxDialog} setOpen={setOpenBoxDialog} />
      {!esAdmin && <CreateOtherPaymentDialog open={openPaymentsDialog} onOpenChange={setOpenPaymentsDialog} />}
    </>
  );
}

// El menú de plataforma no monta avisos, caja ni suscripciones operativas. Se arma igual que el
// del operador (avatar, nombre, rol) para que la barra no cambie de forma según quién entra.
function PlatformNavUser({
  userNav,
}: {
  userNav: { name: string; email: string; avatar: string; role: User['role'] };
}) {
  const [isOpen, setIsOpen] = useState(false);
  const pathname = usePathname();
  useEffect(() => {
    setIsOpen(false);
  }, [pathname]);

  const nombre = userNav.name.trim() || 'Mi cuenta';
  const rol = estiloRol('SUPER_ADMIN');
  const item =
    'cursor-pointer gap-2.5 rounded-lg px-2.5 py-2 text-[13px] text-foreground transition-colors duration-150 hover:bg-white/[0.08] focus:bg-white/[0.08]';

  return (
    // Sin bloquear el scroll de la página: ver el menú de la barra de una playa.
    <DropdownMenu modal={false} open={isOpen} onOpenChange={setIsOpen}>
      <DropdownMenuTrigger asChild>
        {/* El mismo botón de cuenta que en la barra de una playa. */}
        <button
          aria-label={`Tu cuenta: ${nombre}`}
          className={cn(
            'group flex h-11 shrink-0 items-center gap-2.5 rounded-[14px] p-1 text-left text-sm transition-colors duration-200 lg:pr-3',
            'hover:bg-white/[0.05]',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gm-yellow',
            isOpen && 'bg-white/[0.07]',
          )}
        >
          <Avatar className="size-9 rounded-xl">
            <AvatarImage src={userNav.avatar} alt="" />
            <AvatarFallback className={cn('rounded-xl', rol.fondo)}>
              <rol.Icono className="size-5" strokeWidth={2.2} aria-hidden />
            </AvatarFallback>
          </Avatar>
          <span className="hidden min-w-0 flex-col leading-tight lg:flex">
            <span className="max-w-[150px] truncate text-[14px] font-semibold text-foreground">{nombre}</span>
            <span className="text-[12px] text-muted-foreground">Super admin</span>
          </span>
          <ChevronDown className={cn('hidden size-4 shrink-0 text-muted-foreground transition-transform duration-200 lg:block', isOpen && 'rotate-180')} aria-hidden />
        </button>
      </DropdownMenuTrigger>

      <DropdownMenuContent
        align="end"
        sideOffset={8}
        className="w-[min(260px,calc(100vw-24px))] rounded-2xl border border-white/[0.07] bg-gm-hondo/95 p-1.5 shadow-[0_24px_60px_-20px_rgba(0,0,0,0.9),inset_0_1px_0_rgba(255,255,255,0.03)] backdrop-blur-xl lg:p-2"
      >
        <div className="mb-1 flex items-center gap-2.5 rounded-lg bg-white/[0.04] px-2.5 py-2">
          <Avatar className="h-7 w-7 rounded-lg">
            <AvatarImage src={userNav.avatar} alt="" />
            <AvatarFallback className={cn('rounded-lg', rol.fondo)}>
              <rol.Icono className="size-4" strokeWidth={2.2} aria-hidden />
            </AvatarFallback>
          </Avatar>
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-[13px] font-medium leading-tight text-foreground">{nombre}</span>
            <span className="truncate text-[11px] leading-tight text-muted-foreground">{userNav.email}</span>
          </div>
          <span className="text-[11px] font-bold uppercase tracking-[0.06em] text-gm-yellow">Super</span>
        </div>

        <DropdownMenuItem asChild className={item}>
          <Link href="/admin/metricas">
            <LayoutDashboard className="size-3.5 text-muted-foreground" />
            Métricas de la plataforma
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild className={item}>
          <Link href="/admin/empresas">
            <Building2 className="size-3.5 text-muted-foreground" />
            Empresas, playas y usuarios
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild className={item}>
          <Link href="/admin/empresas?nueva=1">
            <Plus className="size-3.5 text-muted-foreground" />
            Nueva empresa
          </Link>
        </DropdownMenuItem>

        <DropdownMenuSeparator className="-mx-1.5 my-1 bg-border/40" />

        <DropdownMenuItem asChild className={item}>
          <a href={ACCESS_SELECTION_ROUTE}>
            <MapPin className="size-3.5 text-muted-foreground" />
            Cambiar de playa
          </a>
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={() => signOut()}
          className="cursor-pointer gap-2.5 rounded-lg px-2.5 py-2 text-[13px] text-gm-peligro transition-colors duration-150 hover:bg-destructive/15 focus:bg-destructive/15"
        >
          <LogOut className="size-3.5" />
          Cerrar sesión
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function OperationalNavUserConAvisos(props: { userNav: UserNav }) {
  const notas = useNotifications();
  return <OperationalNavUser {...props} notas={notas} />;
}

export function NavUser(props: { userNav: UserNav }) {
  const { playaId } = useTenant();
  if (props.userNav.role !== 'SUPER_ADMIN' || playaId) return <OperationalNavUserConAvisos {...props} />;
  return <PlatformNavUser {...props} />;
}
