/**
 * Requerimientos del recuperatorio (RPP final).
 *  1. Propuestas de películas: una a la vez por cliente (título, descripción y explicación);
 *     el admin las acepta o rechaza; al aceptar, va a crear la película con esos datos.
 *  2. Roles configurables: roles que dan acceso a ciertas partes del admin (ej: solo reportes).
 *  3. Lista de espera para funciones agotadas: aviso al primero, 15 minutos para comprar,
 *     posición visible en el perfil, conteo por función en el admin.
 *  4. Cancelación de funciones por el cine: todo a crédito (con candy), butacas liberadas,
 *     notificación, oferta de reubicarse; de forma atómica.
 */
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, ActivatedRouteSnapshot, Router, RouterStateSnapshot, UrlTree } from '@angular/router';
import { PropuestasService } from '../servicios/propuestas';
import { RolesAdminService, SECCIONES_ADMIN } from '../servicios/roles-admin';
import { ListaEsperaService } from '../servicios/lista-espera';
import { NotificacionesService } from '../servicios/notificaciones';
import { FuncionesService } from '../servicios/funciones';
import { Funcion } from '../models/funcion';
import { Pelicula } from '../models/pelicula';
import { AdministrarPropuestasComponent } from '../componentes/admin/administrar-propuestas/administrar-propuestas';
import { CarteleraComponent } from '../componentes/pelicula/cartelera/cartelera';
import { MapaSalaComponent } from '../componentes/sala/mapa-sala/mapa-sala';
import { AdministrarFunciones } from '../componentes/admin/administrar-funciones/administrar-funciones';
import { DialogoConfirmacion } from '../componentes/compartidos/dialogo-confirmacion/dialogo-confirmacion';
import { ConfirmacionService } from '../servicios/confirmacion';
import { adminAccessGuard, adminSectionGuard } from '../guards/admin-access-guard';
import { configurarTestBed, diaRelativo, loguear, SupabaseFake, usuarioDePrueba, vaciarPromesas } from '../../testing/supabase-fake';

const rutaVacia = { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: new Map(), queryParams: {} } } };

function ejecutarGuard(guard: typeof adminSectionGuard, url: string, data: Record<string, any> = {}) {
  const route = { data } as unknown as ActivatedRouteSnapshot;
  return TestBed.runInInjectionContext(() => guard(route, { url } as RouterStateSnapshot)) as Promise<boolean | UrlTree>;
}

const serializar = (r: boolean | UrlTree) => (typeof r === 'boolean' ? r : TestBed.inject(Router).serializeUrl(r));

describe('Recuperatorio', () => {
  let fake: SupabaseFake;

  beforeEach(() => {
    fake = configurarTestBed([rutaVacia]);
  });

  describe('1. Propuestas de películas', () => {
    const datos = { titulo: '  Interstellar ', descripcion: 'Viaje espacial', explicacion: 'Porque es un clásico' };

    it('el cliente propone una película con título, descripción y explicación', async () => {
      const p = await TestBed.inject(PropuestasService).crearPropuesta(datos, usuarioDePrueba());
      expect(p).toMatchObject({ titulo: 'Interstellar', descripcion: 'Viaje espacial', explicacion: 'Porque es un clásico', estado: 'pendiente' });
      expect(fake.tabla('propuestas_peliculas')).toHaveLength(1);
    });

    it('solo puede tener una propuesta pendiente a la vez', async () => {
      const servicio = TestBed.inject(PropuestasService);
      await servicio.crearPropuesta(datos, usuarioDePrueba());
      await expect(servicio.crearPropuesta({ ...datos, titulo: 'Otra' }, usuarioDePrueba())).rejects.toThrow(/pendiente/);
      expect(fake.tabla('propuestas_peliculas')).toHaveLength(1);
    });

    it('cuando el admin la resuelve, el cliente puede proponer otra', async () => {
      const servicio = TestBed.inject(PropuestasService);
      const p = await servicio.crearPropuesta(datos, usuarioDePrueba());
      await servicio.actualizarEstado(p.id, 'rechazada');
      await expect(servicio.crearPropuesta({ ...datos, titulo: 'Otra' }, usuarioDePrueba())).resolves.toBeTruthy();
    });

    it('otro cliente puede proponer aunque el primero tenga una pendiente', async () => {
      const servicio = TestBed.inject(PropuestasService);
      await servicio.crearPropuesta(datos, usuarioDePrueba());
      await expect(servicio.crearPropuesta(datos, usuarioDePrueba({ id: 'u-2' }))).resolves.toBeTruthy();
    });

    it('el admin ve todas las propuestas', async () => {
      const servicio = TestBed.inject(PropuestasService);
      await servicio.crearPropuesta(datos, usuarioDePrueba());
      await servicio.crearPropuesta({ ...datos, titulo: 'Up' }, usuarioDePrueba({ id: 'u-2' }));
      const admin = TestBed.runInInjectionContext(() => new AdministrarPropuestasComponent());
      await admin.cargarPropuestas();
      expect(admin.propuestas()).toHaveLength(2);
      expect(admin.cantidadPendientes()).toBe(2);
    });

    it('al aceptar, la marca aceptada y abre "crear película" con los datos enviados', async () => {
      const p = await TestBed.inject(PropuestasService).crearPropuesta(datos, usuarioDePrueba());
      const navegar = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      const admin = TestBed.runInInjectionContext(() => new AdministrarPropuestasComponent());
      await admin.cargarPropuestas();
      await admin.aceptarPropuesta(admin.propuestas()[0]);

      expect(fake.tabla('propuestas_peliculas')[0]['estado']).toBe('aceptada');
      expect(navegar).toHaveBeenCalledWith(['/admin/peliculas'], {
        queryParams: expect.objectContaining({ titulo: 'Interstellar', sinopsis: 'Viaje espacial', propuestaId: p.id }),
      });
    });

    it('al rechazar, queda rechazada', async () => {
      await TestBed.inject(PropuestasService).crearPropuesta(datos, usuarioDePrueba());
      vi.spyOn(TestBed.inject(ConfirmacionService), 'preguntar').mockResolvedValue(true);
      const admin = TestBed.runInInjectionContext(() => new AdministrarPropuestasComponent());
      await admin.cargarPropuestas();
      await admin.rechazarPropuesta(admin.propuestas()[0]);
      expect(fake.tabla('propuestas_peliculas')[0]['estado']).toBe('rechazada');
      await vaciarPromesas();
      expect(fake.tabla('auditoria').some((a) => a['accion'] === 'propuesta_pelicula_rechazada')).toBe(true);
    });
  });

  describe('2. Roles configurables', () => {
    beforeEach(() => {
      fake.rpcs['obtener_secciones_admin_usuario'] = () => ['facturacion', 'graficos'];
    });

    it('el admin crea un rol eligiendo a qué secciones entra', async () => {
      await loguear({ rol: 'admin' });
      fake.rpcs['admin_guardar_rol'] = () => null;
      await TestBed.inject(RolesAdminService).guardarRol({ nombre: ' Solo reportes ', secciones: ['facturacion'] });
      expect(fake.llamadas('admin_guardar_rol')[0].args).toEqual({ p_rol_id: null, p_nombre: 'Solo reportes', p_secciones: ['facturacion'] });
      await vaciarPromesas();
      expect(fake.tabla('auditoria').find((a) => a['accion'] === 'rol_creado')?.['detalle']).toMatch(/Facturación y reportes/);
    });

    it('el admin le asigna el rol a un usuario', async () => {
      await loguear({ rol: 'admin' });
      fake.rpcs['admin_asignar_rol_usuario'] = () => null;
      await TestBed.inject(RolesAdminService).asignarRol(
        { id: 'u-9', email: 'conta@cine.com', nombre: 'Conta', apellido: 'Ble', rol: 'cliente', rolPersonalizadoId: null, rolPersonalizadoNombre: null },
        { id: 'rol-1', nombre: 'Solo reportes', secciones: ['facturacion'], activo: true }
      );
      expect(fake.llamadas('admin_asignar_rol_usuario')[0].args).toEqual({ p_usuario_id: 'u-9', p_rol_id: 'rol-1' });
    });

    it('un usuario con el rol "solo reportes" entra al panel y a reportes', async () => {
      await loguear({ rol: 'cliente' });
      expect(await ejecutarGuard(adminAccessGuard, '/admin')).toBe(true);
      expect(await ejecutarGuard(adminSectionGuard, '/admin/facturacion', { adminSection: 'facturacion' })).toBe(true);
    });

    it('ese mismo usuario no entra a otras secciones: lo manda a la primera que tiene', async () => {
      await loguear({ rol: 'cliente' });
      const r = await ejecutarGuard(adminSectionGuard, '/admin/peliculas', { adminSection: 'peliculas' });
      expect(serializar(r)).toBe('/admin/facturacion');
    });

    it('las pantallas de roles y puntos son solo del admin principal', async () => {
      await loguear({ rol: 'cliente' });
      const r = await ejecutarGuard(adminSectionGuard, '/admin/roles', { adminOnly: true });
      expect(serializar(r)).toBe('/admin/facturacion');
    });

    it('el admin principal entra a todo', async () => {
      await loguear({ rol: 'admin' });
      const roles = TestBed.inject(RolesAdminService);
      for (const seccion of SECCIONES_ADMIN) expect(await roles.puedeAcceder(seccion.id)).toBe(true);
      expect(await ejecutarGuard(adminSectionGuard, '/admin/roles', { adminOnly: true })).toBe(true);
    });

    it('un cliente sin rol no entra al panel', async () => {
      fake.rpcs['obtener_secciones_admin_usuario'] = () => [];
      await loguear({ rol: 'cliente' });
      expect(serializar(await ejecutarGuard(adminAccessGuard, '/admin'))).toBe('/home');
    });
  });

  describe('3. Lista de espera', () => {
    it('un usuario registrado se anota en la lista de una función agotada', async () => {
      fake.rpcs['unirse_lista_espera'] = () => ({ id: 'le-1', estado: 'espera', posicion: 3 });
      const r = await TestBed.inject(ListaEsperaService).unirse('f1');
      expect(r).toEqual({ id: 'le-1', estado: 'espera', posicion: 3, asientoId: undefined, ofertaHasta: undefined });
      expect(fake.llamadas('unirse_lista_espera')[0].args).toEqual({ p_funcion_id: 'f1' });
    });

    it('el perfil muestra en qué listas está y en qué posición', async () => {
      fake.rpcs['obtener_mis_listas_espera'] = () => [
        { id: 'le-1', funcion_id: 'f1', pelicula_titulo: 'Matrix', sala_nombre: 'Sala 1', estado: 'espera', posicion: 2 },
        { id: 'le-2', funcion_id: 'f2', pelicula_titulo: 'Up', estado: 'ofrecida', posicion: 1, asiento_id: 'C-4', oferta_hasta: '2030-01-01T18:15:00Z' },
      ];
      const listas = await TestBed.inject(ListaEsperaService).obtenerMisListas();
      expect(listas[0]).toMatchObject({ peliculaTitulo: 'Matrix', estado: 'espera', posicion: 2 });
      expect(listas[1]).toMatchObject({ estado: 'ofrecida', asientoId: 'C-4', ofertaHasta: '2030-01-01T18:15:00Z' });
    });

    it('el admin ve cuánta gente espera en cada función', async () => {
      fake.rpcs['obtener_conteos_lista_espera'] = () => [{ funcion_id: 'f1', cantidad: 4 }, { funcion_id: 'f2', cantidad: 1 }];
      expect(await TestBed.inject(ListaEsperaService).obtenerConteos()).toEqual({ f1: 4, f2: 1 });
    });

    it('el usuario puede salir de la lista', async () => {
      fake.rpcs['salir_lista_espera'] = () => true;
      await expect(TestBed.inject(ListaEsperaService).salir('le-1')).resolves.toBeUndefined();
      fake.rpcs['salir_lista_espera'] = () => false;
      await expect(TestBed.inject(ListaEsperaService).salir('le-1')).rejects.toThrow(/ya no está activa/);
    });

    it('al entrar a la sala con una oferta, la butaca queda reservada para esa sesión', async () => {
      fake.rpcs['tomar_oferta_lista_espera'] = () => 'C-4';
      expect(await TestBed.inject(ListaEsperaService).tomarOferta('f1', 'ses', 'tok')).toBe('C-4');
      expect(fake.llamadas('tomar_oferta_lista_espera')[0].args).toEqual({ p_funcion_id: 'f1', p_session_id: 'ses', p_session_token: 'tok' });
    });

    it('el aviso de la oferta llega en tiempo real por las notificaciones del usuario', () => {
      let avisos = 0;
      TestBed.inject(NotificacionesService).suscribirCambios('u-1', () => avisos++);
      fake.canales.at(-1)!.callbacks[0]({ eventType: 'INSERT', new: { tipo: 'lista_espera' } });
      expect(avisos).toBe(1);
    });

    it('pasados 15 minutos la oferta vence y deja de mostrarse', async () => {
      const ahora = Date.now();
      fake.tabla('notificaciones').push(
        { id: 'vieja', usuario_id: 'u-1', tipo: 'lista_espera', leida: false, creado_en: new Date(ahora - 16 * 60_000).toISOString(), metadata: {} },
        { id: 'nueva', usuario_id: 'u-1', tipo: 'lista_espera', leida: false, creado_en: new Date(ahora - 5 * 60_000).toISOString(), metadata: {} },
        { id: 'info', usuario_id: 'u-1', tipo: 'info', leida: false, creado_en: new Date(ahora - 60 * 60_000).toISOString(), metadata: {} }
      );
      const lista = await TestBed.inject(NotificacionesService).obtenerMisNotificaciones('u-1');
      expect(lista.map((n) => n.id).sort()).toEqual(['info', 'nueva']);
      await vaciarPromesas();
      expect(fake.tabla('notificaciones').find((n) => n['id'] === 'vieja')?.['leida']).toBe(true);
    });

    it('la vigencia usa oferta_hasta cuando viene del servidor', async () => {
      fake.tabla('notificaciones').push({
        id: 'n', usuario_id: 'u-1', tipo: 'lista_espera', leida: false, creado_en: new Date().toISOString(),
        metadata: { oferta_hasta: new Date(Date.now() - 1000).toISOString() },
      });
      expect(await TestBed.inject(NotificacionesService).obtenerMisNotificaciones('u-1')).toHaveLength(0);
    });

    // El aviso es in-app/Realtime. Una notificación push con la app cerrada requiere VAPID y un
    // servicio de envío (README). El pase al siguiente de la fila lo hace el SQL de Supabase.
    it.todo('notificación push del navegador con la app cerrada (NO IMPLEMENTADO: requiere VAPID)');

    describe('con la venta todavía cerrada (más de 7 días antes del estreno)', () => {
      const peliculaFutura: Pelicula = {
        id: 'p1', titulo: 'Estreno', sinopsis: '', duracion: 100, generos: [], restriccionEdad: 0, puntajeCompra: 0,
        fechaEstreno: diaRelativo(20), activa: true, enCartelera: true, boletosVendidos: 0,
      };
      const funcion: Funcion = { id: 'f1', peliculaId: 'p1', salaId: 's1', inicio: `${diaRelativo(20)}T18:00:00`, precio: 5000, estado: 'programada' };

      it('desde la cartelera, quien tiene la oferta puede ir a comprar', () => {
        const navegar = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
        const cartelera = TestBed.runInInjectionContext(() => new CarteleraComponent());
        cartelera.peliculaSeleccionada.set(peliculaFutura);
        cartelera.entradasListaEspera.set({
          f1: { id: 'le', funcionId: 'f1', peliculaId: 'p1', peliculaTitulo: '', salaNombre: '', inicio: '', estado: 'ofrecida', posicion: 1, creadaEn: '' },
        });
        cartelera.irASala(funcion);
        expect(navegar).toHaveBeenCalledWith(['/sala'], { queryParams: { funcionId: 'f1', salaId: 's1' } });
      });

      it('sin oferta, la cartelera no deja comprar', () => {
        const navegar = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
        const cartelera = TestBed.runInInjectionContext(() => new CarteleraComponent());
        cartelera.peliculaSeleccionada.set(peliculaFutura);
        cartelera.irASala(funcion);
        expect(navegar).not.toHaveBeenCalled();
      });

      function prepararSala() {
        fake.tabla('peliculas').push({ id: 'p1', titulo: 'Estreno', duracion: 100, fecha_estreno: diaRelativo(20), restriccion_edad: 0, activa: true });
        fake.tabla('salas').push({ id: 's1', nombre: 'Sala 1', formato: '2D', activa: true });
        fake.tabla('funciones').push({ id: 'f1', pelicula_id: 'p1', sala_id: 's1', inicio: `${diaRelativo(20)}T18:00:00`, precio: 5000, estado: 'programada' });
      }

      it('en la sala, la butaca ofrecida se toma y sigue al candy', async () => {
        prepararSala();
        await loguear();
        fake.rpcs['tomar_oferta_lista_espera'] = () => 'C-4';
        const navegar = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
        const sala = TestBed.runInInjectionContext(() => new MapaSalaComponent());
        await sala['cargarFuncionCompra']('f1');
        expect(sala.errorCompra()).toBe('');
        expect(sala.asientoOfertaListaEspera()).toBe('C-4');
        expect(navegar).toHaveBeenCalledWith(['/candy'], { queryParams: { funcionId: 'f1' } });
      });

      it('en la sala, sin oferta se muestra que la venta todavía no abrió', async () => {
        prepararSala();
        await loguear();
        fake.rpcs['tomar_oferta_lista_espera'] = () => null;
        const sala = TestBed.runInInjectionContext(() => new MapaSalaComponent());
        await sala['cargarFuncionCompra']('f1');
        expect(sala.errorCompra()).toMatch(/1 semana antes del estreno/);
        expect(sala.funcion()).toBeNull();
      });
    });
  });

  describe('3. Aviso al primero de la fila con notificación del sistema', () => {
    class NotificacionFalsa {
      static permission: NotificationPermission = 'granted';
      static requestPermission = vi.fn(async () => NotificacionFalsa.permission);
      static creadas: { titulo: string; opciones: any; instancia: NotificacionFalsa }[] = [];
      onclick: (() => void) | null = null;
      close = vi.fn();
      constructor(titulo: string, opciones: any) {
        NotificacionFalsa.creadas.push({ titulo, opciones, instancia: this });
      }
    }

    const aviso = (id: string, tipo: string, metadata: Record<string, unknown> = {}) => ({
      id, usuarioId: 'u-1', titulo: `Aviso ${id}`, mensaje: 'Tenés 15 minutos', tipo, leida: false, metadata, creadoEn: '',
    });

    beforeEach(() => {
      NotificacionFalsa.permission = 'granted';
      NotificacionFalsa.creadas = [];
      NotificacionFalsa.requestPermission.mockClear();
      vi.stubGlobal('Notification', NotificacionFalsa);
    });
    afterEach(() => vi.unstubAllGlobals());

    it('la oferta de la lista de espera sale como notificación del sistema y lleva a comprar', async () => {
      const servicio = TestBed.inject(NotificacionesService);
      servicio.detectarNuevos([aviso('n1', 'lista_espera', { funcion_id: 'f1' })]);
      await vaciarPromesas();
      expect(NotificacionFalsa.creadas).toHaveLength(1);
      const { titulo, opciones } = NotificacionFalsa.creadas[0];
      expect(titulo).toBe('Aviso n1');
      expect(opciones).toMatchObject({ body: 'Tenés 15 minutos', requireInteraction: true });
      // Con el service worker de la PWA, Angular abre esta URL al tocar la notificación.
      expect(opciones.data.onActionClick.default).toEqual({ operation: 'navigateLastFocusedOrOpen', url: '/sala?funcionId=f1' });
    });

    it('al tocarla (sin service worker) abre la pantalla de compra', async () => {
      const navegar = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
      vi.spyOn(window, 'focus').mockImplementation(() => undefined);
      TestBed.inject(NotificacionesService).detectarNuevos([aviso('n1', 'lista_espera', { funcion_id: 'f1' })]);
      await vaciarPromesas();
      NotificacionFalsa.creadas[0].instancia.onclick!();
      expect(navegar).toHaveBeenCalledWith('/sala?funcionId=f1');
    });

    it('al entrar a la app solo notifica ofertas pendientes; después, todo lo nuevo, y una sola vez', async () => {
      const servicio = TestBed.inject(NotificacionesService);
      servicio.detectarNuevos([aviso('viejo', 'info'), aviso('oferta', 'lista_espera', { funcion_id: 'f1' })]);
      servicio.detectarNuevos([aviso('viejo', 'info'), aviso('oferta', 'lista_espera'), aviso('nuevo', 'alerta_estreno', { pelicula_id: 'p1' })]);
      await vaciarPromesas();
      expect(NotificacionFalsa.creadas.map((c) => c.titulo)).toEqual(['Aviso oferta', 'Aviso nuevo']);
      expect(NotificacionFalsa.creadas[1].opciones.data.onActionClick.default.url).toBe('/home?reubicar=p1');
    });

    it('sin permiso no muestra nada (el aviso igual queda en Avisos)', async () => {
      NotificacionFalsa.permission = 'denied';
      TestBed.inject(NotificacionesService).detectarNuevos([aviso('n1', 'lista_espera')]);
      await vaciarPromesas();
      expect(NotificacionFalsa.creadas).toHaveLength(0);
    });

    it('al anotarse en la lista de espera pide permiso para notificar', async () => {
      NotificacionFalsa.permission = 'default';
      await loguear({ rol: 'cliente' });
      fake.rpcs['unirse_lista_espera'] = () => ({ id: 'le', estado: 'espera', posicion: 1 });
      const cartelera = TestBed.runInInjectionContext(() => new CarteleraComponent());
      await cartelera.anotarseListaEspera({ id: 'f1', peliculaId: 'p', inicio: '', precio: 1, estado: 'programada' });
      expect(NotificacionFalsa.requestPermission).toHaveBeenCalled();
    });

    it('si ya lo había rechazado, no lo vuelve a pedir', async () => {
      NotificacionFalsa.permission = 'denied';
      expect(await TestBed.inject(NotificacionesService).pedirPermisoSistema()).toBe(false);
      expect(NotificacionFalsa.requestPermission).not.toHaveBeenCalled();
    });
  });

  describe('4. Suspender una función desde el admin (cuadro de confirmación propio)', () => {
    const futura: Funcion = {
      id: 'f9', peliculaId: 'p1', salaId: 's1', inicio: `${diaRelativo(9)}T10:00:00`, precio: 5000, estado: 'programada',
      peliculaTitulo: 'Avengers Doomsday', salaNombre: 'Sala 1',
    };

    function montarAdmin() {
      const fixture = TestBed.createComponent(DialogoConfirmacion);
      const admin = TestBed.runInInjectionContext(() => new AdministrarFunciones());
      admin.items.set([futura]);
      return { fixture, admin };
    }

    it('aunque el navegador bloquee los diálogos, se muestra el cuadro de la app', async () => {
      vi.spyOn(window, 'confirm').mockReturnValue(false); // Firefox con diálogos bloqueados
      fake.rpcs['cancelar_funcion'] = () => ({ compras_canceladas: 0, usuarios_notificados: 0, credito_total: 0 });
      await loguear({ rol: 'admin' });
      const { fixture, admin } = montarAdmin();

      const pendiente = admin.cambiarEstado(futura, 'cancelada');
      await vaciarPromesas();
      fixture.detectChanges();
      const dialogo = fixture.nativeElement.querySelector('[role="alertdialog"]') as HTMLElement;
      expect(dialogo.textContent).toMatch(/Avengers Doomsday/);

      (dialogo.querySelector('.dialogo-btn.peligro') as HTMLButtonElement).click();
      await pendiente;
      expect(fake.llamadas('cancelar_funcion')).toHaveLength(1);
      expect(admin.items()[0].estado).toBe('cancelada');
      expect(window.confirm).not.toHaveBeenCalled();
    });

    it('tocar "Volver" no cancela nada', async () => {
      fake.rpcs['cancelar_funcion'] = () => ({});
      const { fixture, admin } = montarAdmin();
      const pendiente = admin.cambiarEstado(futura, 'cancelada');
      await vaciarPromesas();
      fixture.detectChanges();
      (fixture.nativeElement.querySelector('.dialogo-btn.secundario') as HTMLButtonElement).click();
      await pendiente;
      expect(fake.llamadas('cancelar_funcion')).toHaveLength(0);
      expect(admin.items()[0].estado).toBe('programada');
    });

    it('Escape también cierra el cuadro sin confirmar', async () => {
      const confirmacion = TestBed.inject(ConfirmacionService);
      const { fixture } = montarAdmin();
      const respuesta = confirmacion.preguntar('¿Seguro?');
      fixture.detectChanges();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      expect(await respuesta).toBe(false);
      expect(confirmacion.pregunta()).toBeNull();
    });
  });

  describe('4. Cancelación de funciones por el cine', () => {
    const funcion: Funcion = {
      id: 'f1', peliculaId: 'p1', salaId: 's1', inicio: '2030-01-01T18:00:00Z', precio: 5000, estado: 'programada',
      peliculaTitulo: 'Matrix', salaNombre: 'Sala 1',
    };

    it('cancela todo en una sola operación del servidor (atómica) y devuelve el resumen', async () => {
      await loguear({ rol: 'admin' });
      fake.rpcs['cancelar_funcion'] = () => ({ compras_canceladas: 3, usuarios_notificados: 2, credito_total: 23000 });
      const r = await TestBed.inject(FuncionesService).cancelarFuncionPorAdmin(funcion);
      expect(r).toEqual({ comprasCanceladas: 3, usuariosNotificados: 2, creditoTotal: 23000 });
      expect(fake.llamadas('cancelar_funcion')).toEqual([{ nombre: 'cancelar_funcion', args: { p_funcion_id: 'f1' } }]);
      // El navegador no toca compras ni usuarios por separado: o se acredita a todos o a nadie.
      expect(fake.tabla('compras')).toHaveLength(0);
      expect(fake.tabla('usuarios')).toHaveLength(0);
    });

    it('si el servidor falla no se registra nada como cancelado', async () => {
      fake.rpcs['cancelar_funcion'] = () => { throw new Error('rollback'); };
      await expect(TestBed.inject(FuncionesService).cancelarFuncionPorAdmin(funcion)).rejects.toThrow('rollback');
      await vaciarPromesas();
      expect(fake.tabla('auditoria').some((a) => a['accion'] === 'funcion_cancelada')).toBe(false);
    });

    it('queda en el log cuánto crédito se acreditó', async () => {
      await loguear({ rol: 'admin' });
      fake.rpcs['cancelar_funcion'] = () => ({ compras_canceladas: 3, usuarios_notificados: 2, credito_total: 23000 });
      await TestBed.inject(FuncionesService).cancelarFuncionPorAdmin(funcion);
      await vaciarPromesas();
      expect(fake.tabla('auditoria').find((a) => a['accion'] === 'funcion_cancelada')?.['detalle']).toMatch(/3 compras canceladas; \$23000 acreditados/);
    });

    it('al reubicarse, la cartelera abre la misma película para elegir otra función', async () => {
      fake.tabla('peliculas').push({ id: 'p1', titulo: 'Matrix', duracion: 100, fecha_estreno: diaRelativo(-10), activa: true });
      await TestBed.inject(Router).navigateByUrl('/?reubicar=p1');
      const cartelera = TestBed.runInInjectionContext(() => new CarteleraComponent());
      await cartelera.ngOnInit();
      expect(cartelera.peliculaSeleccionada()?.id).toBe('p1');
      cartelera.ngOnDestroy();
    });

    // El crédito por compra (entradas + candy), la liberación de butacas y las notificaciones
    // ocurren dentro de cancelar_funcion en Supabase: no se pueden probar desde Angular.
  });
});
