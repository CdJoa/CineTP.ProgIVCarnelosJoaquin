import { Component, input, signal, computed, OnInit, OnDestroy, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { RealtimeChannel } from '@supabase/supabase-js';
import { Asiento, Sala } from '../../../models/sala';
import { Funcion } from '../../../models/funcion';
import { SalaService } from '../../../servicios/sala';
import { FuncionesService } from '../../../servicios/funciones';
import { PeliculasService } from '../../../servicios/peliculas';
import { AsientosRealtimeService, EstadoAsientoFuncion } from '../../../servicios/asientos-realtime';
import { Auth } from '../../../servicios/auth';
import { ListaEsperaService } from '../../../servicios/lista-espera';
import { VentaPreventaPipe } from '../../../pipes/venta-preventa.pipe';
import { aperturaVentaFuncion, formatearFechaCorta, ventaFuncionHabilitada } from '../../../utils/preventa';

@Component({
  selector: 'app-mapa-sala',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './mapa-sala.html',
  styleUrl: './mapa-sala.css',
})
export class MapaSalaComponent implements OnInit, OnDestroy {
  public salaService = inject(SalaService);
  private funcionesService = inject(FuncionesService);
  private peliculasService = inject(PeliculasService);
  private asientosService = inject(AsientosRealtimeService);
  authService = inject(Auth);
  // El mismo pipe que muestra el aviso en la cartelera, usado acá para bloquear la compra por URL.
  private ventaPreventaPipe = new VentaPreventaPipe();
  private listaEsperaService = inject(ListaEsperaService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);

  salaInput = input<Sala | null>(null);
  mostrarPantalla = input<boolean>(true);
  mostrarLeyenda = input<boolean>(true);
  titulo = input<string>('');

  salaFallback = signal<Sala | null>(null);
  funcion = signal<Funcion | null>(null);
  esModoCompra = signal(false);
  cargandoCompra = signal(false);
  procesandoAsiento = signal<string | null>(null);
  mensajeCompra = signal('');
  errorCompra = signal('');
  seleccionados = signal<string[]>([]);
  estadosAsientos = signal<Record<string, EstadoAsientoFuncion>>({});
  realtimeDisponible = signal(false);
  asientoOfertaListaEspera = signal<string | null>(null);

  private canalRealtime?: RealtimeChannel;
  private reloj?: ReturnType<typeof setInterval>;
  private ahora = signal(Date.now());

  sala = computed<Sala | null>(() => {
    return this.salaInput() || this.salaFallback();
  });

  async ngOnInit(): Promise<void> {
    const funcionId = this.route.snapshot.queryParamMap.get('funcionId');
    if (funcionId) {
      this.esModoCompra.set(true);
      await this.cargarFuncionCompra(funcionId);
      this.reloj = setInterval(() => {
        this.ahora.set(Date.now());
        this.seleccionados.update((actuales) => actuales.filter((id) => this.estadoAsientoPorId(id) === 'seleccionado'));
      }, 30_000);
      return;
    }

    if (!this.salaInput()) {
      const salas = await this.salaService.obtenerSalas();
      if (salas.length > 0) {
        this.salaFallback.set(salas[0]);
      }
    }
  }

  ngOnDestroy(): void {
    if (this.reloj) clearInterval(this.reloj);
    if (this.canalRealtime) void this.asientosService.desuscribir(this.canalRealtime);
  }

  private async cargarFuncionCompra(funcionId: string): Promise<void> {
    this.cargandoCompra.set(true);
    this.errorCompra.set('');
    try {
      const funciones = await this.funcionesService.obtenerFuncionesCompleta();
      const funcion = funciones.find((item) => item.id === funcionId);
      if (!funcion || !funcion.salaId || funcion.estado !== 'programada') {
        throw new Error('La función no está disponible para la compra de entradas.');
      }

      const peliculas = await this.peliculasService.obtenerPeliculas();
      const pelicula = peliculas.find((item) => item.id === funcion.peliculaId);
      await this.authService.obtenerUsuario();
      const bloqueo = this.authService.motivoBloqueoPorEdad(pelicula?.restriccionEdad || 0);
      if (bloqueo) throw new Error(bloqueo);
      // Si la venta todavía no abrió, solo puede entrar quien tenga una butaca
      // ofrecida por la lista de espera (se verifica más abajo con tomarOferta).
      // La venta abre 7 días antes del estreno y, además, 7 días antes de cada función.
      const aperturaFuncion = aperturaVentaFuncion(funcion.inicio);
      const ventaCerrada =
        this.ventaPreventaPipe.transform(pelicula) ??
        (ventaFuncionHabilitada(funcion.inicio) || !aperturaFuncion
          ? null
          : `🗓️ Las entradas de esta función se venden desde el ${formatearFechaCorta(aperturaFuncion)} (7 días antes de la función).`);

      this.funcion.set(funcion);
      const sala = await this.salaService.obtenerSalaPorId(funcion.salaId);
      if (!sala) throw new Error('No se encontró la sala asignada a esta función.');
      this.salaFallback.set(sala);

      const usuario = await this.authService.obtenerUsuario();
      if (usuario && ['cliente', 'empleado', 'admin'].includes(usuario.rol)) {
        try {
          const credenciales = this.asientosService.obtenerCredencialesSesion();
          const asientoOfertado = await this.listaEsperaService.tomarOferta(
            funcion.id,
            credenciales.id,
            credenciales.token
          );
          if (asientoOfertado) {
            this.asientosService.registrarReservaActiva(funcion.id, asientoOfertado);
            this.asientoOfertaListaEspera.set(asientoOfertado);
            this.mensajeCompra.set(`La butaca ${asientoOfertado} quedó reservada para vos. Tenés 15 minutos para continuar la compra.`);
          }
        } catch (error) {
          this.errorCompra.set(error instanceof Error ? error.message : 'No se pudo recuperar la butaca ofrecida.');
        }
      }

      if (ventaCerrada && !this.asientoOfertaListaEspera()) {
        this.funcion.set(null);
        throw new Error(ventaCerrada);
      }

      this.canalRealtime = this.asientosService.suscribir(funcionId, (estado, eliminado) => {
        if (!estado) return;
        const estados = { ...this.estadosAsientos() };
        if (eliminado) {
          delete estados[estado.asientoId];
          this.seleccionados.update((actuales) => actuales.filter((id) => id !== estado.asientoId));
        } else {
          estados[estado.asientoId] = estado;
          if (estado.sesionId !== this.asientosService.sesionId) {
            this.seleccionados.update((actuales) => actuales.filter((id) => id !== estado.asientoId));
          }
        }
        this.estadosAsientos.set(estados);
      });

      const estados = await this.asientosService.obtenerEstado(funcionId);
      const mapaEstados = Object.fromEntries(estados.map((estado) => [estado.asientoId, estado]));
      const asientoOferta = this.asientoOfertaListaEspera();
      if (asientoOferta) {
        // Asegura que la butaca ofertada aparezca seleccionada para esta sesión,
        // aunque el primer snapshot de Realtime haya llegado antes de refrescar.
        mapaEstados[asientoOferta] = {
          funcionId,
          asientoId: asientoOferta,
          sesionId: this.asientosService.sesionId,
          estado: 'reservado',
          expiraEn: new Date(Date.now() + 15 * 60_000).toISOString(),
        };
      }
      this.estadosAsientos.set(mapaEstados);
      this.realtimeDisponible.set(true);
      this.seleccionados.set([...new Set([
        ...estados
        .filter((estado) => estado.sesionId === this.asientosService.sesionId && estado.estado === 'reservado' && this.estaVigente(estado))
        .map((estado) => estado.asientoId),
        ...(asientoOferta ? [asientoOferta] : []),
      ])]);

      if (asientoOferta) {
        await this.continuarConOfertaListaEspera(funcion, sala, asientoOferta);
      }
    } catch (error) {
      this.errorCompra.set(error instanceof Error ? error.message : 'No se pudo cargar la función.');
    } finally {
      this.cargandoCompra.set(false);
    }
  }

  private async continuarConOfertaListaEspera(funcion: Funcion, sala: Sala, asientoId: string): Promise<void> {
    const asiento = sala.filas
      .flatMap((fila) => [...fila.bloque1, ...fila.bloque2, ...fila.bloque3])
      .find((item) => item.id === asientoId);

    if (!asiento || typeof sessionStorage === 'undefined') return;

    const totalEntradas = this.salaService.calcularPrecioAsiento(asiento.tipo, Number(funcion.precioVigente ?? funcion.precio ?? 0));
    sessionStorage.setItem('cinetp_compra_actual', JSON.stringify({
      funcionId: funcion.id,
      peliculaId: funcion.peliculaId,
      peliculaTitulo: funcion.peliculaTitulo,
      salaNombre: funcion.salaNombre || sala.nombre,
      inicio: funcion.inicio,
      formato: funcion.formato,
      idioma: funcion.idioma,
      precioUnitario: funcion.precioVigente ?? funcion.precio,
      asientos: [asiento.id],
      totalEntradas,
    }));

    await this.router.navigate(['/candy'], { queryParams: { funcionId: funcion.id } });
  }

  private estaVigente(estado: EstadoAsientoFuncion): boolean {
    return !estado.expiraEn || new Date(estado.expiraEn).getTime() > this.ahora();
  }

  estadoAsiento(asiento: Asiento): 'disponible' | 'seleccionado' | 'ocupado' | 'vendido' {
    return this.estadoAsientoPorId(asiento.id);
  }

  private estadoAsientoPorId(asientoId: string): 'disponible' | 'seleccionado' | 'ocupado' | 'vendido' {
    const estado = this.estadosAsientos()[asientoId];
    if (!estado || (estado.estado === 'reservado' && !this.estaVigente(estado))) return 'disponible';
    if (estado.estado === 'vendido') return 'vendido';
    if (estado.sesionId === this.asientosService.sesionId) return 'seleccionado';
    return 'ocupado';
  }

  async alternarAsiento(asiento: Asiento): Promise<void> {
    const funcion = this.funcion();
    if (!funcion || this.procesandoAsiento()) return;
    if (this.asientoOfertaListaEspera() === asiento.id) {
      this.mensajeCompra.set(`La butaca ${asiento.id} está reservada exclusivamente para vos por 15 minutos. Continuá la compra para conservarla.`);
      return;
    }
    this.errorCompra.set('');
    const estado = this.estadoAsiento(asiento);
    if (estado === 'vendido' || estado === 'ocupado') {
      this.errorCompra.set('Ese asiento ya no está disponible.');
      return;
    }

    this.procesandoAsiento.set(asiento.id);
    try {
      if (estado === 'seleccionado') {
        await this.asientosService.liberar(funcion.id, asiento.id);
        this.seleccionados.update((actuales) => actuales.filter((id) => id !== asiento.id));
        const nuevosEstados = { ...this.estadosAsientos() };
        delete nuevosEstados[asiento.id];
        this.estadosAsientos.set(nuevosEstados);
      } else {
        const reservado = await this.asientosService.reservar(funcion.id, asiento.id);
        if (!reservado) {
          this.errorCompra.set('Alguien acaba de elegir ese asiento. Selecciona otro.');
          await this.recargarEstados();
          return;
        }

        const estadoPropio: EstadoAsientoFuncion = {
          funcionId: funcion.id,
          asientoId: asiento.id,
          sesionId: this.asientosService.sesionId,
          estado: 'reservado',
          expiraEn: new Date(Date.now() + 10 * 60_000).toISOString(),
        };
        this.estadosAsientos.update((actuales) => ({ ...actuales, [asiento.id]: estadoPropio }));
        this.seleccionados.update((actuales) => [...new Set([...actuales, asiento.id])]);
      }
    } catch (error) {
      this.errorCompra.set(error instanceof Error ? error.message : 'No se pudo reservar el asiento.');
    } finally {
      this.procesandoAsiento.set(null);
    }
  }

  async comprarAsientos(): Promise<void> {
    const funcion = this.funcion();
    const asientos = this.asientosElegidos.map((asiento) => asiento.id);
    if (!funcion || !asientos.length || this.procesandoAsiento()) return;

    this.procesandoAsiento.set('comprar');
    this.errorCompra.set('');
    this.mensajeCompra.set('');
    try {
      const cantidad = await this.asientosService.confirmar(funcion.id, asientos);
      this.seleccionados.set([]);
      await this.recargarEstados();
      if (funcion.peliculaId) {
        await this.peliculasService.incrementarBoletosVendidos(funcion.peliculaId, cantidad);
      }
      this.mensajeCompra.set(`Reserva confirmada: ${cantidad} asiento(s). Ahora figuran ocupados para esta función.`);
    } catch (error) {
      this.errorCompra.set(error instanceof Error ? error.message : 'No se pudo completar la reserva.');
      await this.recargarEstados();
    } finally {
      this.procesandoAsiento.set(null);
    }
  }

  private async recargarEstados(): Promise<void> {
    const funcion = this.funcion();
    if (!funcion) return;
    try {
      const estados = await this.asientosService.obtenerEstado(funcion.id);
      this.estadosAsientos.set(Object.fromEntries(estados.map((estado) => [estado.asientoId, estado])));
    } catch (error) {
      this.errorCompra.set(error instanceof Error ? error.message : 'No se pudo actualizar el mapa.');
    }
  }

  asientoDeshabilitado(asiento: Asiento): boolean {
    return !this.esModoCompra() || !this.realtimeDisponible() || !!this.procesandoAsiento() ||
      this.asientoOfertaListaEspera() === asiento.id ||
      ['ocupado', 'vendido'].includes(this.estadoAsiento(asiento));
  }

  continuarAlCandy(): void {
    const funcion = this.funcion();
    const asientos = this.asientosElegidos;
    if (!funcion || !asientos.length || this.procesandoAsiento()) return;

    if (typeof sessionStorage !== 'undefined') {
      const contextoCompra = {
        funcionId: funcion.id,
        peliculaId: funcion.peliculaId,
        peliculaTitulo: funcion.peliculaTitulo,
        salaNombre: funcion.salaNombre || this.sala()?.nombre,
        inicio: funcion.inicio,
        formato: funcion.formato,
        idioma: funcion.idioma,
        precioUnitario: funcion.precioVigente ?? funcion.precio,
        asientos: asientos.map((a) => a.id),
        totalEntradas: this.totalCompra,
      };
      sessionStorage.setItem('cinetp_compra_actual', JSON.stringify(contextoCompra));
    }

    this.router.navigate(['/candy'], {
      queryParams: { funcionId: funcion.id },
    });
  }

  get asientosElegidos(): Asiento[] {
    const ids = new Set(this.seleccionados().filter((id) => this.estadoAsientoPorId(id) === 'seleccionado'));
    return (this.sala()?.filas || []).flatMap((fila) => [...fila.bloque1, ...fila.bloque2, ...fila.bloque3])
      .filter((asiento) => ids.has(asiento.id));
  }

  get cantidadAsientosDisponibles(): number {
    return (this.sala()?.filas || [])
      .flatMap((fila) => [...fila.bloque1, ...fila.bloque2, ...fila.bloque3])
      .filter((asiento) => !['ocupado', 'vendido'].includes(this.estadoAsientoPorId(asiento.id)))
      .length;
  }

  precioAsiento(asiento: Asiento): number {
    const base = Number(this.funcion()?.precioVigente ?? this.funcion()?.precio ?? 0);
    return this.salaService.calcularPrecioAsiento(asiento.tipo, base);
  }

  get totalCompra(): number {
    return this.asientosElegidos.reduce((total, asiento) => {
      return total + this.precioAsiento(asiento);
    }, 0);
  }

  formatearInicio(inicio: string): string {
    const fecha = new Date(inicio);
    return Number.isNaN(fecha.getTime())
      ? inicio
      : fecha.toLocaleString('es-AR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  }

  volverACartelera(): void {
    this.router.navigate(['/home']);
  }
}
