/**
 * Requerimientos de la cartelera.
 *  - Mail 16/01: reseñas con estrellas y comentario corto, visibles antes de comprar; puntuación
 *    promedio; las 3 más vendidas primero; buscador que filtra por género (varios por película).
 *  - Mail 28/02: ingreso de fechas sin tanto scroll.
 *  - Mail 08/03: sección Próximamente con alerta; preventa 7 días antes del estreno con precio especial
 *    configurable por película; "Mis películas" con pósters, fechas y la calificación propia.
 */
import { TestBed } from '@angular/core/testing';
import { FormBuilder } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { ResenasService } from '../servicios/resenas';
import { AlertasEstrenoService } from '../servicios/alertas-estreno';
import { FuncionesService } from '../servicios/funciones';
import { PeliculasService } from '../servicios/peliculas';
import { Pelicula } from '../models/pelicula';
import { Compra } from '../models/compra';
import { CarteleraComponent } from '../componentes/pelicula/cartelera/cartelera';
import { PerfilComponent } from '../componentes/perfil/perfil';
import { SelectorFecha } from '../componentes/compartidos/selector-fecha/selector-fecha';
import { VentaPreventaPipe } from '../pipes/venta-preventa.pipe';
import { RangoPreventaPipe } from '../pipes/rango-preventa.pipe';
import { crearFormularioPelicula } from '../validators/pelicula';
import {
  aperturaVenta, aperturaVentaFuncion, aplicarPorcentaje, DIAS_PREVENTA, estaEnPreventa, precioVigente,
  preventaConfigurada, ventaFuncionHabilitada, ventaHabilitada,
} from '../utils/preventa';
import { VentaFuncionPipe } from '../pipes/venta-funcion.pipe';
import { MapaSalaComponent } from '../componentes/sala/mapa-sala/mapa-sala';
import { configurarTestBed, diaRelativo, loguear, SupabaseFake } from '../../testing/supabase-fake';

const rutaVacia = { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: new Map(), queryParams: {} } } };

function pelicula(parcial: Partial<Pelicula> = {}): Pelicula {
  return {
    id: 'p', titulo: 'Película', sinopsis: 'Sinopsis', duracion: 100, generos: ['drama'], restriccionEdad: 0,
    puntajeCompra: 0, fechaEstreno: diaRelativo(-30), activa: true, enCartelera: true, boletosVendidos: 0,
    ...parcial,
  };
}

/** Fecha fija a mediodía local para no depender del día en que se corre. */
const HOY = new Date(2026, 10, 25, 12, 0, 0);

describe('Cartelera, reseñas y preventa', () => {
  let fake: SupabaseFake;

  beforeEach(() => {
    fake = configurarTestBed([rutaVacia]);
  });

  describe('Mail 16/01: reseñas y puntuación promedio', () => {
    const base = { peliculaId: 'p1', usuarioId: 'u1', usuarioNombre: 'Ana', comentario: '  ¡Muy buena!  ' };

    it('guarda estrellas y un comentario corto', async () => {
      const r = await TestBed.inject(ResenasService).guardarResena({ ...base, puntos: 4 });
      expect(r).toMatchObject({ peliculaId: 'p1', puntos: 4, comentario: '¡Muy buena!' });
    });

    it('las estrellas van de 0.5 a 5, en pasos de media estrella', async () => {
      const resenas = TestBed.inject(ResenasService);
      expect((await resenas.guardarResena({ ...base, puntos: 9 })).puntos).toBe(5);
      expect((await resenas.guardarResena({ ...base, usuarioId: 'u2', puntos: 0 })).puntos).toBe(0.5);
      expect((await resenas.guardarResena({ ...base, usuarioId: 'u3', puntos: 3.3 })).puntos).toBe(3.5);
    });

    it('cada persona tiene una sola reseña por película: volver a calificar la reemplaza', async () => {
      const resenas = TestBed.inject(ResenasService);
      await resenas.guardarResena({ ...base, puntos: 2 });
      await resenas.guardarResena({ ...base, puntos: 5 });
      const lista = await resenas.obtenerResenasPorPelicula('p1');
      expect(lista).toHaveLength(1);
      expect(lista[0].puntos).toBe(5);
    });

    it('calcula la puntuación promedio y la cantidad de reseñas por película', async () => {
      const resenas = TestBed.inject(ResenasService);
      await resenas.guardarResena({ ...base, usuarioId: 'u1', puntos: 5 });
      await resenas.guardarResena({ ...base, usuarioId: 'u2', puntos: 4 });
      await resenas.guardarResena({ ...base, usuarioId: 'u3', puntos: 2 });
      await resenas.guardarResena({ ...base, peliculaId: 'p2', usuarioId: 'u1', puntos: 1 });
      const mapa = await resenas.obtenerMapaResumenes();
      expect(mapa['p1']).toEqual({ promedio: 3.7, total: 3 });
      expect(mapa['p2']).toEqual({ promedio: 1, total: 1 });
    });

    it('una reseña borrada deja de contar para el promedio', async () => {
      const resenas = TestBed.inject(ResenasService);
      const r = await resenas.guardarResena({ ...base, puntos: 1 });
      await resenas.guardarResena({ ...base, usuarioId: 'u2', puntos: 5 });
      await resenas.eliminarMiResena(r.id, 'p1', 'u1');
      expect((await resenas.obtenerMapaResumenes())['p1']).toEqual({ promedio: 5, total: 1 });
    });
  });

  describe('Mail 16/01: las 3 más vendidas y el buscador', () => {
    let cartelera: CarteleraComponent;

    beforeEach(() => {
      cartelera = TestBed.runInInjectionContext(() => new CarteleraComponent());
      cartelera.peliculas.set([
        pelicula({ id: 'a', titulo: 'Alien', generos: ['terror', 'ciencia_ficcion'], boletosVendidos: 50 }),
        pelicula({ id: 'b', titulo: 'Batman', generos: ['accion'], boletosVendidos: 300 }),
        pelicula({ id: 'c', titulo: 'Coco', generos: ['animacion', 'musical'], boletosVendidos: 120, sinopsis: 'Un viaje musical' }),
        pelicula({ id: 'd', titulo: 'Drácula', generos: ['terror'], boletosVendidos: 200 }),
        pelicula({ id: 'e', titulo: 'Oculta', generos: ['drama'], boletosVendidos: 999, activa: false }),
      ]);
    });

    it('muestra primero las 3 más vendidas, en orden', () => {
      expect(cartelera.topTresVendidas.map((p) => p.id)).toEqual(['b', 'd', 'c']);
    });

    it('las películas ocultas por el admin no aparecen', () => {
      expect(cartelera.peliculasFiltradas.map((p) => p.id)).not.toContain('e');
    });

    it('el buscador filtra por título o sinopsis sin importar mayúsculas', () => {
      cartelera.busqueda.set('BAT');
      expect(cartelera.peliculasFiltradas.map((p) => p.id)).toEqual(['b']);
      cartelera.busqueda.set('musical');
      expect(cartelera.peliculasFiltradas.map((p) => p.id)).toEqual(['c']);
    });

    it('filtra por género, y una película con varios géneros aparece en cada uno', () => {
      cartelera.generoSeleccionado.set('terror');
      expect(cartelera.peliculasFiltradas.map((p) => p.id).sort()).toEqual(['a', 'd']);
      cartelera.generoSeleccionado.set('ciencia_ficcion');
      expect(cartelera.peliculasFiltradas.map((p) => p.id)).toEqual(['a']);
    });

    it('combina el texto con el género', () => {
      cartelera.generoSeleccionado.set('terror');
      cartelera.busqueda.set('drác');
      expect(cartelera.peliculasFiltradas.map((p) => p.id)).toEqual(['d']);
    });

    it('lista los géneros disponibles para elegir', () => {
      expect(cartelera.generosDisponibles).toEqual(expect.arrayContaining(['terror', 'ciencia_ficcion', 'accion', 'animacion', 'musical']));
    });
  });

  describe('Mail 08/03: sección Próximamente', () => {
    it('muestra las películas que todavía no se estrenaron, de la más cercana a la más lejana', () => {
      const cartelera = TestBed.runInInjectionContext(() => new CarteleraComponent());
      cartelera.peliculas.set([
        pelicula({ id: 'lejos', fechaEstreno: diaRelativo(20) }),
        pelicula({ id: 'cerca', fechaEstreno: diaRelativo(10) }),
        pelicula({ id: 'estrenada', fechaEstreno: diaRelativo(-1) }),
      ]);
      expect(cartelera.peliculasProximamente.map((p) => p.id)).toEqual(['cerca', 'lejos']);
    });

    it('una película que todavía no se estrenó no aparece en la cartelera actual', () => {
      const cartelera = TestBed.runInInjectionContext(() => new CarteleraComponent());
      cartelera.peliculas.set([pelicula({ id: 'futura', fechaEstreno: diaRelativo(10) }), pelicula({ id: 'hoy', fechaEstreno: diaRelativo(0) })]);
      expect(cartelera.peliculasFiltradas.map((p) => p.id)).toEqual(['hoy']);
    });

    // No hay en el código una alerta "avisame cuando salgan las entradas" para Próximamente.
    describe('checkbox "Próximamente" del admin', () => {
      const anunciada = (parcial: Partial<Pelicula> = {}) =>
        pelicula({ id: 'nueva', fechaEstreno: diaRelativo(40), proximamente: true, ...parcial });

      it('aparece solo en Próximamente, nunca en la cartelera ni en el top 3', () => {
        const cartelera = TestBed.runInInjectionContext(() => new CarteleraComponent());
        cartelera.peliculas.set([anunciada({ boletosVendidos: 999 }), pelicula({ id: 'normal' })]);
        expect(cartelera.peliculasProximamente.map((p) => p.id)).toEqual(['nueva']);
        expect(cartelera.topTresVendidas.map((p) => p.id)).toEqual(['normal']);
        cartelera.filtroTipo.set('todas');
        expect(cartelera.peliculasFiltradas.map((p) => p.id)).toEqual(['normal']);
      });

      it('no figura en preventa aunque tenga la preventa tildada', () => {
        const cartelera = TestBed.runInInjectionContext(() => new CarteleraComponent());
        cartelera.peliculas.set([anunciada({ preventaActiva: true, fechaEstreno: diaRelativo(3) })]);
        expect(cartelera.esPeliculaPreventa('nueva')).toBe(false);
      });

      it('ofrece la alerta "cuando inicie la preventa"', async () => {
        await loguear({ rol: 'cliente' });
        const cartelera = TestBed.runInInjectionContext(() => new CarteleraComponent());
        expect(cartelera.puedeActivarAlerta(anunciada())).toBe(true);
        expect(cartelera.textoAlerta(anunciada())).toBe('🔕 Avisame cuando inicie la preventa');
        expect(cartelera.textoAlerta(pelicula({ fechaEstreno: diaRelativo(20) }))).toBe('🔕 Avisame cuando abra la venta');
      });

      it('el formulario exige un estreno tentativo a futuro', () => {
        const form = crearFormularioPelicula(new FormBuilder());
        form.patchValue({ proximamente: true, fechaEstreno: diaRelativo(-1) });
        expect(form.hasError('preventaEstrenoPasado')).toBe(true);
        form.patchValue({ fechaEstreno: diaRelativo(30) });
        expect(form.hasError('preventaEstrenoPasado')).toBe(false);
      });

      function prepararAnunciada(parcial: Record<string, any> = {}) {
        fake.tabla('peliculas').push({
          id: 'p1', titulo: 'Anunciada', duracion: 100, fecha_estreno: diaRelativo(5), activa: true,
          proximamente: true, preventa_activa: false, preventa_porcentaje: 0, ...parcial,
        });
        fake.tabla('salas').push({ id: 's1', nombre: 'Sala 1', formato: '2D', activa: true });
      }
      const inicio = (dias: number) => new Date(`${diaRelativo(dias)}T18:00:00`).toISOString();

      it('al crearle la primera función pasa sola a preventa y el estreno es el día de esa función', async () => {
        prepararAnunciada();
        await TestBed.inject(FuncionesService).crearFuncionConValidacion(
          { peliculaId: 'p1', salaId: 's1', inicio: inicio(20), precio: 5000 }, 100
        );
        expect(fake.tabla('peliculas')[0]).toMatchObject({ proximamente: false, preventa_activa: true, fecha_estreno: diaRelativo(20) });
      });

      it('respeta el % de preventa que eligió el admin', async () => {
        prepararAnunciada({ preventa_activa: true, preventa_porcentaje: -20 });
        await TestBed.inject(FuncionesService).crearFuncionConValidacion(
          { peliculaId: 'p1', salaId: 's1', inicio: inicio(20), precio: 5000 }, 100
        );
        expect(fake.tabla('peliculas')[0]).toMatchObject({ preventa_activa: true, preventa_porcentaje: -20 });
      });

      it('sin % de preventa, la preventa cobra el precio normal', () => {
        const p = pelicula({ fechaEstreno: diaRelativo(5), preventaActiva: true, preventaPorcentaje: 0 });
        expect(estaEnPreventa(p)).toBe(true);
        expect(precioVigente(5000, p)).toBe(5000);
      });

      it('la preventa abre 7 días antes de la primera función', async () => {
        prepararAnunciada();
        await TestBed.inject(FuncionesService).crearFuncionConValidacion(
          { peliculaId: 'p1', salaId: 's1', inicio: inicio(20), precio: 5000 }, 100
        );
        const [actualizada] = await TestBed.inject(PeliculasService).obtenerPeliculas();
        const dia = (n: number) => new Date(Date.now() + n * 24 * 3600_000);
        expect(estaEnPreventa(actualizada, dia(12))).toBe(false);
        expect(estaEnPreventa(actualizada, dia(13))).toBe(true);
      });

      it('una película normal no cambia al crearle funciones', async () => {
        prepararAnunciada({ proximamente: false, fecha_estreno: diaRelativo(-10) });
        await TestBed.inject(FuncionesService).crearFuncionConValidacion(
          { peliculaId: 'p1', salaId: 's1', inicio: inicio(3), precio: 5000 }, 100
        );
        expect(fake.tabla('peliculas')[0]).toMatchObject({ proximamente: false, preventa_activa: false, fecha_estreno: diaRelativo(-10) });
      });

      it('también pasa a preventa con la generación automática de funciones', async () => {
        prepararAnunciada();
        await TestBed.inject(FuncionesService).generarFuncionesAutomaticas({
          peliculaId: 'p1', fechaInicio: diaRelativo(15), fechaFin: diaRelativo(16), turnos: ['noche'], prioridad: 'baja', precio: 5000,
        });
        expect(fake.tabla('peliculas')[0]).toMatchObject({ proximamente: false, preventa_activa: true, fecha_estreno: diaRelativo(15) });
      });
    });

    describe('alerta de apertura de venta', () => {
      const futura = () => pelicula({ id: 'futura', fechaEstreno: diaRelativo(20) });

      it('el usuario activa la alerta y queda guardada a su nombre', async () => {
        await loguear({ id: 'u-1', rol: 'cliente' });
        const cartelera = TestBed.runInInjectionContext(() => new CarteleraComponent());
        await cartelera.alternarAlerta(futura());
        expect(fake.tabla('alertas_estreno')).toEqual([expect.objectContaining({ usuario_id: 'u-1', pelicula_id: 'futura' })]);
        expect(cartelera.alertasActivas().has('futura')).toBe(true);
      });

      it('tocar de nuevo desactiva la alerta', async () => {
        await loguear({ id: 'u-1', rol: 'cliente' });
        const cartelera = TestBed.runInInjectionContext(() => new CarteleraComponent());
        await cartelera.alternarAlerta(futura());
        await cartelera.alternarAlerta(futura());
        expect(fake.tabla('alertas_estreno')).toHaveLength(0);
        expect(cartelera.alertasActivas().has('futura')).toBe(false);
      });

      it('al volver a entrar, las alertas pendientes del usuario se recuerdan', async () => {
        fake.tabla('alertas_estreno').push(
          { usuario_id: 'u-1', pelicula_id: 'futura', avisada_en: null },
          { usuario_id: 'u-1', pelicula_id: 'ya-avisada', avisada_en: '2026-11-01T00:00:00Z' },
          { usuario_id: 'otro', pelicula_id: 'de-otro', avisada_en: null }
        );
        const alertas = await TestBed.inject(AlertasEstrenoService).obtenerMisAlertas('u-1');
        expect([...alertas]).toEqual(['futura']);
      });

      it('sin sesión, pedir la alerta manda al login', async () => {
        const navegar = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
        const cartelera = TestBed.runInInjectionContext(() => new CarteleraComponent());
        await cartelera.alternarAlerta(futura());
        expect(navegar).toHaveBeenCalledWith(['/login'], expect.anything());
        expect(fake.tabla('alertas_estreno')).toHaveLength(0);
      });

      it('solo se ofrece mientras no haya nada para comprar, y no al personal del cine', async () => {
        const cartelera = TestBed.runInInjectionContext(() => new CarteleraComponent());
        const aLaVenta = pelicula({ id: 'venta', fechaEstreno: diaRelativo(2) });
        cartelera.funciones.set([{ id: 'f', peliculaId: 'venta', inicio: `${diaRelativo(3)}T18:00:00`, precio: 5000, estado: 'programada' }]);
        await loguear({ rol: 'cliente' });
        expect(cartelera.puedeActivarAlerta(futura())).toBe(true);
        expect(cartelera.puedeActivarAlerta(aLaVenta)).toBe(false);
        await loguear({ rol: 'empleado' });
        expect(cartelera.puedeActivarAlerta(futura())).toBe(false);
      });

      it('el caso de Avengers: estreno mañana pero funciones en 9 días → se puede suscribir', async () => {
        const cartelera = TestBed.runInInjectionContext(() => new CarteleraComponent());
        const avengers = pelicula({ id: 'avengers', fechaEstreno: diaRelativo(1) });
        cartelera.funciones.set([
          { id: 'f9', peliculaId: 'avengers', inicio: `${diaRelativo(9)}T10:00:00`, precio: 5000, estado: 'programada' },
          { id: 'f10', peliculaId: 'avengers', inicio: `${diaRelativo(10)}T14:00:00`, precio: 5000, estado: 'programada' },
        ]);
        await loguear({ rol: 'cliente' });
        expect(cartelera.tieneFuncionesALaVenta(avengers)).toBe(false);
        expect(cartelera.puedeActivarAlerta(avengers)).toBe(true);
        expect(cartelera.textoAlerta(avengers)).toBe('🔕 Avisame cuando abra la venta');
        // Cuando entra una función dentro de los 7 días, el botón desaparece: ya se puede comprar.
        cartelera.funciones.update((lista) => [...lista, { id: 'f3', peliculaId: 'avengers', inicio: `${diaRelativo(3)}T10:00:00`, precio: 5000, estado: 'programada' }]);
        expect(cartelera.puedeActivarAlerta(avengers)).toBe(false);
      });

      it('al iniciar sesión se procesan los avisos pendientes en el servidor', async () => {
        fake.rpcs['procesar_alertas_estreno'] = () => 3;
        expect(await TestBed.inject(AlertasEstrenoService).procesarPendientes()).toBe(3);
      });

      it('si el SQL no está, procesar no rompe la app', async () => {
        expect(await TestBed.inject(AlertasEstrenoService).procesarPendientes()).toBe(0);
      });

      it('el aviso del perfil lleva a la película para comprar', async () => {
        const navegar = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
        fake.tabla('notificaciones').push({ id: 'n1', usuario_id: 'u-1', leida: false });
        const perfil = TestBed.runInInjectionContext(() => new PerfilComponent());
        await perfil.reubicarPorNotificacion({
          id: 'n1', usuarioId: 'u-1', titulo: 'Abrió la preventa', mensaje: '', tipo: 'alerta_estreno',
          leida: false, metadata: { pelicula_id: 'futura' }, creadoEn: '',
        });
        expect(navegar).toHaveBeenCalledWith(['/home'], { queryParams: { reubicar: 'futura' } });
        expect(fake.tabla('notificaciones')[0]['leida']).toBe(true);
      });

      // La generación de la notificación al llegar el día de apertura la hace
      // procesar_alertas_estreno() en supabase/alertas-estreno.sql: no se puede probar desde Angular.
    });
  });

  describe('Mail 08/03: preventa', () => {
    const conEstreno = (dias: number, parcial: Partial<Pelicula> = {}) => ({
      fechaEstreno: (() => {
        const d = new Date(HOY);
        d.setDate(d.getDate() + dias);
        const pad = (n: number) => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      })(),
      preventaActiva: true,
      preventaPorcentaje: -20,
      ...parcial,
    });

    it('la venta abre 7 días antes del estreno', () => {
      expect(DIAS_PREVENTA).toBe(7);
      expect(aperturaVenta({ fechaEstreno: '2026-12-02' })).toBe('2026-11-25');
    });

    it('faltando exactamente 7 días ya se pueden comprar entradas', () => {
      expect(ventaHabilitada(conEstreno(7), HOY)).toBe(true);
    });

    it('faltando 8 días o más la venta todavía está cerrada', () => {
      expect(ventaHabilitada(conEstreno(8), HOY)).toBe(false);
    });

    it('durante la preventa se cobra el precio especial', () => {
      const p = conEstreno(5);
      expect(estaEnPreventa(p, HOY)).toBe(true);
      expect(precioVigente(5000, p, HOY)).toBe(4000);
    });

    it('desde el estreno vuelve el precio normal, sin ningún proceso que la apague', () => {
      const p = conEstreno(0);
      expect(estaEnPreventa(p, HOY)).toBe(false);
      expect(precioVigente(5000, p, HOY)).toBe(5000);
    });

    it('es configurable por película: sin preventa activa se cobra el normal', () => {
      expect(precioVigente(5000, conEstreno(5, { preventaActiva: false }), HOY)).toBe(5000);
      expect(precioVigente(5000, conEstreno(5, { preventaPorcentaje: 10 }), HOY)).toBe(5500);
    });

    it('el ajuste está limitado entre -50% y +50%', () => {
      expect(aplicarPorcentaje(1000, -90)).toBe(500);
      expect(aplicarPorcentaje(1000, 90)).toBe(1500);
      const form = crearFormularioPelicula(new FormBuilder());
      form.get('preventaPorcentaje')!.setValue(60);
      expect(form.get('preventaPorcentaje')!.valid).toBe(false);
    });

    it('no se puede activar preventa para una película ya estrenada', () => {
      const form = crearFormularioPelicula(new FormBuilder());
      form.patchValue({ preventaActiva: true, fechaEstreno: diaRelativo(-1) });
      expect(form.hasError('preventaEstrenoPasado')).toBe(true);
      form.patchValue({ fechaEstreno: diaRelativo(10) });
      expect(form.hasError('preventaEstrenoPasado')).toBe(false);
    });

    it('el aviso de la cartelera dice desde cuándo se venden entradas', () => {
      const pipe = new VentaPreventaPipe();
      expect(pipe.transform(pelicula({ fechaEstreno: diaRelativo(20) }))).toMatch(/1 semana antes del estreno/);
      expect(pipe.transform(pelicula({ fechaEstreno: diaRelativo(3) }))).toBeNull();
    });

    it('las funciones de una película en preventa traen el precio de preventa', async () => {
      fake.tabla('peliculas').push({
        id: 'p1', titulo: 'Estreno', duracion: 100, fecha_estreno: diaRelativo(5), activa: true,
        preventa_activa: true, preventa_porcentaje: -20,
      });
      fake.tabla('funciones').push({ id: 'f1', pelicula_id: 'p1', inicio: `${diaRelativo(5)}T18:00:00`, precio: 5000, estado: 'programada' });
      const [f] = await TestBed.inject(FuncionesService).obtenerFuncionesCompleta();
      expect(f).toMatchObject({ enPreventa: true, precioVigente: 4000, precio: 5000 });
    });

    describe('preventa tildada con el estreno a 20 días', () => {
      it('todavía no está en preventa ni cobra el precio especial', () => {
        const p = conEstreno(20);
        expect(preventaConfigurada(p, HOY)).toBe(true);
        expect(estaEnPreventa(p, HOY)).toBe(false);
        expect(precioVigente(5000, p, HOY)).toBe(5000);
      });

      it('aparece en Próximamente y no en la pestaña de Preventas', () => {
        const cartelera = TestBed.runInInjectionContext(() => new CarteleraComponent());
        cartelera.peliculas.set([pelicula({ id: 'futura', fechaEstreno: diaRelativo(20), preventaActiva: true, preventaPorcentaje: -20 })]);
        expect(cartelera.peliculasProximamente.map((p) => p.id)).toEqual(['futura']);
        cartelera.filtroTipo.set('preventa');
        expect(cartelera.peliculasFiltradas).toEqual([]);
      });

      it('el aviso dice que la preventa abre 1 semana antes del estreno', () => {
        const aviso = new VentaPreventaPipe().transform(pelicula({ fechaEstreno: diaRelativo(20), preventaActiva: true }));
        expect(aviso).toMatch(/^🗓️ Preventa habilitada 1 semana antes del estreno: desde el /);
      });

      it('al faltar 7 días entra sola en preventa, y desde el estreno vuelve el precio normal', () => {
        const p = conEstreno(20);
        const dia = (n: number) => new Date(HOY.getTime() + n * 24 * 3600_000);
        expect(estaEnPreventa(p, dia(12))).toBe(false);
        expect(estaEnPreventa(p, dia(13))).toBe(true);
        expect(precioVigente(5000, p, dia(13))).toBe(4000);
        expect(estaEnPreventa(p, dia(19))).toBe(true);
        expect(estaEnPreventa(p, dia(20))).toBe(false);
      });

      it('las funciones no traen el precio de preventa hasta que abre la venta', async () => {
        fake.tabla('peliculas').push({
          id: 'p1', titulo: 'Estreno', duracion: 100, fecha_estreno: diaRelativo(20), activa: true,
          preventa_activa: true, preventa_porcentaje: -20,
        });
        fake.tabla('funciones').push({ id: 'f1', pelicula_id: 'p1', inicio: `${diaRelativo(20)}T18:00:00`, precio: 5000, estado: 'programada' });
        const [f] = await TestBed.inject(FuncionesService).obtenerFuncionesCompleta();
        expect(f).toMatchObject({ enPreventa: false, precioVigente: 5000 });
      });
    });

    describe('la venta de cada función abre 7 días antes de esa función', () => {
      const funcionEn = (dias: number) => `${diaRelativo(dias)}T18:00:00`;

      it('una función a 7 días ya se puede comprar; una a 8 días todavía no', () => {
        expect(ventaFuncionHabilitada(funcionEn(7))).toBe(true);
        expect(ventaFuncionHabilitada(funcionEn(8))).toBe(false);
      });

      it('aunque la película ya esté en cartelera, sus funciones lejanas no se venden', () => {
        const estrenada = pelicula({ fechaEstreno: diaRelativo(-30) });
        expect(ventaFuncionHabilitada(funcionEn(3), estrenada)).toBe(true);
        expect(ventaFuncionHabilitada(funcionEn(15), estrenada)).toBe(false);
      });

      it('el caso de la captura: estreno mañana y función en 9 días → todavía no', () => {
        const avengers = pelicula({ fechaEstreno: diaRelativo(1) });
        expect(ventaHabilitada(avengers)).toBe(true);
        expect(ventaFuncionHabilitada(funcionEn(9), avengers)).toBe(false);
      });

      it('el botón de la función dice desde cuándo se vende', () => {
        const pipe = new VentaFuncionPipe();
        const apertura = aperturaVentaFuncion(funcionEn(9))!;
        expect(apertura).toBe(diaRelativo(2));
        expect(pipe.transform({ inicio: funcionEn(9) })).toBe(`🗓️ Venta desde el ${apertura.slice(8, 10)}/${apertura.slice(5, 7)}`);
        expect(pipe.transform({ inicio: funcionEn(2) })).toBeNull();
      });

      it('el panel de funciones avisa que la venta abre 1 semana antes de cada función', () => {
        const cartelera = TestBed.runInInjectionContext(() => new CarteleraComponent());
        cartelera.peliculaSeleccionada.set(pelicula({ id: 'p', fechaEstreno: diaRelativo(-30) }));
        cartelera.funciones.set([{ id: 'cerca', peliculaId: 'p', inicio: funcionEn(2), precio: 5000, estado: 'programada' }]);
        expect(cartelera.hayFuncionesSinVenta).toBe(false);
        cartelera.funciones.update((lista) => [...lista, { id: 'lejos', peliculaId: 'p', inicio: funcionEn(12), precio: 5000, estado: 'programada' }]);
        expect(cartelera.hayFuncionesSinVenta).toBe(true);
      });

      it('desde la cartelera no se puede ir a comprar una función que todavía no está a la venta', () => {
        const navegar = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
        const cartelera = TestBed.runInInjectionContext(() => new CarteleraComponent());
        cartelera.peliculaSeleccionada.set(pelicula({ fechaEstreno: diaRelativo(-30) }));
        cartelera.irASala({ id: 'lejana', peliculaId: 'p', salaId: 's', inicio: funcionEn(15), precio: 5000, estado: 'programada' });
        expect(navegar).not.toHaveBeenCalled();
        cartelera.irASala({ id: 'cercana', peliculaId: 'p', salaId: 's', inicio: funcionEn(2), precio: 5000, estado: 'programada' });
        expect(navegar).toHaveBeenCalledWith(['/sala'], { queryParams: { funcionId: 'cercana', salaId: 's' } });
      });

      it('entrando por URL a la sala de una función lejana se muestra desde cuándo se vende', async () => {
        await loguear();
        fake.tabla('peliculas').push({ id: 'p1', titulo: 'X', duracion: 100, fecha_estreno: diaRelativo(-30), restriccion_edad: 0, activa: true });
        fake.tabla('salas').push({ id: 's1', nombre: 'Sala 1', formato: '2D', activa: true });
        fake.tabla('funciones').push({ id: 'f1', pelicula_id: 'p1', sala_id: 's1', inicio: funcionEn(15), precio: 5000, estado: 'programada' });
        fake.rpcs['tomar_oferta_lista_espera'] = () => null;
        const sala = TestBed.runInInjectionContext(() => new MapaSalaComponent());
        await sala['cargarFuncionCompra']('f1');
        expect(sala.errorCompra()).toMatch(/se venden desde el .* \(7 días antes de la función\)/);
        expect(sala.funcion()).toBeNull();
      });
    });

    describe('texto del formulario del admin (pipe rangoPreventa)', () => {
      it('con estreno el 02/12 la preventa va del 25/11 al 01/12', () => {
        expect(new RangoPreventaPipe().transform('2026-12-02')).toEqual({
          desde: '25/11/2026', hasta: '01/12/2026', estreno: '02/12/2026',
        });
      });

      it('cruza bien de mes y de año', () => {
        expect(new RangoPreventaPipe().transform('2027-01-03')).toEqual({
          desde: '27/12/2026', hasta: '02/01/2027', estreno: '03/01/2027',
        });
      });

      it('con la fecha vacía o incompleta no muestra fechas', () => {
        const pipe = new RangoPreventaPipe();
        expect(pipe.transform('')).toBeNull();
        expect(pipe.transform('invalida')).toBeNull();
        expect(pipe.transform(null)).toBeNull();
      });
    });
  });

  describe('Mail 08/03: Mis películas', () => {
    const vista = (parcial: Partial<Compra>): Compra => ({
      id: 'c', codigo: 'C', funcionId: 'f', peliculaTitulo: 'Matrix', peliculaPoster: 'poster.png', salaNombre: 'Sala 1',
      funcionInicio: '2026-01-10T18:00:00Z', asientos: ['A-1'], totalEntradas: 1, itemsCandy: [], totalCandy: 0,
      descuento: 0, creditoUsado: 0, totalFinal: 1, puntosGanados: 1, qrData: '', estado: 'usado', creadoEn: '', ...parcial,
    });

    it('agrupa por película con póster, fecha y cuántas veces la vio', () => {
      const perfil = TestBed.runInInjectionContext(() => new PerfilComponent());
      perfil.compras.set([
        vista({ id: '1', peliculaId: 'm', funcionInicio: '2026-01-10T18:00:00Z' }),
        vista({ id: '2', peliculaId: 'm', funcionInicio: '2026-03-01T18:00:00Z' }),
        vista({ id: '3', peliculaId: 'x', peliculaTitulo: 'Up', funcionInicio: '2026-02-01T18:00:00Z' }),
        vista({ id: '4', peliculaId: 'z', peliculaTitulo: 'Cancelada', estado: 'cancelada' }),
      ]);
      const historial = perfil.peliculasHistorialFiltradas();
      expect(historial.map((h) => h.peliculaId)).toEqual(['m', 'x']);
      expect(historial[0]).toMatchObject({ veces: 2, compra: expect.objectContaining({ id: '2', peliculaPoster: 'poster.png' }) });
    });

    it('muestra la calificación propia y permite ordenar por ella', () => {
      const perfil = TestBed.runInInjectionContext(() => new PerfilComponent());
      perfil.compras.set([vista({ id: '1', peliculaId: 'm' }), vista({ id: '2', peliculaId: 'x', funcionInicio: '2026-05-01T18:00:00Z' })]);
      perfil.resenasUsuario.set({
        m: { id: 'r', peliculaId: 'm', usuarioId: 'u', usuarioNombre: 'A', puntos: 5, comentario: '', activo: true, creadoEn: '' },
      });
      expect(perfil.obtenerResena(perfil.compras()[0])?.puntos).toBe(5);
      perfil.ordenHistorial.set('calif_desc');
      expect(perfil.peliculasHistorialFiltradas().map((h) => h.peliculaId)).toEqual(['m', 'x']);
      perfil.filtroCalificacion.set('sin_calificar');
      expect(perfil.peliculasHistorialFiltradas().map((h) => h.peliculaId)).toEqual(['x']);
    });
  });

  describe('Mail 28/02: ingreso de fechas sin scroll', () => {
    function selector() {
      const s = TestBed.runInInjectionContext(() => new SelectorFecha());
      const valores: string[] = [];
      s.registerOnChange((v) => valores.push(v));
      const escribir = (caja: 'onDia' | 'onMes' | 'onAnio', valor: string) =>
        s[caja]({ target: { value: valor } } as unknown as Event);
      return { s, valores, escribir };
    }

    it('se escribe la fecha en tres cajas (DD / MM / AAAA) y arma YYYY-MM-DD', () => {
      const { valores, escribir } = selector();
      escribir('onDia', '5');
      escribir('onMes', '3');
      escribir('onAnio', '1990');
      expect(valores.at(-1)).toBe('1990-03-05');
    });

    it('marca como inválida una fecha que no existe (31/02)', () => {
      const { valores, escribir } = selector();
      escribir('onDia', '31');
      escribir('onMes', '02');
      escribir('onAnio', '2001');
      expect(valores.at(-1)).toBe('invalida');
    });

    it('ignora letras y limita la cantidad de dígitos', () => {
      const { s, escribir } = selector();
      escribir('onDia', '1a23');
      expect(s.dia()).toBe('12');
    });
  });
});
