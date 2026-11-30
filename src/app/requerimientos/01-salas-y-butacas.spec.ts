/**
 * Requerimientos de la forma de las salas y las butacas.
 *  - Mail 01/01: 20 filas con letras y 3 columnas de 4, 20 y 4 butacas.
 *  - Mail 12/02: las filas J y K se reemplazan por una fila accesible de 2, 10 y 2,
 *    resaltada distinto. Butacas en tiempo real.
 *  - Mail 10/03: butacas VIP en las filas R, S y T, con precio más alto.
 */
import { TestBed } from '@angular/core/testing';
import { SalaService, LETRAS_FILAS } from '../servicios/sala';
import { AsientosRealtimeService } from '../servicios/asientos-realtime';
import { configurarTestBed, SupabaseFake } from '../../testing/supabase-fake';

describe('Salas y butacas', () => {
  let fake: SupabaseFake;
  let salas: SalaService;

  beforeEach(() => {
    fake = configurarTestBed();
    salas = TestBed.inject(SalaService);
  });

  describe('Mail 01/01 + 12/02: forma de la sala', () => {
    it('las filas se nombran con letras de la A a la T, sin la K (J y K se unificaron)', () => {
      const filas = salas.generarFilas();
      expect(filas.map((f) => f.letra)).toEqual(LETRAS_FILAS);
      expect(filas[0].letra).toBe('A');
      expect(filas[filas.length - 1].letra).toBe('T');
      expect(filas.some((f) => f.letra === 'K')).toBe(false);
    });

    it('las filas comunes tienen 3 columnas de 4, 20 y 4 butacas', () => {
      const comunes = salas.generarFilas().filter((f) => f.tipo === 'comun');
      expect(comunes.length).toBeGreaterThan(0);
      for (const fila of comunes) {
        expect([fila.bloque1.length, fila.bloque2.length, fila.bloque3.length]).toEqual([4, 20, 4]);
      }
    });

    it('la fila J es para personas con discapacidad, con 2, 10 y 2 butacas', () => {
      const j = salas.generarFilas().find((f) => f.letra === 'J')!;
      expect(j.tipo).toBe('discapacitado');
      expect([j.bloque1.length, j.bloque2.length, j.bloque3.length]).toEqual([2, 10, 2]);
      expect(j.totalAsientos).toBe(14);
    });

    it('la fila accesible queda en el medio de la sala', () => {
      const letras = salas.generarFilas().map((f) => f.letra);
      const posicion = letras.indexOf('J');
      expect(posicion).toBeGreaterThan(5);
      expect(posicion).toBeLessThan(letras.length - 5);
    });

    it('cada butaca tiene un id único fila-número', () => {
      const ids = salas.generarFilas().flatMap((f) => [...f.bloque1, ...f.bloque2, ...f.bloque3]).map((a) => a.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids).toContain('A-1');
      expect(ids).toContain('J-14');
    });

    it('la capacidad total es 15 filas comunes × 28 + 3 VIP × 28 + 14 accesibles = 518', () => {
      const filas = salas.generarFilas();
      expect(salas.calcularCapacidadTotal(filas)).toBe(18 * 28 + 14);
    });

    it('al crear una sala se guarda con la capacidad calculada y queda en la auditoría', async () => {
      const sala = await salas.crearSala({ nombre: 'Sala 1', formato: '2D' });
      expect(sala.capacidadTotal).toBe(518);
      expect(fake.tabla('salas')[0]['capacidad_total']).toBe(518);
      await new Promise((r) => setTimeout(r, 0));
      expect(fake.tabla('auditoria').some((a) => a['accion'] === 'sala_creada')).toBe(true);
    });
  });

  describe('Mail 10/03: butacas VIP en las filas R, S y T', () => {
    it('solo las filas R, S y T son VIP', () => {
      const vip = salas.generarFilas().filter((f) => f.tipo === 'vip').map((f) => f.letra);
      expect(vip).toEqual(['R', 'S', 'T']);
    });

    it('una butaca VIP cuesta más que una común sobre el mismo precio de función', () => {
      const comun = salas.calcularPrecioAsiento('comun', 1000);
      const vip = salas.calcularPrecioAsiento('vip', 1000);
      expect(comun).toBe(1000);
      expect(vip).toBeGreaterThan(comun);
      expect(vip).toBe(1500);
    });

    it('el admin puede cambiar el recargo VIP y se registra como cambio de precio', async () => {
      await salas.guardarConfiguracionPrecios({
        multiplicadorComun: 1,
        multiplicadorVip: 2,
        multiplicadorDiscapacitado: 1,
        precioBaseReferencia: 5000,
      });
      expect(salas.calcularPrecioAsiento('vip', 1000)).toBe(2000);
      await new Promise((r) => setTimeout(r, 0));
      expect(fake.tabla('auditoria').some((a) => a['accion'] === 'precio_modificado')).toBe(true);
    });
  });

  describe('Mail 12/02: butacas en tiempo real', () => {
    it('lee el estado actual de las butacas de una función', async () => {
      fake.tabla('asientos_funcion').push(
        { funcion_id: 'f1', asiento_id: 'A-1', sesion_id: 's1', estado: 'vendido', expira_en: null },
        { funcion_id: 'f2', asiento_id: 'A-2', sesion_id: 's1', estado: 'vendido', expira_en: null }
      );
      const estados = await TestBed.inject(AsientosRealtimeService).obtenerEstado('f1');
      expect(estados).toEqual([{ funcionId: 'f1', asientoId: 'A-1', sesionId: 's1', estado: 'vendido', expiraEn: null }]);
    });

    it('avisa al instante cuando otro usuario reserva o libera una butaca', () => {
      const cambios: { asiento?: string; eliminado: boolean }[] = [];
      TestBed.inject(AsientosRealtimeService).suscribir('f1', (estado, eliminado) =>
        cambios.push({ asiento: estado?.asientoId, eliminado })
      );
      const canal = fake.canales[fake.canales.length - 1];

      canal.callbacks[0]({ eventType: 'INSERT', new: { funcion_id: 'f1', asiento_id: 'C-3', estado: 'reservado' } });
      canal.callbacks[0]({ eventType: 'DELETE', old: { funcion_id: 'f1', asiento_id: 'C-3' } });

      expect(cambios).toEqual([
        { asiento: 'C-3', eliminado: false },
        { asiento: 'C-3', eliminado: true },
      ]);
    });

    it('reservar una butaca usa la RPC atómica con la sesión del navegador', async () => {
      fake.rpcs['reservar_asiento'] = () => true;
      const servicio = TestBed.inject(AsientosRealtimeService);
      expect(await servicio.reservar('f1', 'D-4')).toBe(true);
      const llamada = fake.llamadas('reservar_asiento')[0];
      expect(llamada.args).toMatchObject({ p_funcion_id: 'f1', p_asiento_id: 'D-4', p_session_id: servicio.sesionId });
    });

    it('si otra persona ganó la butaca, la reserva devuelve false', async () => {
      fake.rpcs['reservar_asiento'] = () => false;
      expect(await TestBed.inject(AsientosRealtimeService).reservar('f1', 'D-4')).toBe(false);
    });
  });
});
