/**
 * Requerimientos del programa de fidelización (mail 03/03).
 *  - Cada compra de un usuario registrado suma 1 punto por peso (ver 04-compra-qr-y-candy).
 *  - Los puntos se canjean por entradas o productos del candy; el admin configura cuánto valen.
 *  - El perfil muestra los puntos acumulados y el historial de canjes.
 *  - Los puntos no se pueden transferir entre usuarios.
 *
 * Cómo lo resuelve la app: los puntos se convierten en crédito con una tasa que configura el admin
 * (X puntos = $1), y el crédito se usa para pagar entradas y candy.
 */
import { TestBed } from '@angular/core/testing';
import { PuntosService, CONFIG_PUNTOS_DEFAULT } from '../servicios/puntos';
import { Auth } from '../servicios/auth';
import { configurarTestBed, loguear, SupabaseFake, vaciarPromesas } from '../../testing/supabase-fake';

describe('Programa de puntos', () => {
  let fake: SupabaseFake;
  let puntos: PuntosService;

  beforeEach(() => {
    fake = configurarTestBed();
    fake.tabla('configuracion_puntos').push({ id: 1, puntos_por_peso: 10, minimo_puntos: 100 });
    puntos = TestBed.inject(PuntosService);
  });

  it('el admin configura cuántos puntos vale cada peso de recompensa', async () => {
    await loguear({ rol: 'admin' });
    await puntos.guardarConfiguracion({ puntosPorPeso: 5, minimoPuntos: 500 });
    expect(fake.tabla('configuracion_puntos')[0]).toMatchObject({ puntos_por_peso: 5, minimo_puntos: 500 });
    expect(puntos.calcularCredito(1000)).toBe(200);
    await vaciarPromesas();
    expect(fake.tabla('auditoria').some((a) => a['accion'] === 'precio_modificado')).toBe(true);
  });

  it('la configuración guardada se lee al entrar', async () => {
    fake.tabla('configuracion_puntos')[0]['puntos_por_peso'] = 20;
    expect((await puntos.cargarConfiguracion()).puntosPorPeso).toBe(20);
  });

  it('sin configuración usa valores por defecto', () => {
    expect(puntos.configuracion()).toEqual(CONFIG_PUNTOS_DEFAULT);
  });

  it('el crédito se redondea hacia abajo (no se regalan fracciones)', () => {
    expect(puntos.calcularCredito(99)).toBe(9);
  });

  it('canjear puntos actualiza los puntos y el crédito que ve el usuario', async () => {
    await loguear({ puntos: 1500, credito: 0 });
    fake.rpcs['convertir_puntos_a_credito'] = ({ p_puntos }) => ({ puntos: 1500 - p_puntos, credito: p_puntos / 10, credito_acreditado: p_puntos / 10 });
    expect(await puntos.convertir(1000)).toBe(100);
    expect(TestBed.inject(Auth).usuarioActual()).toMatchObject({ puntos: 500, credito: 100 });
  });

  it('el canje se hace siempre sobre la cuenta propia (no hay a quién transferir)', async () => {
    await loguear();
    fake.rpcs['convertir_puntos_a_credito'] = () => ({ puntos: 0, credito: 0, credito_acreditado: 0 });
    await puntos.convertir(100);
    // La RPC solo recibe la cantidad: el usuario lo toma el servidor de la sesión.
    expect(Object.keys(fake.llamadas('convertir_puntos_a_credito')[0].args)).toEqual(['p_puntos']);
  });

  it('el historial de canjes del perfil muestra solo los del usuario, del más nuevo al más viejo', async () => {
    fake.tabla('canjes_puntos').push(
      { id: 'a', usuario_id: 'u-1', puntos: 100, credito: 10, puntos_por_peso: 10, creado_en: '2026-01-01' },
      { id: 'b', usuario_id: 'u-1', puntos: 500, credito: 50, puntos_por_peso: 10, creado_en: '2026-02-01' },
      { id: 'c', usuario_id: 'otro', puntos: 900, credito: 90, puntos_por_peso: 10, creado_en: '2026-03-01' }
    );
    const historial = await puntos.obtenerHistorial('u-1');
    expect(historial.map((h) => h.id)).toEqual(['b', 'a']);
    expect(historial[0]).toMatchObject({ puntos: 500, credito: 50 });
  });

  it('si falta el SQL del programa avisa qué ejecutar', async () => {
    fake.errores['canjes_puntos'] = { message: 'relation does not exist', code: '42P01' };
    await expect(puntos.obtenerHistorial('u-1')).rejects.toThrow(/convertidor-puntos\.sql/);
  });
});
