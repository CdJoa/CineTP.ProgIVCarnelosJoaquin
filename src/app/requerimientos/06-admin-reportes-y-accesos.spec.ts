/**
 * Requerimientos del panel de administración.
 *  - Mail 06/02: un usuario admin controla todo; usuarios empleados validan QRs.
 *  - Mail 28/02: reporte de cuánto se facturó por día y cuántas entradas se vendieron.
 *  - Mail 10/03: exportar el reporte a PDF y Excel; gráfico de películas más vistas por semana
 *    y por mes y del producto de candy más vendido; log de actividad con fecha y hora.
 */
import fs from 'fs';
import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, Router, RouterStateSnapshot, UrlTree } from '@angular/router';
import { Compra } from '../models/compra';
import { ReporteFacturacionComponent } from '../componentes/admin/reporte-facturacion/reporte-facturacion';
import { GraficosVentasComponent } from '../componentes/admin/graficos-ventas/graficos-ventas';
import { AuditoriaService } from '../servicios/auditoria';
import { FuncionesService } from '../servicios/funciones';
import { CandyService } from '../servicios/candy';
import { roleGuard, rutaInicioPorRol } from '../guards/role-guard';
import { authGuard } from '../guards/auth-guard';
import { adminAccessGuard } from '../guards/admin-access-guard';
import { routes } from '../app.routes';
import { configurarTestBed, diaRelativo, loguear, SupabaseFake, vaciarPromesas } from '../../testing/supabase-fake';

const hace = (dias: number) => new Date(Date.now() - dias * 24 * 3600_000).toISOString();

function venta(parcial: Partial<Compra>): Compra {
  return {
    id: Math.random().toString(36), codigo: 'CINE-X', funcionId: 'f', peliculaTitulo: 'Matrix', salaNombre: 'Sala 1',
    funcionInicio: '', asientos: ['A-1'], totalEntradas: 5000, itemsCandy: [], totalCandy: 0, descuento: 0,
    creditoUsado: 0, totalFinal: 5000, puntosGanados: 0, qrData: '', estado: 'confirmada', creadoEn: hace(0), ...parcial,
  };
}

function ejecutarGuard(guard: typeof roleGuard, url: string, data: Record<string, any> = {}) {
  const route = { data } as unknown as ActivatedRouteSnapshot;
  const state = { url } as RouterStateSnapshot;
  return TestBed.runInInjectionContext(() => guard(route, state)) as Promise<boolean | UrlTree>;
}

describe('Administración, reportes y accesos', () => {
  let fake: SupabaseFake;

  beforeEach(() => {
    fake = configurarTestBed();
  });

  describe('Mail 28/02: facturación por día y entradas vendidas', () => {
    let reporte: ReporteFacturacionComponent;

    beforeEach(() => {
      reporte = TestBed.runInInjectionContext(() => new ReporteFacturacionComponent());
      reporte.compras.set([
        venta({ asientos: ['A-1', 'A-2'], totalEntradas: 10000, totalCandy: 3000, descuento: 1000, totalFinal: 12000 }),
        venta({ asientos: ['B-1'], totalFinal: 5000 }),
        venta({ estado: 'cancelada', totalFinal: 5000 }),
        venta({ creadoEn: hace(3), totalFinal: 7000 }),
      ]);
    });

    it('el filtro "hoy" muestra lo facturado en el día y las entradas vendidas', () => {
      reporte.seleccionarPreset('hoy');
      const m = reporte.metricas();
      expect(m.totalNeto).toBe(17000);
      expect(m.cantidadEntradas).toBe(3);
      expect(m.ordenesValidas).toBe(2);
    });

    it('las compras canceladas no suman a la facturación (se informan aparte)', () => {
      reporte.seleccionarPreset('hoy');
      expect(reporte.metricas()).toMatchObject({ totalCancelado: 5000, ordenesCanceladas: 1 });
    });

    it('se puede elegir un día puntual con el rango personalizado', () => {
      const dia = hace(3).slice(0, 10);
      reporte.seleccionarPreset('personalizado');
      reporte.fechaDesde.set(dia);
      reporte.fechaHasta.set(dia);
      expect(reporte.metricas().totalNeto).toBe(7000);
    });

    it('separa lo facturado en entradas, candy y descuentos', () => {
      reporte.seleccionarPreset('hoy');
      expect(reporte.metricas()).toMatchObject({ totalCandy: 3000, totalDescuentos: 1000 });
    });
  });

  describe('Mail 10/03: exportar el reporte', () => {
    it('exporta a PDF', () => {
      // En Node, jsPDF.save() escribe el archivo con fs: se intercepta para no crear archivos.
      const escribir = vi.spyOn(fs, 'writeFileSync').mockImplementation(() => undefined);
      const reporte = TestBed.runInInjectionContext(() => new ReporteFacturacionComponent());
      reporte.compras.set([venta({ codigo: 'CINE-PDF001' })]);
      reporte.exportarPDF();
      expect(escribir).toHaveBeenCalledTimes(1);
      const [nombre, contenido] = escribir.mock.calls[0];
      expect(String(nombre)).toMatch(/^Reporte_Contable_Facturacion_.*\.pdf$/);
      expect(String(contenido).startsWith('%PDF')).toBe(true);
    });

    it('exporta a Excel', () => {
      // XLSX.writeFile termina descargando un Blob: se intercepta el link de descarga.
      const crearUrl = vi.fn(() => 'blob:reporte');
      Object.assign(URL, { createObjectURL: crearUrl, revokeObjectURL: vi.fn() });
      const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
      const reporte = TestBed.runInInjectionContext(() => new ReporteFacturacionComponent());
      reporte.compras.set([venta({})]);
      reporte.exportarExcel();
      expect(crearUrl).toHaveBeenCalled();
      expect(click).toHaveBeenCalled();
    });
  });

  describe('Mail 10/03: gráficos de ventas', () => {
    let graficos: GraficosVentasComponent;

    beforeEach(() => {
      graficos = TestBed.runInInjectionContext(() => new GraficosVentasComponent());
      graficos.compras.set([
        venta({ peliculaTitulo: 'Matrix', asientos: ['A-1', 'A-2'], creadoEn: hace(1),
          itemsCandy: [{ productoId: 'p', nombre: 'Pochoclo', cantidad: 3, precioUnitario: 1, subtotal: 3 }] }),
        venta({ peliculaTitulo: 'Up', asientos: ['A-1'], creadoEn: hace(2),
          itemsCandy: [{ productoId: 'g', nombre: 'Gaseosa', cantidad: 1, precioUnitario: 1, subtotal: 1 }] }),
        venta({ peliculaTitulo: 'Up', asientos: ['A-1', 'A-2', 'A-3', 'A-4'], creadoEn: hace(20) }),
        venta({ peliculaTitulo: 'Up', asientos: ['A-1', 'A-2', 'A-3', 'A-4', 'A-5'], estado: 'cancelada', creadoEn: hace(1) }),
      ]);
    });

    it('la película más vista de la semana', () => {
      graficos.cambiarPeriodo('semana');
      expect(graficos.peliculaMasVista()).toMatchObject({ titulo: 'Matrix', boletos: 2 });
    });

    it('la película más vista del mes', () => {
      graficos.cambiarPeriodo('mes');
      expect(graficos.peliculaMasVista()).toMatchObject({ titulo: 'Up', boletos: 5 });
    });

    it('las entradas canceladas no cuentan como vistas', () => {
      graficos.cambiarPeriodo('historico');
      expect(graficos.rankingPeliculas().find((p) => p.titulo === 'Up')?.boletos).toBe(5);
    });

    it('el producto del candy más vendido', () => {
      expect(graficos.productoMasVendidoCandy()).toMatchObject({ nombre: 'Pochoclo', unidades: 3 });
    });
  });

  describe('Mail 10/03: log de actividad', () => {
    it('cada evento guarda la acción, el detalle y quién la hizo', async () => {
      await loguear({ id: 'admin-1', nombre: 'Laura', apellido: 'Admin', email: 'admin@cine.com', rol: 'admin' });
      await TestBed.inject(AuditoriaService).registrar('precio_modificado', 'Sala 1: $5000 → $6000');
      expect(fake.tabla('auditoria')[0]).toMatchObject({
        accion: 'precio_modificado', detalle: 'Sala 1: $5000 → $6000',
        usuario_id: 'admin-1', usuario_nombre: 'Laura Admin', usuario_rol: 'admin',
      });
    });

    it('los registros se leen del más nuevo al más viejo, con fecha y hora', async () => {
      fake.tabla('auditoria').push(
        { id: '1', accion: 'funcion_creada', detalle: 'vieja', creado_en: '2026-01-01T10:00:00Z' },
        { id: '2', accion: 'lectura_qr', detalle: 'nueva', creado_en: '2026-01-02T10:00:00Z' }
      );
      const registros = await TestBed.inject(AuditoriaService).obtenerRegistros();
      expect(registros.map((r) => r.detalle)).toEqual(['nueva', 'vieja']);
      expect(registros[0].creadoEn).toBe('2026-01-02T10:00:00Z');
    });

    it('registra quién creó una función', async () => {
      await loguear({ rol: 'admin', nombre: 'Laura', apellido: 'Admin' });
      fake.tabla('peliculas').push({ id: 'p1', titulo: 'Matrix', duracion: 100, fecha_estreno: diaRelativo(-5) });
      fake.tabla('salas').push({ id: 's1', nombre: 'Sala 1' });
      await TestBed.inject(FuncionesService).crearFuncionConValidacion(
        { peliculaId: 'p1', salaId: 's1', inicio: new Date(`${diaRelativo(2)}T18:00:00`).toISOString(), precio: 5000 },
        100
      );
      await vaciarPromesas();
      expect(fake.tabla('auditoria').find((a) => a['accion'] === 'funcion_creada')).toMatchObject({ usuario_nombre: 'Laura Admin' });
    });

    it('registra quién modificó un precio, con el valor anterior y el nuevo', async () => {
      await loguear({ rol: 'admin' });
      fake.tabla('productos_candy').push({ id: 'pr1', nombre: 'Pochoclo', categoria: 'pochoclo', precio: 3000 });
      await TestBed.inject(CandyService).actualizarProducto('pr1', { precio: 3500 });
      await vaciarPromesas();
      expect(fake.tabla('auditoria').find((a) => a['accion'] === 'precio_modificado')?.['detalle']).toMatch(/\$3000 → \$3500/);
    });
  });

  describe('Mail 06/02: usuarios admin y empleados', () => {
    it('el panel de admin está protegido por guard', () => {
      const admin = routes.find((r) => r.path === 'admin')!;
      expect(admin.canActivate).toContain(adminAccessGuard);
    });

    it('la pantalla de validar QR es solo para empleados y admin', () => {
      const validar = routes.find((r) => r.path === 'empleado/validar')!;
      expect(validar.canActivate).toContain(roleGuard);
      expect(validar.data?.['roles']).toEqual(['empleado', 'admin']);
    });

    it('un empleado entra a validar QR', async () => {
      await loguear({ rol: 'empleado' });
      expect(await ejecutarGuard(roleGuard, '/empleado/validar', { roles: ['empleado', 'admin'] })).toBe(true);
    });

    it('un cliente no entra a validar QR y vuelve a su inicio', async () => {
      await loguear({ rol: 'cliente' });
      const r = await ejecutarGuard(roleGuard, '/empleado/validar', { roles: ['empleado', 'admin'] });
      expect(TestBed.inject(Router).serializeUrl(r as UrlTree)).toBe('/home');
    });

    it('sin sesión, el guard manda al login recordando a dónde quería ir', async () => {
      const r = await ejecutarGuard(roleGuard, '/empleado/validar', { roles: ['empleado'] });
      expect(TestBed.inject(Router).serializeUrl(r as UrlTree)).toBe('/login?returnUrl=%2Fempleado%2Fvalidar');
    });

    it('el admin entra al panel; un empleado sin rol personalizado no', async () => {
      await loguear({ rol: 'admin' });
      expect(await ejecutarGuard(adminAccessGuard, '/admin')).toBe(true);
      await loguear({ id: 'emp', rol: 'empleado' });
      fake.rpcs['obtener_secciones_admin_usuario'] = () => [];
      const r = await ejecutarGuard(adminAccessGuard, '/admin');
      expect(TestBed.inject(Router).serializeUrl(r as UrlTree)).toBe('/empleado/validar');
    });

    it('cada rol tiene su pantalla de inicio', () => {
      expect(rutaInicioPorRol('admin')).toBe('/admin');
      expect(rutaInicioPorRol('empleado')).toBe('/empleado/validar');
      expect(rutaInicioPorRol('cliente')).toBe('/home');
    });

    it('un usuario logueado que abre el login va directo a su pantalla', async () => {
      await loguear({ rol: 'empleado' });
      fake.rpcs['obtener_secciones_admin_usuario'] = () => [];
      const r = await ejecutarGuard(authGuard, '/login');
      expect(TestBed.inject(Router).serializeUrl(r as UrlTree)).toBe('/empleado/validar');
    });
  });
});
