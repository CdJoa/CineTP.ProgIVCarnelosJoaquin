/**
 * Requerimientos de películas y funciones.
 *  - Mail 01/01: toda película tiene duración, imagen, nombre y sinopsis. Se controla
 *    horario, formato (2d/3d/4d/5d) e idioma. No puede haber una función antes de que
 *    pase media hora del fin de la anterior en esa sala.
 *  - Mail 16/01: cada película puede tener varios géneros.
 *  - Mail 06/02: asignación automática de salas; nunca dos funciones en la misma sala
 *    al mismo tiempo (ej: lunes, martes y viernes a las 18hs).
 */
import { TestBed } from '@angular/core/testing';
import { FormBuilder } from '@angular/forms';
import { FuncionesService } from '../servicios/funciones';
import { PeliculasService } from '../servicios/peliculas';
import { crearFormularioPelicula } from '../validators/pelicula';
import { FORMATOS_FUNCION, IDIOMAS_FUNCION, crearFormularioFuncion } from '../validators/funcion';
import { configurarTestBed, diaRelativo, SupabaseFake, vaciarPromesas } from '../../testing/supabase-fake';

function peliculaBD(parcial: Record<string, any> = {}) {
  return {
    id: 'p1',
    titulo: 'Película de prueba',
    sinopsis: 'Una sinopsis suficientemente larga',
    duracion: 120,
    generos: ['accion', 'comedia'],
    restriccion_edad: 0,
    puntaje_compra: 0,
    poster: 'https://img/poster.png',
    fecha_estreno: diaRelativo(-30),
    activa: true,
    en_cartelera: true,
    ...parcial,
  };
}

/** ISO de una fecha futura a una hora local dada. */
function enDias(dias: number, hora: string): string {
  return new Date(`${diaRelativo(dias)}T${hora}:00`).toISOString();
}

describe('Películas y funciones', () => {
  let fake: SupabaseFake;
  let funciones: FuncionesService;

  beforeEach(() => {
    fake = configurarTestBed();
    fake.tabla('peliculas').push(peliculaBD());
    fake.tabla('salas').push(
      { id: 'sala-1', nombre: 'Sala 1', formato: '2D', activa: true },
      { id: 'sala-2', nombre: 'Sala 2', formato: '3D', activa: true }
    );
    funciones = TestBed.inject(FuncionesService);
  });

  describe('Mail 01/01: datos obligatorios de una película', () => {
    it('el formulario exige nombre, sinopsis, duración y fecha de estreno', () => {
      const form = crearFormularioPelicula(new FormBuilder());
      for (const campo of ['titulo', 'sinopsis', 'duracion', 'fechaEstreno']) {
        expect(form.get(campo)!.hasError('required')).toBe(true);
      }
      form.patchValue({ titulo: 'Matrix', sinopsis: 'Un hacker descubre la verdad', duracion: 136, fechaEstreno: '2026-01-01' });
      expect(form.valid).toBe(true);
    });

    it('la duración tiene que ser positiva', () => {
      const form = crearFormularioPelicula(new FormBuilder());
      form.get('duracion')!.setValue(0);
      expect(form.get('duracion')!.hasError('min')).toBe(true);
    });

    it('la película tiene un campo de imagen (póster)', () => {
      const form = crearFormularioPelicula(new FormBuilder());
      expect(form.get('poster')).not.toBeNull();
    });
  });

  describe('Mail 16/01: varios géneros por película', () => {
    it('una película guarda y devuelve más de un género', async () => {
      const [pelicula] = await TestBed.inject(PeliculasService).obtenerPeliculas();
      expect(pelicula.generos).toEqual(['accion', 'comedia']);
    });
  });

  describe('Mail 01/01: formato e idioma de cada función', () => {
    it('la función tiene formato e idioma elegibles, incluyendo castellano y subtitulada', () => {
      expect(IDIOMAS_FUNCION).toContain('español');
      expect(IDIOMAS_FUNCION).toContain('subtitulado');
      const form = crearFormularioFuncion(new FormBuilder());
      expect(form.get('formato')!.value).toBe('2D');
      expect(form.get('idioma')!.value).toBe('español');
    });

    it('ofrece 2D y 3D', () => {
      expect(FORMATOS_FUNCION).toEqual(expect.arrayContaining(['2D', '3D']));
    });

    // El mail pide 2d, 3d, 4d o 5d; el código solo tiene 2D y 3D (models/funcion.ts).
    it.todo('ofrece 4D y 5D (NO IMPLEMENTADO: Formato solo admite 2D y 3D)');
  });

  describe('Mail 01/01: media hora de limpieza entre funciones de la misma sala', () => {
    it('el fin de una función es inicio + duración + 30 minutos', () => {
      const fin = funciones.calcularFin('2030-01-01T18:00:00.000Z', 120);
      expect(fin).toBe('2030-01-01T20:30:00.000Z');
    });

    it('rechaza una función que empieza antes de que pasen los 30 min de limpieza', async () => {
      await funciones.crearFuncionConValidacion(
        { peliculaId: 'p1', salaId: 'sala-1', inicio: enDias(3, '18:00'), precio: 5000 },
        120
      );
      // La primera termina 20:00 + 30 min de limpieza = 20:30. A las 20:15 está ocupada.
      await expect(
        funciones.crearFuncionConValidacion(
          { peliculaId: 'p1', salaId: 'sala-1', inicio: enDias(3, '20:15'), precio: 5000 },
          120
        )
      ).rejects.toThrow(/ocupada/);
    });

    it('acepta una función que empieza justo cuando termina la limpieza', async () => {
      await funciones.crearFuncionConValidacion(
        { peliculaId: 'p1', salaId: 'sala-1', inicio: enDias(3, '18:00'), precio: 5000 },
        120
      );
      await expect(
        funciones.crearFuncionConValidacion(
          { peliculaId: 'p1', salaId: 'sala-1', inicio: enDias(3, '20:30'), precio: 5000 },
          120
        )
      ).resolves.toBeTruthy();
    });

    it('a la misma hora en otra sala no hay conflicto', async () => {
      await funciones.crearFuncionConValidacion(
        { peliculaId: 'p1', salaId: 'sala-1', inicio: enDias(3, '18:00'), precio: 5000 },
        120
      );
      await expect(
        funciones.crearFuncionConValidacion(
          { peliculaId: 'p1', salaId: 'sala-2', inicio: enDias(3, '18:00'), precio: 5000 },
          120
        )
      ).resolves.toBeTruthy();
    });

    it('una función cancelada no bloquea la sala', async () => {
      fake.tabla('funciones').push({
        id: 'vieja', pelicula_id: 'p1', sala_id: 'sala-1', inicio: enDias(3, '18:00'),
        fin: enDias(3, '20:30'), precio: 5000, estado: 'cancelada',
      });
      const { solapada } = await funciones.verificarSolapamiento('sala-1', enDias(3, '19:00'), enDias(3, '21:30'));
      expect(solapada).toBe(false);
    });

    it('al editar una función no choca consigo misma', async () => {
      const creada = await funciones.crearFuncionConValidacion(
        { peliculaId: 'p1', salaId: 'sala-1', inicio: enDias(3, '18:00'), precio: 5000 },
        120
      );
      await expect(
        funciones.actualizarFuncionConValidacion(creada.id, { salaId: 'sala-1', inicio: enDias(3, '18:15') }, 120)
      ).resolves.toBeTruthy();
    });

    it('no permite funciones antes del estreno de la película', async () => {
      fake.tabla('peliculas')[0]['fecha_estreno'] = diaRelativo(10);
      await expect(
        funciones.crearFuncionConValidacion(
          { peliculaId: 'p1', salaId: 'sala-1', inicio: enDias(5, '18:00'), precio: 5000 },
          120
        )
      ).rejects.toThrow(/estreno/);
    });
  });

  describe('Mail 06/02: asignación automática de salas', () => {
    it('genera funciones solo los días pedidos (lunes, martes y viernes)', async () => {
      await funciones.generarFuncionesAutomaticas({
        peliculaId: 'p1',
        fechaInicio: diaRelativo(1),
        fechaFin: diaRelativo(21),
        turnos: ['noche'],
        diasSemana: [1, 2, 5],
        prioridad: 'baja',
        precio: 5000,
      });
      const generadas = fake.tabla('funciones');
      expect(generadas.length).toBeGreaterThan(0);
      for (const f of generadas) {
        expect([1, 2, 5]).toContain(new Date(f['inicio']).getDay());
      }
    });

    it('elige la sala solo (todas las funciones tienen sala asignada)', async () => {
      await funciones.generarFuncionesAutomaticas({
        peliculaId: 'p1', fechaInicio: diaRelativo(1), fechaFin: diaRelativo(3),
        turnos: ['tarde'], prioridad: 'alta', precio: 5000,
      });
      for (const f of fake.tabla('funciones')) {
        expect(['sala-1', 'sala-2']).toContain(f['sala_id']);
      }
    });

    it('nunca pone dos funciones a la vez en la misma sala (ni con las ya existentes)', async () => {
      // Ya existe una función en la sala 1 pasado mañana: 19:00 + 120 min + 30 de limpieza = 21:30
      fake.tabla('funciones').push({
        id: 'existente', pelicula_id: 'p1', sala_id: 'sala-1',
        inicio: enDias(2, '19:00'), fin: enDias(2, '21:30'), precio: 5000, estado: 'programada',
      });

      await funciones.generarFuncionesAutomaticas({
        peliculaId: 'p1', fechaInicio: diaRelativo(1), fechaFin: diaRelativo(7),
        turnos: ['mañana', 'tarde', 'noche'], prioridad: 'alta', precio: 5000,
      });

      const porSala = new Map<string, { ini: number; fin: number }[]>();
      for (const f of fake.tabla('funciones').filter((x) => x['estado'] === 'programada')) {
        const lista = porSala.get(f['sala_id']) || [];
        lista.push({ ini: new Date(f['inicio']).getTime(), fin: new Date(f['fin']).getTime() });
        porSala.set(f['sala_id'], lista);
      }
      for (const lista of porSala.values()) {
        lista.sort((a, b) => a.ini - b.ini);
        for (let i = 1; i < lista.length; i++) {
          expect(lista[i].ini).toBeGreaterThanOrEqual(lista[i - 1].fin);
        }
      }
    });

    it('queda registrado en la auditoría quién generó las funciones', async () => {
      await funciones.generarFuncionesAutomaticas({
        peliculaId: 'p1', fechaInicio: diaRelativo(1), fechaFin: diaRelativo(2),
        turnos: ['noche'], prioridad: 'baja', precio: 5000,
      });
      await vaciarPromesas();
      expect(fake.tabla('auditoria').some((a) => a['accion'] === 'funcion_creada')).toBe(true);
    });
  });
});
