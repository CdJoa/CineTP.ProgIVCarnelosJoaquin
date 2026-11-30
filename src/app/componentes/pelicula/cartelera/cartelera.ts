import { Component, inject, OnInit, OnDestroy, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { RealtimeChannel } from '@supabase/supabase-js';
import { Pelicula } from '../../../models/pelicula';
import { Funcion } from '../../../models/funcion';
import { Resena, ResumenPuntuacion } from '../../../models/resena';
import { PeliculasService } from '../../../servicios/peliculas';
import { FuncionesService } from '../../../servicios/funciones';
import { AsientosRealtimeService } from '../../../servicios/asientos-realtime';
import { ResenasService } from '../../../servicios/resenas';
import { Auth } from '../../../servicios/auth';
import { SalaService } from '../../../servicios/sala';
import { EntradaListaEspera, ListaEsperaService } from '../../../servicios/lista-espera';
import { AlertasEstrenoService } from '../../../servicios/alertas-estreno';
import { NotificacionesService } from '../../../servicios/notificaciones';
import { CartaPelicula } from '../carta-pelicula/carta-pelicula';
import { RatingEstrellas } from '../rating-estrellas/rating-estrellas';
import { InsertarComentarioDirective } from '../../../directivas/insertar-comentario.directive';
import { estaEnPreventa, ventaFuncionHabilitada, ventaHabilitada } from '../../../utils/preventa';
import { VentaPreventaPipe } from '../../../pipes/venta-preventa.pipe';
import { VentaFuncionPipe } from '../../../pipes/venta-funcion.pipe';

@Component({
  selector: 'app-cartelera',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterLink,
    CartaPelicula,
    RatingEstrellas,
    InsertarComentarioDirective,
    VentaPreventaPipe,
    VentaFuncionPipe,
  ],
  templateUrl: './cartelera.html',
  styleUrl: './cartelera.css',
})
export class CarteleraComponent implements OnInit, OnDestroy {
  private peliculasService = inject(PeliculasService);
  private funcionesService = inject(FuncionesService);
  private asientosRealtimeService = inject(AsientosRealtimeService);
  private resenasService = inject(ResenasService);
  private router = inject(Router);
  private authService = inject(Auth);
  private salaService = inject(SalaService);
  private listaEsperaService = inject(ListaEsperaService);
  private alertasEstreno = inject(AlertasEstrenoService);
  private notificacionesService = inject(NotificacionesService);

  // Alertas de "Próximamente": películas para las que el usuario pidió aviso de apertura de venta
  alertasActivas = signal<Set<string>>(new Set());
  procesandoAlerta = signal<string | null>(null);
  mensajeAlerta = signal<Record<string, string>>({});

  get usuarioActual() {
    return this.authService.usuarioActual();
  }

  irAProponerPelicula(): void {
    if (!this.authService.usuarioActual()) {
      this.router.navigate(['/login'], { queryParams: { returnUrl: '/propuestas' } });
    } else {
      this.router.navigate(['/propuestas']);
    }
  }

  resumenesRating = signal<Record<string, ResumenPuntuacion>>({});
  resenasPeliculaActual = signal<Resena[]>([]);
  cargandoResenas = signal<boolean>(false);
  miResenaPelicula = signal<Resena | null>(null);
  miPuntaje = signal<number>(0);
  miComentario = signal<string>('');
  guardandoResena = signal<boolean>(false);
  mensajeResena = signal<string | null>(null);
  errorResena = signal<string | null>(null);

  peliculas = signal<Pelicula[]>([]);
  funciones = signal<Funcion[]>([]);
  cargando = signal<boolean>(true);
  cargandoFunciones = signal<boolean>(false);
  disponibilidadFuncionesCargada = signal(false);
  funcionesAgotadas = signal<Record<string, boolean>>({});
  entradasListaEspera = signal<Record<string, EntradaListaEspera>>({});
  uniendoListaEspera = signal<string | null>(null);
  mensajeListaEspera = signal<Record<string, string>>({});

  busqueda = signal<string>('');
  generoSeleccionado = signal<string>('todos');
  filtroTipo = signal<'cartelera' | 'preventa' | 'todas'>('cartelera');

  peliculaSeleccionada = signal<Pelicula | null>(null);

  // Filtros para el panel vertical de funciones
  filtroFuncionDia = signal<string>('todos');
  filtroFuncionFormato = signal<string>('todos');
  filtroFuncionIdioma = signal<string>('todos');

  private canalesRealtime: RealtimeChannel[] = [];
  private usuarioListaEsperaSuscripto?: string;
  private canalLocal?: BroadcastChannel;
  private capacidadesSalas = new Map<string, number>();
  private refrescosDisponibilidad = new Map<string, ReturnType<typeof setTimeout>>();

  async ngOnInit(): Promise<void> {
    await Promise.all([
      this.cargarPeliculas(),
      this.cargarFunciones(),
      this.cargarResumenesRating(),
      this.cargarMisAlertas(),
    ]);
    const peliculaReubicarId = this.router.parseUrl(this.router.url).queryParams['reubicar'];
    if (peliculaReubicarId) {
      const pelicula = this.peliculas().find((item) => item.id === peliculaReubicarId);
      if (pelicula) this.abrirDetalle(pelicula);
    }
    this.iniciarSuscripcionesRealtime();
  }

  ngOnDestroy(): void {
    for (const canal of this.canalesRealtime) {
      canal.unsubscribe();
    }
    this.canalesRealtime = [];

    for (const timeout of this.refrescosDisponibilidad.values()) clearTimeout(timeout);
    this.refrescosDisponibilidad.clear();

    if (this.canalLocal) {
      this.canalLocal.close();
    }
  }

  private iniciarSuscripcionesRealtime(): void {
    // 0. Escuchar cambios locales de pestaña (cuando el admin edita películas en el mismo navegador)
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        this.canalLocal = new BroadcastChannel('cinetp-peliculas-local');
        this.canalLocal.onmessage = (event) => {
          const pAct = event.data?.pelicula as Pelicula | undefined;
          if (pAct?.id) {
            this.peliculas.update((lista) =>
              lista.map((p) => (p.id === pAct.id ? { ...p, ...pAct } : p))
            );
            if (this.peliculaSeleccionada()?.id === pAct.id) {
              this.peliculaSeleccionada.set({ ...this.peliculaSeleccionada()!, ...pAct });
            }
          }
        };
      } catch {}
    }

    // 1. Escuchar actualizaciones directas en la tabla peliculas (boletos_vendidos)
    const canalPeliculas = this.peliculasService.suscribirCambios((peliculaActualizada) => {
      this.peliculas.update((lista) =>
        lista.map((p) =>
          p.id === peliculaActualizada.id
            ? { ...p, boletosVendidos: peliculaActualizada.boletosVendidos }
            : p
        )
      );
      if (this.peliculaSeleccionada()?.id === peliculaActualizada.id) {
        this.peliculaSeleccionada.set({
          ...this.peliculaSeleccionada()!,
          boletosVendidos: peliculaActualizada.boletosVendidos,
        });
      }
    });
    this.canalesRealtime.push(canalPeliculas);

    // 2. Escuchar ventas en asientos_funcion (activo por defecto en supabase_realtime)
    const canalAsientos = this.asientosRealtimeService.suscribirBoletosVendidos((funcionId) => {
      const funcion = this.funciones().find((f) => f.id === funcionId);
      if (funcion?.peliculaId) {
        this.peliculas.update((lista) =>
          lista.map((p) =>
            p.id === funcion.peliculaId
              ? { ...p, boletosVendidos: (p.boletosVendidos || 0) + 1 }
              : p
          )
        );
        if (this.peliculaSeleccionada()?.id === funcion.peliculaId) {
          this.peliculaSeleccionada.update((actual) =>
            actual ? { ...actual, boletosVendidos: (actual.boletosVendidos || 0) + 1 } : null
          );
        }
      }
      this.recargarPeliculasSilencioso();
    });
    this.canalesRealtime.push(canalAsientos);

    // Refrescar disponibilidad al cambiar una reserva, una venta o al liberarse
    // un asiento (incluidas las ofertas temporales de lista de espera).
    const canalDisponibilidad = this.asientosRealtimeService.suscribirCambiosDisponibilidad((funcionId) => {
      this.programarRefrescoDisponibilidad(funcionId);
    });
    this.canalesRealtime.push(canalDisponibilidad);

    // 3. Escuchar cambios en reseñas y valoraciones
    const canalResenas = this.resenasService.suscribirCambios(() => {
      this.cargarResumenesRating();
      const p = this.peliculaSeleccionada();
      if (p) {
        this.cargarResenasPelicula(p.id);
      }
    });
    this.canalesRealtime.push(canalResenas);
  }

  async recargarPeliculasSilencioso(): Promise<void> {
    try {
      const data = await this.peliculasService.obtenerPeliculas();
      this.peliculas.set(data);
    } catch {
      // background sync silencioso
    }
  }

  async cargarPeliculas(): Promise<void> {
    this.cargando.set(true);
    try {
      const data = await this.peliculasService.obtenerPeliculas();
      this.peliculas.set(data);
    } catch (err) {
      console.error('Error al cargar cartelera:', err);
    } finally {
      this.cargando.set(false);
    }
  }

  async cargarFunciones(): Promise<void> {
    this.cargandoFunciones.set(true);
    this.disponibilidadFuncionesCargada.set(false);
    try {
      const list = await this.funcionesService.obtenerFuncionesCompleta();
      this.funciones.set(list);
      await this.cargarDisponibilidadFunciones(list);
    } catch (err) {
      console.error('Error al cargar funciones:', err);
    } finally {
      this.cargandoFunciones.set(false);
      this.disponibilidadFuncionesCargada.set(true);
    }
  }

  private async cargarDisponibilidadFunciones(funciones: Funcion[]): Promise<void> {
    const [salas, usuario] = await Promise.all([
      this.salaService.obtenerSalas().catch(() => []),
      this.authService.obtenerUsuario().catch(() => null),
    ]);
    const capacidades = new Map(
      salas.map((sala) => [sala.id, sala.capacidadTotal || this.salaService.calcularCapacidadTotal(sala.filas)])
    );
    this.capacidadesSalas = capacidades;

    const agotadas: Record<string, boolean> = {};
    await Promise.all(funciones.filter((fn) => fn.estado === 'programada').map(async (fn) => {
      if (!fn.salaId) return;
      const capacidad = capacidades.get(fn.salaId) || 0;
      if (!capacidad) return;
      try {
        const estados = await this.asientosRealtimeService.obtenerEstado(fn.id);
        const ocupadas = estados.filter((asiento) =>
          asiento.estado === 'vendido' ||
          (asiento.estado === 'reservado' && (!asiento.expiraEn || new Date(asiento.expiraEn).getTime() > Date.now()))
        ).length;
        agotadas[fn.id] = ocupadas >= capacidad;
      } catch (error) {
        console.warn(`No se pudo consultar la disponibilidad de la función ${fn.id}:`, error);
      }
    }));
    this.funcionesAgotadas.set(agotadas);

    if (usuario && ['cliente', 'empleado', 'admin'].includes(usuario.rol)) {
      try {
        const entradas = await this.listaEsperaService.obtenerMisListas();
        this.entradasListaEspera.set(Object.fromEntries(entradas.map((entrada) => [entrada.funcionId, entrada])));
        this.suscribirCambiosListaEspera(usuario.id);
      } catch (error) {
        console.warn('No se pudieron cargar las inscripciones de lista de espera:', error);
      }
    }
  }

  private suscribirCambiosListaEspera(usuarioId: string): void {
    if (this.usuarioListaEsperaSuscripto === usuarioId) return;
    this.usuarioListaEsperaSuscripto = usuarioId;
    this.canalesRealtime.push(this.listaEsperaService.suscribirCambios(usuarioId, () => {
      void this.actualizarMisListasEspera(usuarioId);
    }));
  }

  private async actualizarMisListasEspera(usuarioId: string): Promise<void> {
    try {
      const entradas = await this.listaEsperaService.obtenerMisListas();
      if (this.authService.usuarioActual()?.id !== usuarioId) return;
      this.entradasListaEspera.set(Object.fromEntries(entradas.map((entrada) => [entrada.funcionId, entrada])));
    } catch (error) {
      console.warn('No se pudo actualizar el estado de lista de espera:', error);
    }
  }

  funcionAgotada(funcionId: string): boolean {
    return this.funcionesAgotadas()[funcionId] === true;
  }

  private programarRefrescoDisponibilidad(funcionId: string): void {
    const pendiente = this.refrescosDisponibilidad.get(funcionId);
    if (pendiente) clearTimeout(pendiente);
    this.refrescosDisponibilidad.set(funcionId, setTimeout(() => {
      this.refrescosDisponibilidad.delete(funcionId);
      void this.actualizarDisponibilidadFuncion(funcionId);
    }, 100));
  }

  private async actualizarDisponibilidadFuncion(funcionId: string): Promise<void> {
    const funcion = this.funciones().find((item) => item.id === funcionId);
    if (!funcion?.salaId) return;
    const capacidad = this.capacidadesSalas.get(funcion.salaId) || 0;
    if (!capacidad) return;

    try {
      const estados = await this.asientosRealtimeService.obtenerEstado(funcionId);
      const ahora = Date.now();
      const ocupadas = estados.filter((asiento) =>
        asiento.estado === 'vendido' ||
        (asiento.estado === 'reservado' && (!asiento.expiraEn || new Date(asiento.expiraEn).getTime() > ahora))
      ).length;
      this.funcionesAgotadas.update((actual) => ({ ...actual, [funcionId]: ocupadas >= capacidad }));
    } catch (error) {
      console.warn(`No se pudo actualizar disponibilidad de ${funcionId}:`, error);
    }
  }

  async anotarseListaEspera(funcion: Funcion): Promise<void> {
    if (this.uniendoListaEspera()) return;
    const pelicula = this.peliculaSeleccionada();
    if (pelicula && this.bloqueoPorEdad(pelicula)) return;

    const usuario = await this.authService.obtenerUsuario();
    if (!usuario || !['cliente', 'empleado', 'admin'].includes(usuario.rol)) {
      await this.router.navigate(['/login'], { queryParams: { returnUrl: this.router.url } });
      return;
    }

    // Pide permiso para avisarle con una notificación del sistema cuando se libere una butaca.
    void this.notificacionesService.pedirPermisoSistema();
    this.uniendoListaEspera.set(funcion.id);
    this.mensajeListaEspera.update((actual) => ({ ...actual, [funcion.id]: '' }));
    try {
      const entrada = await this.listaEsperaService.unirse(funcion.id);
      const peliculaActual = this.peliculaSeleccionada();
      if (peliculaActual) {
        const listas = await this.listaEsperaService.obtenerMisListas();
        const listaFuncion = listas.find((item) => item.funcionId === funcion.id);
        if (listaFuncion) {
          this.entradasListaEspera.update((actual) => ({ ...actual, [funcion.id]: listaFuncion }));
        } else {
          this.entradasListaEspera.update((actual) => ({
            ...actual,
            [funcion.id]: {
              id: entrada.id,
              funcionId: funcion.id,
              peliculaId: peliculaActual.id,
              peliculaTitulo: peliculaActual.titulo,
              salaNombre: funcion.salaNombre || 'Sala',
              inicio: funcion.inicio,
              estado: entrada.estado === 'ofrecida' ? 'ofrecida' : 'espera',
              posicion: entrada.posicion,
              asientoId: entrada.asientoId,
              ofertaHasta: entrada.ofertaHasta,
              creadaEn: new Date().toISOString(),
            },
          }));
        }
      }
      this.mensajeListaEspera.update((actual) => ({
        ...actual,
        [funcion.id]: entrada.estado === 'ofrecida'
          ? 'Tenés una oferta activa. Revisá tu perfil para completar la compra.'
          : `¡Listo! Te anotamos en la lista${entrada.posicion ? `, posición ${entrada.posicion}` : ''}.`,
      }));
    } catch (error) {
      this.mensajeListaEspera.update((actual) => ({
        ...actual,
        [funcion.id]: error instanceof Error ? error.message : 'No se pudo ingresar a la lista de espera.',
      }));
    } finally {
      this.uniendoListaEspera.set(null);
    }
  }

  get generosDisponibles(): string[] {
    const set = new Set<string>();
    for (const p of this.peliculas()) {
      if (p.generos) {
        for (const g of p.generos) set.add(g);
      }
    }
    return Array.from(set);
  }

  private obtenerFechaLocalKey(d: Date): string {
    const pad = (n: number) => n.toString().padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  get topTresVendidas(): Pelicula[] {
    return [...this.peliculas()]
      .filter((p) => p.activa !== false && p.enCartelera !== false && !p.proximamente && !this.esPeliculaPreventa(p.id))
      .sort((a, b) => (b.boletosVendidos || 0) - (a.boletosVendidos || 0))
      .slice(0, 3);
  }

  /** Marcadas como Próximamente por el admin, o con el estreno todavía a futuro (y sin preventa abierta). */
  get peliculasProximamente(): Pelicula[] {
    const hoyStr = this.obtenerFechaLocalKey(new Date());
    return this.peliculas()
      .filter((p) => p.activa !== false && (p.proximamente || (p.fechaEstreno && p.fechaEstreno > hoyStr)) && !this.esPeliculaPreventa(p.id))
      .sort((a, b) => (a.fechaEstreno || '').localeCompare(b.fechaEstreno || ''));
  }

  /**
   * Alguna función de la película ya se puede comprar. No alcanza con que la película haya
   * abierto la venta: cada función se vende recién 7 días antes de su fecha.
   */
  tieneFuncionesALaVenta(pelicula: Pelicula): boolean {
    const ahora = Date.now();
    return this.funciones().some((f) =>
      f.peliculaId === pelicula.id &&
      f.estado === 'programada' &&
      new Date(f.inicio).getTime() > ahora &&
      ventaFuncionHabilitada(f.inicio, pelicula)
    );
  }

  /** Solo tiene sentido pedir aviso mientras no haya nada para comprar (los empleados y el admin no compran). */
  puedeActivarAlerta(pelicula: Pelicula): boolean {
    const rol = this.authService.usuarioActual()?.rol;
    const sinVenta = pelicula.proximamente || !ventaHabilitada(pelicula) || !this.tieneFuncionesALaVenta(pelicula);
    return sinVenta && rol !== 'empleado' && rol !== 'admin';
  }

  /** Texto del botón de alerta: las que van a tener preventa hablan de preventa. */
  textoAlerta(pelicula: Pelicula): string {
    const evento = pelicula.proximamente || pelicula.preventaActiva ? 'inicie la preventa' : 'abra la venta';
    return this.alertasActivas().has(pelicula.id) ? `🔔 Te avisamos cuando ${evento}` : `🔕 Avisame cuando ${evento}`;
  }

  private async cargarMisAlertas(): Promise<void> {
    const usuario = await this.authService.obtenerUsuario().catch(() => null);
    if (!usuario || usuario.rol !== 'cliente') return;
    try {
      this.alertasActivas.set(await this.alertasEstreno.obtenerMisAlertas(usuario.id));
    } catch (error) {
      console.warn('No se pudieron cargar las alertas de estreno:', error);
    }
  }

  /** Activa o desactiva el aviso de apertura de venta. Sin sesión, manda al login. */
  async alternarAlerta(pelicula: Pelicula): Promise<void> {
    if (this.procesandoAlerta()) return;
    const usuario = await this.authService.obtenerUsuario();
    if (!usuario) {
      await this.router.navigate(['/login'], { queryParams: { returnUrl: this.router.url } });
      return;
    }

    const activa = this.alertasActivas().has(pelicula.id);
    // Al activar la alerta, pide permiso para avisarle con una notificación del sistema.
    if (!activa) void this.notificacionesService.pedirPermisoSistema();
    this.procesandoAlerta.set(pelicula.id);
    this.mensajeAlerta.update((actual) => ({ ...actual, [pelicula.id]: '' }));
    try {
      if (activa) {
        await this.alertasEstreno.desactivar(usuario.id, pelicula.id);
      } else {
        await this.alertasEstreno.activar(usuario.id, pelicula.id);
      }
      this.alertasActivas.update((actual) => {
        const nuevas = new Set(actual);
        if (activa) nuevas.delete(pelicula.id);
        else nuevas.add(pelicula.id);
        return nuevas;
      });
    } catch (error) {
      this.mensajeAlerta.update((actual) => ({
        ...actual,
        [pelicula.id]: error instanceof Error ? error.message : 'No se pudo guardar la alerta.',
      }));
    } finally {
      this.procesandoAlerta.set(null);
    }
  }

  esPeliculaPreventa(peliculaId: string): boolean {
    const p = this.peliculas().find((x) => x.id === peliculaId);
    // Próximamente todavía no tiene funciones: no está en preventa hasta que se las creen.
    if (p?.proximamente) return false;
    // Preventa configurada por el admin: empieza 7 días antes del estreno y termina sola ese día.
    if (p?.preventaActiva) return estaEnPreventa(p);

    const hoyStr = this.obtenerFechaLocalKey(new Date());
    return !!(p?.fechaEstreno && p.fechaEstreno > hoyStr && (p.boletosVendidos || 0) > 0);
  }

  get peliculasFiltradas(): Pelicula[] {
    const hoyStr = this.obtenerFechaLocalKey(new Date());
    // Las de Próximamente se muestran solo en su sección, nunca en la cartelera.
    let lista = this.peliculas().filter((p) => p.activa !== false && !p.proximamente);

    if (this.filtroTipo() === 'cartelera') {
      // Si está en preventa, NO está en cartelera
      lista = lista.filter((p) => p.enCartelera !== false && (!p.fechaEstreno || p.fechaEstreno <= hoyStr) && !this.esPeliculaPreventa(p.id));
    } else if (this.filtroTipo() === 'preventa') {
      lista = lista.filter((p) => this.esPeliculaPreventa(p.id));
    } else {
      // 'todas'
      lista = lista.filter((p) => (p.enCartelera !== false && (!p.fechaEstreno || p.fechaEstreno <= hoyStr) && !this.esPeliculaPreventa(p.id)) || this.esPeliculaPreventa(p.id));
    }

    if (this.generoSeleccionado() !== 'todos') {
      lista = lista.filter((p) => p.generos?.includes(this.generoSeleccionado() as any));
    }

    const q = this.busqueda().toLowerCase().trim();
    if (q) {
      lista = lista.filter(
        (p) =>
          p.titulo.toLowerCase().includes(q) ||
          (p.sinopsis && p.sinopsis.toLowerCase().includes(q))
      );
    }

    return lista;
  }

  // Funciones asociadas a la película actualmente seleccionada
  get funcionesProgramadasPelicula(): Funcion[] {
    const p = this.peliculaSeleccionada();
    if (!p) return [];
    const ahora = Date.now();
    return this.funciones().filter((f) => {
      if (f.peliculaId !== p.id || f.estado !== 'programada' || !f.inicio) return false;
      const inicioMs = new Date(f.inicio).getTime();
      return !isNaN(inicioMs) && inicioMs > ahora;
    });
  }

  get diasDisponiblesPelicula(): { valor: string; etiqueta: string }[] {
    const mapa = new Map<string, string>();
    for (const f of this.funcionesProgramadasPelicula) {
      if (!f.inicio) continue;
      const d = new Date(f.inicio);
      if (isNaN(d.getTime())) continue;

      const key = this.obtenerFechaLocalKey(d);
      mapa.set(key, this.formatearFechaCorta(d));
    }
    return Array.from(mapa.entries())
      .map(([valor, etiqueta]) => ({ valor, etiqueta }))
      .sort((a, b) => a.valor.localeCompare(b.valor));
  }

  get formatosDisponiblesPelicula(): string[] {
    const set = new Set<string>();
    for (const f of this.funcionesProgramadasPelicula) {
      if (f.formato) set.add(f.formato);
    }
    return Array.from(set);
  }

  get idiomasDisponiblesPelicula(): string[] {
    const set = new Set<string>();
    for (const f of this.funcionesProgramadasPelicula) {
      if (f.idioma) set.add(f.idioma);
    }
    return Array.from(set);
  }

  /** Alguna función de la película todavía no está a la venta (faltan más de 7 días para ella). */
  get hayFuncionesSinVenta(): boolean {
    return this.funcionesProgramadasPelicula.some((f) => !ventaFuncionHabilitada(f.inicio));
  }

  get funcionesDePeliculaFiltradas(): Funcion[] {
    let list = this.funcionesProgramadasPelicula;

    const dia = this.filtroFuncionDia();
    if (dia !== 'todos') {
      list = list.filter((f) => {
        if (!f.inicio) return false;
        const d = new Date(f.inicio);
        return !isNaN(d.getTime()) && this.obtenerFechaLocalKey(d) === dia;
      });
    }

    const formato = this.filtroFuncionFormato();
    if (formato !== 'todos') {
      list = list.filter((f) => f.formato === formato);
    }

    const idioma = this.filtroFuncionIdioma();
    if (idioma !== 'todos') {
      list = list.filter((f) => (f.idioma || 'español').toLowerCase() === idioma.toLowerCase());
    }

    return list.sort((a, b) => new Date(a.inicio).getTime() - new Date(b.inicio).getTime());
  }

  abrirDetalle(pelicula: Pelicula): void {
    this.peliculaSeleccionada.set(pelicula);
    this.filtroFuncionDia.set('todos');
    this.filtroFuncionFormato.set('todos');
    this.filtroFuncionIdioma.set('todos');
    this.mensajeResena.set(null);
    this.errorResena.set(null);
    this.cargarFunciones();
    this.cargarResenasPelicula(pelicula.id);
  }

  cerrarDetalle(): void {
    this.peliculaSeleccionada.set(null);
  }

  bloqueoPorEdad(pelicula: Pelicula): string | null {
    return this.authService.motivoBloqueoPorEdad(pelicula.restriccionEdad);
  }

  irASala(funcion: Funcion): void {
    const pelicula = this.peliculaSeleccionada();
    if (pelicula && this.bloqueoPorEdad(pelicula)) return;
    // Una oferta de la lista de espera habilita la compra aunque la venta general no haya abierto.
    const tieneOferta = this.entradasListaEspera()[funcion.id]?.estado === 'ofrecida';
    // La venta de cada función abre 7 días antes de esa función (y nunca antes que la de la película).
    if (!ventaFuncionHabilitada(funcion.inicio, pelicula) && !tieneOferta) return;

    this.router.navigate(['/sala'], { queryParams: { funcionId: funcion.id, salaId: funcion.salaId } });
  }

  formatearFechaCorta(d: Date): string {
    const hoy = new Date();
    if (d.toDateString() === hoy.toDateString()) {
      return `Hoy (${d.getDate()}/${d.getMonth() + 1})`;
    }
    const manana = new Date(hoy);
    manana.setDate(hoy.getDate() + 1);
    if (d.toDateString() === manana.toDateString()) {
      return `Mañana (${d.getDate()}/${d.getMonth() + 1})`;
    }
    return d.toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' });
  }

  formatearFechaHora(isoString: string): { dia: string; hora: string } {
    if (!isoString) return { dia: '-', hora: '-' };
    const d = new Date(isoString);
    if (isNaN(d.getTime())) return { dia: isoString, hora: isoString };

    return {
      dia: this.formatearFechaCorta(d),
      hora: d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + ' hs',
    };
  }

  // ==========================================
  // Métodos del Sistema de Reseñas y Estrellas
  // ==========================================
  async cargarResumenesRating(): Promise<void> {
    try {
      const mapa = await this.resenasService.obtenerMapaResumenes();
      this.resumenesRating.set(mapa);
    } catch (err) {
      console.warn('Error al cargar resúmenes de rating:', err);
    }
  }

  async cargarResenasPelicula(peliculaId: string): Promise<void> {
    this.cargandoResenas.set(true);
    try {
      const lista = await this.resenasService.obtenerResenasPorPelicula(peliculaId);
      this.resenasPeliculaActual.set(lista);

      const u = this.usuarioActual;
      if (u) {
        const miRes = await this.resenasService.obtenerMiResena(peliculaId, u.id);
        this.miResenaPelicula.set(miRes);
        if (miRes) {
          this.miPuntaje.set(miRes.puntos);
          this.miComentario.set(miRes.comentario);
        } else {
          this.miPuntaje.set(0);
          this.miComentario.set('');
        }
      } else {
        this.miResenaPelicula.set(null);
        this.miPuntaje.set(0);
        this.miComentario.set('');
      }
    } catch (err) {
      console.error('Error al cargar reseñas de la película:', err);
    } finally {
      this.cargandoResenas.set(false);
    }
  }

  onPuntajeChange(nuevoPuntaje: number): void {
    this.miPuntaje.set(nuevoPuntaje);
    this.mensajeResena.set(null);
    this.errorResena.set(null);
  }

  async guardarMiResena(): Promise<void> {
    const p = this.peliculaSeleccionada();
    const u = this.usuarioActual;
    if (!p || !u) return;

    if (this.miPuntaje() < 0.5) {
      this.errorResena.set('Por favor seleccioná al menos 0.5 estrellas para calificar.');
      return;
    }

    this.guardandoResena.set(true);
    this.mensajeResena.set(null);
    this.errorResena.set(null);

    try {
      const guardada = await this.resenasService.guardarResena({
        peliculaId: p.id,
        usuarioId: u.id,
        usuarioNombre: `${u.nombre || ''} ${u.apellido || ''}`.trim() || u.email || 'Usuario',
        usuarioEmail: u.email,
        puntos: this.miPuntaje(),
        comentario: this.miComentario(),
      });

      this.miResenaPelicula.set(guardada);
      this.mensajeResena.set('¡Tu reseña ha sido guardada correctamente! ⭐');
      await Promise.all([this.cargarResenasPelicula(p.id), this.cargarResumenesRating()]);
    } catch (err: any) {
      this.errorResena.set(err?.message || 'No se pudo guardar la reseña.');
    } finally {
      this.guardandoResena.set(false);
    }
  }

  async eliminarMiResena(): Promise<void> {
    const resena = this.miResenaPelicula();
    const p = this.peliculaSeleccionada();
    const u = this.usuarioActual;
    if (!resena || !p || !u) return;

    this.guardandoResena.set(true);
    try {
      await this.resenasService.eliminarMiResena(resena.id, p.id, u.id);
      this.miResenaPelicula.set(null);
      this.miPuntaje.set(0);
      this.miComentario.set('');
      this.mensajeResena.set('Tu reseña ha sido eliminada.');
      await Promise.all([this.cargarResenasPelicula(p.id), this.cargarResumenesRating()]);
    } catch (err: any) {
      this.errorResena.set(err?.message || 'No se pudo eliminar la reseña.');
    } finally {
      this.guardandoResena.set(false);
    }
  }

  obtenerResumenActual(peliculaId: string): ResumenPuntuacion {
    return this.resumenesRating()[peliculaId] || { promedio: 0, total: 0 };
  }
}
