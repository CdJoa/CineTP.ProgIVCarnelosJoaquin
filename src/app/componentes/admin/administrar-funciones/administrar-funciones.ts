import { Component, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormGroup, ReactiveFormsModule } from '@angular/forms';
import { Funcion, EstadoFuncion } from '../../../models/funcion';
import { TipoFila } from '../../../models/sala';
import { Pelicula } from '../../../models/pelicula';
import { Sala } from '../../../models/sala';
import { FuncionesService } from '../../../servicios/funciones';
import { PeliculasService } from '../../../servicios/peliculas';
import { SalaService } from '../../../servicios/sala';
import { ListaEsperaService } from '../../../servicios/lista-espera';
import { ConfirmacionService } from '../../../servicios/confirmacion';
import { AdministrarBase } from '../administrar-base';
import {
  aplicarPorcentaje,
  describirPorcentaje,
  fechaLocalIso,
  formatearFechaCorta,
  preventaConfigurada,
  primerDiaFunciones,
  rangoPreventa,
} from '../../../utils/preventa';
import {
  ESTADOS_FUNCION,
  FORMATOS_FUNCION,
  IDIOMAS_FUNCION,
  crearFormularioFuncion,
} from '../../../validators/funcion';

@Component({
  selector: 'app-administrar-funciones',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule],
  templateUrl: './administrar-funciones.html',
  styleUrl: './administrar-funciones.css',
})
export class AdministrarFunciones extends AdministrarBase<Funcion> {
  private funcionesService = inject(FuncionesService);
  private peliculasService = inject(PeliculasService);
  private salaService = inject(SalaService);
  private listaEsperaService = inject(ListaEsperaService);
  private confirmacion = inject(ConfirmacionService);

  readonly formatosList = FORMATOS_FUNCION;
  readonly idiomasList = IDIOMAS_FUNCION;
  readonly estadosList = ESTADOS_FUNCION;

  funciones = this.items;

  peliculas = signal<Pelicula[]>([]);
  salas = signal<Sala[]>([]);

  filtroPelicula = signal<string>('todas');
  filtroSala = signal<string>('todas');
  filtroEstado = signal<string>('todas');
  conteosListaEspera = signal<Record<string, number>>({});

  funcionAsientosDemo = signal<Funcion | null>(null);
  tipoAsientoDemo = signal<TipoFila>('comun');
  cantidadLiberarDemo = signal(10);
  procesandoAsientosDemo = signal(false);
  mensajeAsientosDemo = signal('');
  errorAsientosDemo = signal('');

  readonly tiposAsientoDemo: { valor: TipoFila; etiqueta: string }[] = [
    { valor: 'comun', etiqueta: 'Común' },
    { valor: 'vip', etiqueta: 'VIP' },
    { valor: 'discapacitado', etiqueta: 'Discapacitado ♿' },
  ];

  abrirGestionAsientosDemo(funcion: Funcion): void {
    this.funcionAsientosDemo.set(funcion);
    this.tipoAsientoDemo.set('comun');
    this.cantidadLiberarDemo.set(10);
    this.mensajeAsientosDemo.set('');
    this.errorAsientosDemo.set('');
  }

  cerrarGestionAsientosDemo(): void {
    if (this.procesandoAsientosDemo()) return;
    this.funcionAsientosDemo.set(null);
  }

  async simularSalaLlena(): Promise<void> {
    const funcion = this.funcionAsientosDemo();
    if (!funcion || this.procesandoAsientosDemo()) return;
    const confirmado = await this.confirmacion.preguntar(
      'Esto ocupará las butacas disponibles en modo DEMO. No crea compras ni ingresos. ¿Continuar?',
      { titulo: 'Simular sala llena', textoAceptar: 'Simular' }
    );
    if (!confirmado) return;

    this.procesandoAsientosDemo.set(true);
    this.errorAsientosDemo.set('');
    this.mensajeAsientosDemo.set('');
    try {
      const agregados = await this.funcionesService.simularSalaLlenaDemo(funcion);
      this.mensajeAsientosDemo.set(
        agregados > 0
          ? `Sala simulada: ${agregados} butacas demo ocupadas. No se registraron ventas.`
          : 'No se agregaron butacas: ya estaban ocupadas o reservadas.'
      );
    } catch (error) {
      this.errorAsientosDemo.set(error instanceof Error ? error.message : 'No se pudo simular la sala.');
    } finally {
      this.procesandoAsientosDemo.set(false);
    }
  }

  async liberarAsientosDemo(): Promise<void> {
    const funcion = this.funcionAsientosDemo();
    const cantidad = Math.floor(Number(this.cantidadLiberarDemo()));
    if (!funcion || this.procesandoAsientosDemo()) return;
    if (!Number.isFinite(cantidad) || cantidad < 1) {
      this.errorAsientosDemo.set('Ingresá una cantidad mayor que cero.');
      return;
    }
    const tipo = this.tipoAsientoDemo();
    const liberar = await this.confirmacion.preguntar(`¿Liberar hasta ${cantidad} butacas demo de tipo ${tipo}?`, {
      titulo: 'Liberar butacas demo',
      textoAceptar: 'Liberar',
    });
    if (!liberar) return;

    this.procesandoAsientosDemo.set(true);
    this.errorAsientosDemo.set('');
    this.mensajeAsientosDemo.set('');
    try {
      const liberados = await this.funcionesService.liberarAsientosDemo(funcion, cantidad, tipo);
      this.mensajeAsientosDemo.set(
        liberados > 0
          ? `Se liberaron ${liberados} butacas demo.`
          : `No había butacas demo ocupadas de tipo ${tipo} para liberar.`
      );
    } catch (error) {
      this.errorAsientosDemo.set(error instanceof Error ? error.message : 'No se pudieron liberar las butacas.');
    } finally {
      this.procesandoAsientosDemo.set(false);
    }
  }

  esPeliculaPreventa(peliculaId: string | undefined): boolean {
    if (!peliculaId) return false;
    // Para el admin cuenta la preventa configurada, aunque todavía no haya abierto la venta.
    return preventaConfigurada(this.obtenerPelicula(peliculaId));
  }

  /** Resumen de la preventa de la película para mostrar debajo del precio, o null si no tiene. */
  textoPreventa(peliculaId: string | undefined, precio: number | string | undefined): string | null {
    const pelicula = this.obtenerPelicula(peliculaId);
    const rango = rangoPreventa(pelicula?.fechaEstreno);
    if (!pelicula || !rango || !preventaConfigurada(pelicula)) return null;
    const pct = Number(pelicula.preventaPorcentaje || 0);
    const precioNormal = Number(precio || 0);
    return `Película con preventa (${describirPorcentaje(pct)}) del ${formatearFechaCorta(rango.desde)} al ${formatearFechaCorta(rango.hasta)}: las entradas vendidas esos días se cobran $${aplicarPorcentaje(precioNormal, pct)} y desde el estreno (${formatearFechaCorta(rango.estreno)}) $${precioNormal}.`;
  }

  obtenerPelicula(peliculaId: string | undefined): Pelicula | undefined {
    if (!peliculaId) return undefined;
    return this.peliculas().find((item) => item.id === peliculaId);
  }

  /** Primer día en que se pueden programar funciones de la película (el estreno, o hoy si ya pasó). */
  fechaMinimaPelicula(peliculaId: string | undefined): string {
    return primerDiaFunciones(this.obtenerPelicula(peliculaId));
  }

  /** Aviso de desde cuándo se pueden programar funciones, o null si es desde hoy. */
  avisoPrimerDia(peliculaId: string | undefined): string | null {
    const pelicula = this.obtenerPelicula(peliculaId);
    const primerDia = this.fechaMinimaPelicula(peliculaId);
    if (!pelicula || primerDia <= this.minFechaActual) return null;
    const preventa = preventaConfigurada(pelicula) ? ', hasta ese día corre la preventa' : '';
    return `Las funciones de esta película empiezan el ${formatearFechaCorta(primerDia)} (estreno${preventa}). No se pueden programar antes.`;
  }

  onAutoFormPeliculaOrPreventaChange(): void {
    const pId = this.autoForm.get('peliculaId')?.value;
    if (!pId) return;
    const fInicio = this.fechaMinimaPelicula(pId);
    const finDate = new Date(`${fInicio}T00:00:00`);
    finDate.setDate(finDate.getDate() + 15);
    this.autoForm.patchValue({
      fechaInicio: fInicio,
      fechaFin: fechaLocalIso(finDate),
    });
  }

  onEditFormPeliculaOrPreventaChange(): void {
    const pId = this.editForm.get('peliculaId')?.value;
    if (!pId) return;
    const minima = this.fechaMinimaPelicula(pId);
    const actual = this.editForm.get('fecha')?.value;
    if (!actual || actual < minima) {
      this.editForm.patchValue({ fecha: minima });
    }
    this.onFechaOrSalaChange();
  }

  // Estado y Formulario para Generación Automática
  modoAutoGeneracion = signal<boolean>(false);
  autoForm: FormGroup = this.fb.group({
    peliculaId: ['', []],
    fechaInicio: [this.minFechaActual],
    fechaFin: [this.minFechaActual],
    turnoMañana: [true],
    turnoTarde: [true],
    turnoNoche: [true],
    diaLunes: [true],
    diaMartes: [true],
    diaMiercoles: [true],
    diaJueves: [true],
    diaViernes: [true],
    diaSabado: [true],
    diaDomingo: [true],
    prioridad: ['alta' as 'alta' | 'media' | 'baja'],
    precio: [5000],
    esPreventa: [false],
  });

  editForm: FormGroup = crearFormularioFuncion(this.fb);

  readonly opcionesHora: string[] = (() => {
    const lista: string[] = [];
    const pad = (n: number) => n.toString().padStart(2, '0');
    for (let h = 0; h < 24; h++) {
      for (let m = 0; m < 60; m += 15) {
        lista.push(`${pad(h)}:${pad(m)}`);
      }
    }
    return lista;
  })();

  get peliculaId() { return this.editForm.get('peliculaId'); }
  get salaId() { return this.editForm.get('salaId'); }
  get fecha() { return this.editForm.get('fecha'); }
  get hora() { return this.editForm.get('hora'); }
  get inicio() { return this.editForm.get('inicio'); }
  get precio() { return this.editForm.get('precio'); }
  get esPreventa() { return this.editForm.get('esPreventa'); }
  get formato() { return this.editForm.get('formato'); }
  get idioma() { return this.editForm.get('idioma'); }
  get estado() { return this.editForm.get('estado'); }

  get inicioValue(): string {
    const f = this.fecha?.value;
    const h = this.hora?.value;
    if (!f || !h) return '';
    const d = new Date(`${f}T${h}:00`);
    if (isNaN(d.getTime())) return `${f}T${h}`;
    return d.toISOString();
  }

  get minFechaActual(): string {
    const ahora = new Date();
    const pad = (n: number) => n.toString().padStart(2, '0');
    return `${ahora.getFullYear()}-${pad(ahora.getMonth() + 1)}-${pad(ahora.getDate())}`;
  }

  get funcionesFiltradas(): Funcion[] {
    let lista = this.funciones();
    const pelId = this.filtroPelicula();
    const salId = this.filtroSala();
    const est = this.filtroEstado();

    if (pelId !== 'todas') {
      lista = lista.filter((f) => f.peliculaId === pelId);
    }
    if (salId !== 'todas') {
      lista = lista.filter((f) => f.salaId === salId);
    }
    if (est !== 'todas') {
      lista = lista.filter((f) => f.estado === est);
    }

    return lista;
  }

  get finEstimadoTexto(): string {
    const inicioVal = this.inicioValue;
    const pelIdVal = this.peliculaId?.value;
    if (!inicioVal || !pelIdVal) return '';

    const pelicula = this.peliculas().find((p) => p.id === pelIdVal);
    const duracion = pelicula?.duracion || 120;
    const finIso = this.funcionesService.calcularFin(inicioVal, duracion);
    if (!finIso) return '';

    const finDate = new Date(finIso);
    const horaFin = finDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const fechaFin = finDate.toLocaleDateString();

    return `Fin estimado: ${fechaFin} ${horaFin} (${duracion} min película + 30 min limpieza/preparación)`;
  }

  esHoraBloqueada(h: string): boolean {
    const fVal = this.fecha?.value;
    const sId = this.salaId?.value;
    const pId = this.peliculaId?.value;

    if (!fVal || !sId || !h) return false;

    const candInicioMs = new Date(`${fVal}T${h}:00`).getTime();
    if (isNaN(candInicioMs)) return false;

    if (candInicioMs < new Date().getTime() - 60000) {
      return true;
    }

    const pelicula = this.peliculas().find((p) => p.id === pId);
    const duracionPeli = pelicula?.duracion || 120;
    const duracionTotalMs = (duracionPeli + 30) * 60 * 1000;
    const candFinMs = candInicioMs + duracionTotalMs;

    const idEditando = this.modoModal() === 'editar' ? this.itemEditando()?.id : undefined;

    const funcionesSala = this.funciones().filter(
      (f) => f.salaId === sId && f.estado === 'programada' && f.id !== idEditando
    );

    for (const f of funcionesSala) {
      const inicioExistenteMs = new Date(f.inicio).getTime();
      const finIso = f.fin || this.funcionesService.calcularFin(f.inicio, f.duracionPelicula || 120);
      const finExistenteMs = new Date(finIso).getTime();

      if (candInicioMs < finExistenteMs && candFinMs > inicioExistenteMs) {
        return true;
      }
    }

    return false;
  }

  get formatoDeSalaSeleccionada(): string {
    const selectedSalaId = this.salaId?.value;
    const sala = this.salas().find((s) => s.id === selectedSalaId);
    return sala?.formato || '2D';
  }

  onFechaOrSalaChange(): void {
    const sId = this.salaId?.value;
    const sala = this.salas().find((s) => s.id === sId);
    if (sala) {
      this.editForm.patchValue({ formato: sala.formato });
    }

    const currentH = this.hora?.value;
    if (this.esHoraBloqueada(currentH)) {
      const primeraDisponible = this.opcionesHora.find((h) => !this.esHoraBloqueada(h));
      if (primeraDisponible) {
        this.editForm.patchValue({ hora: primeraDisponible });
      }
    }
  }

  onSalaChange(): void {
    this.onFechaOrSalaChange();
  }

  protected override async cargarData(): Promise<Funcion[]> {
    const [peliList, salaList] = await Promise.all([
      this.peliculasService.obtenerPeliculas().catch(() => []),
      this.salaService.obtenerSalas().catch(() => []),
    ]);

    this.peliculas.set(peliList);
    this.salas.set(salaList);

    try {
      this.conteosListaEspera.set(await this.listaEsperaService.obtenerConteos());
    } catch (error) {
      console.warn('No se pudieron cargar los conteos de lista de espera:', error);
      this.conteosListaEspera.set({});
    }

    return this.funcionesService.obtenerFuncionesCompleta();
  }

  protected override crearData(payload: any): Promise<Funcion> {
    const inicioDate = new Date(`${payload.fecha}T${payload.hora}:00`);
    payload.inicio = inicioDate.toISOString();
    payload.estado = 'programada';
    if (inicioDate.getTime() < new Date().getTime() - 60000) {
      throw new Error('No se pueden programar funciones en fechas u horas pasadas.');
    }
    if (this.esHoraBloqueada(payload.hora)) {
      throw new Error('El horario seleccionado no está disponible en esta sala.');
    }
    const pelicula = this.peliculas().find((p) => p.id === payload.peliculaId);
    const duracion = pelicula?.duracion || 120;
    const sala = this.salas().find((s) => s.id === payload.salaId);
    if (sala) {
      payload.formato = sala.formato;
    }
    return this.funcionesService.crearFuncionConValidacion(payload, duracion);
  }

  protected override async actualizarData(id: string, payload: any): Promise<Funcion> {
    const funcionActual = this.funciones().find((item) => item.id === id);
    if (funcionActual?.estado === 'cancelada' && payload.estado === 'programada') {
      throw new Error('Una función cancelada no se puede reactivar porque ya se acreditó a sus compradores. Crea una función nueva.');
    }
    if (payload.estado === 'cancelada' && funcionActual?.estado === 'programada') {
      // También desde el formulario de edición: una función que ya empezó no se suspende
      if (this.yaComenzo(funcionActual)) {
        throw new Error('Esta función ya comenzó: no se puede suspender ni acreditar a los compradores.');
      }
      if (!(await this.confirmarSuspension(funcionActual))) throw new Error('Cancelación no confirmada.');
      const resultado = await this.funcionesService.cancelarFuncionPorAdmin(funcionActual);
      this.mensajeExito.set(
        `Función cancelada. ${resultado.comprasCanceladas} compras canceladas, ${resultado.usuariosNotificados} compradores notificados y $${resultado.creditoTotal} acreditados.`
      );
      return { ...funcionActual, estado: 'cancelada' };
    }
    if (payload.fecha && payload.hora) {
      const inicioDate = new Date(`${payload.fecha}T${payload.hora}:00`);
      payload.inicio = inicioDate.toISOString();
    }
    if (payload.inicio && new Date(payload.inicio).getTime() < new Date().getTime() - 60000) {
      throw new Error('No se pueden programar funciones en fechas u horas pasadas.');
    }
    if (payload.hora && this.esHoraBloqueada(payload.hora)) {
      throw new Error('El horario seleccionado no está disponible en esta sala.');
    }
    const pelicula = this.peliculas().find((p) => p.id === payload.peliculaId);
    const duracion = pelicula?.duracion || 120;
    const sala = this.salas().find((s) => s.id === payload.salaId);
    if (sala) {
      payload.formato = sala.formato;
    }
    return this.funcionesService.actualizarFuncionConValidacion(id, payload, duracion);
  }

  protected override mapearFormulario(funcion: Funcion): Record<string, any> {
    let fVal = '';
    let hVal = '12:00';
    if (funcion.inicio) {
      const d = new Date(funcion.inicio);
      if (!isNaN(d.getTime())) {
        const pad = (n: number) => n.toString().padStart(2, '0');
        fVal = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

        const minutes = d.getMinutes();
        const roundedMin = Math.round(minutes / 15) * 15;
        let hours = d.getHours();
        let finalMin = roundedMin;
        if (finalMin === 60) {
          finalMin = 0;
          hours = (hours + 1) % 24;
        }
        hVal = `${pad(hours)}:${pad(finalMin)}`;
      }
    }

    const sala = this.salas().find((s) => s.id === funcion.salaId);
    const formatoCalculado = sala?.formato || funcion.formato || '2D';

    return {
      peliculaId: funcion.peliculaId,
      salaId: funcion.salaId,
      fecha: fVal,
      hora: hVal,
      inicio: funcion.inicio,
      precio: funcion.precio,
      esPreventa: funcion.esPreventa || false,
      formato: formatoCalculado,
      idioma: funcion.idioma || 'español',
      estado: funcion.estado || 'programada',
    };
  }

  protected override onFormularioReset(): void {
    const defaultPelicula = this.peliculas()[0]?.id || '';
    const defaultSalaObj = this.salas()[0];
    const defaultSala = defaultSalaObj?.id || '';
    const defaultFormato = defaultSalaObj?.formato || '2D';

    const ahora = new Date();
    let min = ahora.getMinutes();
    let hrs = ahora.getHours();
    const rem = min % 15;
    if (rem !== 0) {
      min += 15 - rem;
      if (min >= 60) {
        min = 0;
        hrs = (hrs + 1) % 24;
      }
    }
    const pad = (n: number) => n.toString().padStart(2, '0');
    const fDefault = `${ahora.getFullYear()}-${pad(ahora.getMonth() + 1)}-${pad(ahora.getDate())}`;
    let hDefault = `${pad(hrs)}:${pad(min)}`;
    const inicioIso = new Date(`${fDefault}T${hDefault}:00`).toISOString();

    this.editForm.patchValue({
      peliculaId: defaultPelicula,
      salaId: defaultSala,
      fecha: fDefault,
      hora: hDefault,
      inicio: inicioIso,
      precio: 5000,
      esPreventa: false,
      formato: defaultFormato,
      idioma: 'español',
      estado: 'programada',
    });

    const primeraDisponible = this.opcionesHora.find((h) => !this.esHoraBloqueada(h)) || hDefault;
    this.editForm.patchValue({ hora: primeraDisponible });
  }

  protected override onFormularioCargado(_item: Funcion): void {
    this.onFechaOrSalaChange();
  }

  override async guardarCambios(): Promise<void> {
    const modo = this.modoModal();
    if (!modo) return;

    if (!this.esValidoFormulario()) {
      this.editForm.markAllAsTouched();
      return;
    }

    this.guardando.set(true);
    this.mensajeError.set(null);

    try {
      const payload = this.obtenerPayload();

      if (modo === 'crear') {
        const itemCreado = await this.crearData(payload);

        // Reset room filter if it would hide the newly created function
        if (this.filtroSala() !== 'todas' && this.filtroSala() !== itemCreado.salaId) {
          this.filtroSala.set('todas');
        }
        if (this.filtroPelicula() !== 'todas' && this.filtroPelicula() !== itemCreado.peliculaId) {
          this.filtroPelicula.set('todas');
        }
        if (this.filtroEstado() !== 'todas' && this.filtroEstado() !== itemCreado.estado) {
          this.filtroEstado.set('todas');
        }

        this.items.set([itemCreado, ...this.items()]);
        this.itemSeleccionado.set(itemCreado);
      } else {
        const itemActual = this.itemEditando();
        if (!itemActual) return;
        const itemActualizado = await this.actualizarData(itemActual.id, payload);

        this.items.set(
          this.items().map((item) => (item.id === itemActualizado.id ? itemActualizado : item))
        );

        if (this.itemSeleccionado()?.id === itemActualizado.id) {
          this.itemSeleccionado.set(itemActualizado);
        }
      }

      this.guardando.set(false);
      this.cerrarEdicion();
      this.onFechaOrSalaChange();
      await this.cargarItems();
    } catch (err) {
      this.guardando.set(false);
      this.mensajeError.set(
        err instanceof Error ? err.message : 'Error al procesar la solicitud.'
      );
    }
  }

  /** Pide confirmación antes de suspender una función completa (acredita y notifica a todos). */
  private confirmarSuspension(funcion: Funcion): Promise<boolean> {
    return this.confirmacion.preguntar(
      `Se cancelará toda la función de "${funcion.peliculaTitulo}" (${this.formatearFechaHora(funcion.inicio)}). ` +
        'Las compras confirmadas recibirán crédito por el total abonado (incluido Candy), se liberarán las butacas ' +
        'y se notificará a los compradores. Esta acción no se puede deshacer.',
      { titulo: 'Suspender función', textoAceptar: 'Suspender y acreditar', textoCancelar: 'Volver', peligro: true }
    );
  }

  /** La función ya arrancó: no se puede suspender ni acreditar (el público ya entró o no fue). */
  yaComenzo(funcion: Funcion): boolean {
    return new Date(funcion.inicio).getTime() <= Date.now();
  }

  /**
   * Estado para mostrar en la tarjeta. En la base las funciones pasadas siguen como
   * 'programada', así que acá se muestra "En curso" o "Finalizada" según la hora.
   */
  estadoVisible(funcion: Funcion): string {
    if (funcion.estado !== 'programada' || !this.yaComenzo(funcion)) return funcion.estado;
    const fin = funcion.fin ? new Date(funcion.fin).getTime() : NaN;
    return !isNaN(fin) && fin > Date.now() ? 'en curso' : 'finalizada';
  }

  async cambiarEstado(funcion: Funcion, nuevoEstado: EstadoFuncion): Promise<void> {
    if (funcion.estado === 'cancelada' && nuevoEstado === 'programada') {
      this.mensajeError.set('Una función cancelada no se puede reactivar porque ya se acreditó a sus compradores. Crea una función nueva.');
      return;
    }
    if (nuevoEstado === 'cancelada' && this.yaComenzo(funcion)) {
      this.mensajeError.set('Esta función ya comenzó: no se puede suspender ni acreditar a los compradores.');
      return;
    }
    try {
      this.guardando.set(true);
      let actualizada: Funcion;
      if (nuevoEstado === 'cancelada') {
        if (!(await this.confirmarSuspension(funcion))) return;
        const resultado = await this.funcionesService.cancelarFuncionPorAdmin(funcion);
        this.mensajeExito.set(
          `Función cancelada. ${resultado.comprasCanceladas} compras canceladas, ${resultado.usuariosNotificados} compradores notificados y $${resultado.creditoTotal} acreditados.`
        );
        actualizada = { ...funcion, estado: 'cancelada' };
      } else {
        actualizada = await this.funcionesService.cambiarEstadoFuncion(funcion, nuevoEstado);
      }
      this.items.set(
        this.items().map((f) => (f.id === actualizada.id ? { ...f, estado: nuevoEstado } : f))
      );
    } catch (err) {
      this.mensajeError.set(err instanceof Error ? err.message : 'Error al cambiar estado de función.');
    } finally {
      this.guardando.set(false);
    }
  }

  formatearFechaHora(isoString: string): string {
    if (!isoString) return '-';
    const date = new Date(isoString);
    if (isNaN(date.getTime())) return isoString;
    return date.toLocaleString([], {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  async borrarFuncion(funcion: Funcion): Promise<void> {
    if (funcion.estado === 'programada') {
      this.mensajeError.set('No se puede borrar una función programada. Cancélala primero para acreditar a sus compradores.');
      return;
    }
    const confirmacion = await this.confirmacion.preguntar(
      `¿Estás seguro de que deseas borrar la función de "${funcion.peliculaTitulo}" (${this.formatearFechaHora(funcion.inicio)})?`,
      { titulo: 'Borrar función', textoAceptar: 'Borrar', peligro: true }
    );
    if (!confirmacion) return;

    try {
      this.guardando.set(true);
      await this.funcionesService.eliminarFuncion(funcion);
      this.items.set(this.items().filter((f) => f.id !== funcion.id));
      if (this.itemSeleccionado()?.id === funcion.id) {
        this.itemSeleccionado.set(null);
      }
    } catch (err) {
      console.error('Error al borrar función:', err);
      this.mensajeError.set(
        err instanceof Error ? err.message : 'Error al borrar la función.'
      );
    } finally {
      this.guardando.set(false);
    }
  }

  abrirAutoGeneracion(): void {
    const defaultPeliObj = this.peliculas()[0];
    const defaultPeli = defaultPeliObj?.id || '';

    const hoy = new Date();
    const pad = (n: number) => n.toString().padStart(2, '0');

    const fInicio = `${hoy.getFullYear()}-${pad(hoy.getMonth() + 1)}-${pad(hoy.getDate())}`;
    const fecha15Dias = new Date(hoy.getTime() + 15 * 24 * 60 * 60 * 1000);
    const fFin = `${fecha15Dias.getFullYear()}-${pad(fecha15Dias.getMonth() + 1)}-${pad(fecha15Dias.getDate())}`;

    this.autoForm.patchValue({
      peliculaId: defaultPeli,
      fechaInicio: fInicio,
      fechaFin: fFin,
      turnoMañana: true,
      turnoTarde: true,
      turnoNoche: true,
      prioridad: 'alta',
      precio: 5000,
      esPreventa: false,
    });
    this.onAutoFormPeliculaOrPreventaChange();
    this.mensajeError.set(null);
    this.mensajeExito.set(null);
    this.modoAutoGeneracion.set(true);
  }

  cerrarAutoGeneracion(): void {
    this.modoAutoGeneracion.set(false);
  }

  seleccionarTodosDias(seleccionado: boolean): void {
    this.autoForm.patchValue({
      diaLunes: seleccionado,
      diaMartes: seleccionado,
      diaMiercoles: seleccionado,
      diaJueves: seleccionado,
      diaViernes: seleccionado,
      diaSabado: seleccionado,
      diaDomingo: seleccionado,
    });
  }

  seleccionarDiasHabiles(): void {
    this.autoForm.patchValue({
      diaLunes: true,
      diaMartes: true,
      diaMiercoles: true,
      diaJueves: true,
      diaViernes: true,
      diaSabado: false,
      diaDomingo: false,
    });
  }

  seleccionarFinde(): void {
    this.autoForm.patchValue({
      diaLunes: false,
      diaMartes: false,
      diaMiercoles: false,
      diaJueves: false,
      diaViernes: false,
      diaSabado: true,
      diaDomingo: true,
    });
  }

  async ejecutarAutoGeneracion(): Promise<void> {
    const val = this.autoForm.value;
    if (!val.peliculaId) {
      this.mensajeError.set('Debes seleccionar una película.');
      return;
    }
    if (!val.fechaInicio || !val.fechaFin) {
      this.mensajeError.set('Debes seleccionar el rango de fechas.');
      return;
    }
    const primerDia = this.fechaMinimaPelicula(val.peliculaId);
    if (val.fechaInicio < primerDia) {
      this.mensajeError.set(
        this.avisoPrimerDia(val.peliculaId) || `La fecha de inicio no puede ser anterior al ${formatearFechaCorta(primerDia)}.`
      );
      return;
    }
    if (val.fechaFin < val.fechaInicio) {
      this.mensajeError.set('La fecha "hasta" no puede ser anterior a la fecha "desde".');
      return;
    }

    const turnosSeleccionados: ('mañana' | 'tarde' | 'noche')[] = [];
    if (val.turnoMañana) turnosSeleccionados.push('mañana');
    if (val.turnoTarde) turnosSeleccionados.push('tarde');
    if (val.turnoNoche) turnosSeleccionados.push('noche');

    if (turnosSeleccionados.length === 0) {
      this.mensajeError.set('Debes seleccionar al menos un turno (Mañana, Tarde o Noche).');
      return;
    }

    const diasSeleccionados: number[] = [];
    if (val.diaDomingo) diasSeleccionados.push(0);
    if (val.diaLunes) diasSeleccionados.push(1);
    if (val.diaMartes) diasSeleccionados.push(2);
    if (val.diaMiercoles) diasSeleccionados.push(3);
    if (val.diaJueves) diasSeleccionados.push(4);
    if (val.diaViernes) diasSeleccionados.push(5);
    if (val.diaSabado) diasSeleccionados.push(6);

    if (diasSeleccionados.length === 0) {
      this.mensajeError.set('Debes seleccionar al menos un día de la semana.');
      return;
    }

    this.guardando.set(true);
    this.mensajeError.set(null);
    this.mensajeExito.set(null);

    try {
      const funcionesActualizadas = await this.funcionesService.generarFuncionesAutomaticas({
        peliculaId: val.peliculaId,
        fechaInicio: val.fechaInicio,
        fechaFin: val.fechaFin,
        turnos: turnosSeleccionados,
        diasSemana: diasSeleccionados,
        prioridad: val.prioridad,
        precio: Number(val.precio || 5000),
        esPreventa: Boolean(val.esPreventa),
      });

      this.items.set(funcionesActualizadas);
      this.mensajeExito.set('¡Funciones automáticas generadas exitosamente con varianza de formato e idioma!');
      this.guardando.set(false);
      setTimeout(() => {
        this.cerrarAutoGeneracion();
        this.mensajeExito.set(null);
      }, 1500);
    } catch (err) {
      this.guardando.set(false);
      this.mensajeError.set(
        err instanceof Error ? err.message : 'Error al generar funciones automáticas.'
      );
    }
  }
}
