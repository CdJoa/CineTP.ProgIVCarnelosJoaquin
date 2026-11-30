/**
 * Requerimientos del circuito de compra.
 *  - Mail 01/01: la compra genera el ticket con los datos y el QR para entrar.
 *  - Mail 30/01: productos de candy en categorías, comprados junto con la entrada; el mismo QR sirve para retirarlos.
 *  - Mail 06/02: empleados escanean el QR (sala y candy) o ingresan el código a mano; una vez usado deja de funcionar.
 *  - Mail 03/03: 1 punto por peso gastado; combos destacados en la compra.
 *  - Mail 10/03: cancelar hasta 2 horas antes, sin devolver dinero: queda crédito que se usa en otras compras.
 */
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormBuilder } from '@angular/forms';
import { TipoButacaDirective } from '../directivas/tipo-butaca.directive';
import { SalaService, tipoButaca } from '../servicios/sala';
import { ActivatedRoute } from '@angular/router';
import { ComprasService } from '../servicios/compras';
import { CandyService } from '../servicios/candy';
import { Auth } from '../servicios/auth';
import { Compra } from '../models/compra';
import { ProductoCandy } from '../models/candy';
import { CATEGORIAS_CANDY, crearFormularioCandy } from '../validators/candy';
import { ValidarEntrada } from '../componentes/empleado/validar-entrada/validar-entrada';
import { SeleccionCandyComponent } from '../componentes/candy/seleccion-candy/seleccion-candy';
import { PagoComponent } from '../componentes/pago/pago';
import { configurarTestBed, loguear, SupabaseFake, vaciarPromesas } from '../../testing/supabase-fake';

const rutaVacia = { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: new Map(), queryParams: {} } } };

function filaCompra(parcial: Record<string, any> = {}) {
  return {
    id: 'compra-1', codigo: 'CINE-ABC123', usuario_id: 'u-1', funcion_id: 'f1', pelicula_titulo: 'Matrix',
    asientos: ['A-1', 'A-2'], total_entradas: 10000, items_candy: [], total_candy: 0, descuento: 0,
    total_final: 10000, puntos_ganados: 10000, qr_data: '{"codigo":"CINE-ABC123"}', estado: 'confirmada',
    entrada_usada_en: null, candy_entregado_en: null, creado_en: new Date().toISOString(),
    ...parcial,
  };
}

function compra(parcial: Partial<Compra> = {}): Compra {
  return {
    id: 'c1', codigo: 'CINE-1', funcionId: 'f1', peliculaTitulo: 'Matrix', salaNombre: 'Sala 1',
    funcionInicio: new Date(Date.now() + 5 * 3600_000).toISOString(), asientos: ['A-1'], totalEntradas: 5000,
    itemsCandy: [], totalCandy: 0, descuento: 0, creditoUsado: 0, totalFinal: 5000, puntosGanados: 5000,
    qrData: '', estado: 'confirmada', creadoEn: new Date().toISOString(), ...parcial,
  };
}

const pochoclo: ProductoCandy = {
  id: 'pr1', nombre: 'Pochoclo grande', descripcion: 'Dulce', categoria: 'pochoclo', precio: 3000,
  puntajeCompra: 0, cantidadVendida: 0, activo: true,
};
const combo: ProductoCandy = {
  id: 'pr2', nombre: 'Combo pareja', descripcion: 'Entrada + pochoclo + bebida', categoria: 'combo', precio: 9000,
  puntajeCompra: 0, cantidadVendida: 0, activo: true,
};

describe('Compra, QR y candy', () => {
  let fake: SupabaseFake;

  beforeEach(() => {
    fake = configurarTestBed([rutaVacia]);
    fake.rpcs['crear_compra_con_credito'] = ({ p_compra }) => ({ ...p_compra, id: 'compra-nueva', credito_actual: 0 });
  });

  describe('Mail 01/01: ticket con código y QR', () => {
    it('cada compra tiene un código legible CINE-XXXXXX', () => {
      const codigo = TestBed.inject(ComprasService).generarCodigo();
      expect(codigo).toMatch(/^CINE-[A-Z2-9]{6}$/);
    });

    it('el QR guarda el código, la función, la sala, las butacas y el total', async () => {
      await TestBed.inject(ComprasService).crearCompra({
        funcionId: 'f1', peliculaTitulo: 'Matrix', salaNombre: 'Sala 1', funcionInicio: '2030-01-01T18:00:00Z',
        asientos: ['A-1', 'A-2'], totalEntradas: 10000, totalFinal: 10000,
      });
      const enviada = fake.llamadas('crear_compra_con_credito')[0].args['p_compra'];
      const qr = JSON.parse(enviada['qr_data']);
      expect(qr).toMatchObject({
        codigo: enviada['codigo'], funcionId: 'f1', pelicula: 'Matrix', sala: 'Sala 1', asientos: ['A-1', 'A-2'], total: 10000,
      });
    });

    it('el ticket se puede imprimir o guardar como PDF desde el navegador', () => {
      const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
      TestBed.runInInjectionContext(() => new PagoComponent()).imprimirTicket();
      expect(print).toHaveBeenCalled();
    });
  });

  describe('Mail 30/01: candy bar', () => {
    it('hay categorías de productos (pochoclos, bebidas, combos, etc.)', () => {
      expect(CATEGORIAS_CANDY.map((c) => c.value)).toEqual(expect.arrayContaining(['pochoclo', 'bebida', 'combo']));
    });

    it('el admin crea productos con nombre, descripción, categoría y precio', async () => {
      const form = crearFormularioCandy(new FormBuilder());
      expect(form.valid).toBe(false);
      form.patchValue({ nombre: 'Nachos', descripcion: 'Con queso cheddar', categoria: 'snacks', precio: 2500 });
      expect(form.valid).toBe(true);

      const creado = await TestBed.inject(CandyService).crearProducto(form.value);
      expect(creado).toMatchObject({ nombre: 'Nachos', categoria: 'snacks', precio: 2500 });
      await vaciarPromesas();
      expect(fake.tabla('auditoria').some((a) => a['accion'] === 'producto_candy_creado')).toBe(true);
    });

    it('el candy se suma al total de la entrada en la misma compra', () => {
      const candy = TestBed.runInInjectionContext(() => new SeleccionCandyComponent());
      candy.compraContexto.set({ funcionId: 'f1', asientos: ['A-1'], totalEntradas: 5000 });
      candy.productos.set([pochoclo]);
      candy.agregarProducto(pochoclo);
      candy.agregarProducto(pochoclo);
      expect(candy.totalCandy()).toBe(6000);
      expect(candy.totalFinal()).toBe(11000);
      expect(candy.itemsSeleccionados()).toEqual([{ producto: pochoclo, cantidad: 2 }]);
    });

    it('el cupón descuenta el porcentaje sobre entradas + candy', () => {
      const candy = TestBed.runInInjectionContext(() => new SeleccionCandyComponent());
      candy.compraContexto.set({ funcionId: 'f1', asientos: ['A-1'], totalEntradas: 5000 });
      candy.productos.set([pochoclo]);
      candy.agregarProducto(pochoclo);
      candy.toggleCupon({ id: 'c1', codigo: 'BIENVENIDA', nombre: '', descripcion: '', porcentajeDescuento: 20, esPrimeraCompra: true, activo: true });
      expect(candy.descuentoMonto()).toBe(1600);
      expect(candy.totalFinal()).toBe(6400);
    });
  });

  describe('Mail 03/03: combos destacados', () => {
    it('los combos se separan del resto para mostrarlos destacados', () => {
      const candy = TestBed.runInInjectionContext(() => new SeleccionCandyComponent());
      candy.productos.set([pochoclo, combo]);
      expect(candy.combos()).toEqual([combo]);
    });

    it('el combo tiene un precio fijo configurado por el admin', () => {
      const candy = TestBed.runInInjectionContext(() => new SeleccionCandyComponent());
      candy.compraContexto.set({ funcionId: 'f1', asientos: ['A-1'], totalEntradas: 0 });
      candy.productos.set([combo]);
      candy.agregarProducto(combo);
      expect(candy.totalCandy()).toBe(9000);
    });
  });

  describe('Mail 06/02: validación del QR', () => {
    beforeEach(() => {
      fake.tabla('compras').push(filaCompra({
        items_candy: [{ productoId: 'pr1', nombre: 'Pochoclo', cantidad: 1, precioUnitario: 3000, subtotal: 3000 }],
      }));
    });

    it('la primera lectura en la sala marca la entrada como usada', async () => {
      const r = await TestBed.inject(ComprasService).usarCompra('CINE-ABC123', 'entrada');
      expect(r.resultado).toBe('usada');
      expect(fake.tabla('compras')[0]).toMatchObject({ estado: 'usado' });
    });

    it('una vez validada, la entrada deja de funcionar', async () => {
      const compras = TestBed.inject(ComprasService);
      await compras.usarCompra('CINE-ABC123', 'entrada');
      expect((await compras.usarCompra('CINE-ABC123', 'entrada')).resultado).toBe('ya_usada');
    });

    it('el mismo QR sirve para retirar el candy, también una sola vez', async () => {
      const compras = TestBed.inject(ComprasService);
      expect((await compras.usarCompra('CINE-ABC123', 'candy')).resultado).toBe('usada');
      expect((await compras.usarCompra('CINE-ABC123', 'candy')).resultado).toBe('ya_usada');
    });

    it('retirar el candy primero no invalida la entrada a la sala', async () => {
      const compras = TestBed.inject(ComprasService);
      await compras.usarCompra('CINE-ABC123', 'candy');
      expect((await compras.usarCompra('CINE-ABC123', 'entrada')).resultado).toBe('usada');
    });

    it('una compra sin candy no entrega nada en el Candy Bar', async () => {
      fake.tabla('compras').push(filaCompra({ id: 'c2', codigo: 'CINE-SINCAN' }));
      expect((await TestBed.inject(ComprasService).usarCompra('CINE-SINCAN', 'candy')).resultado).toBe('sin_candy');
    });

    it('rechaza códigos inexistentes y compras canceladas', async () => {
      fake.tabla('compras').push(filaCompra({ id: 'c3', codigo: 'CINE-CANCEL', estado: 'cancelada' }));
      const compras = TestBed.inject(ComprasService);
      expect((await compras.usarCompra('CINE-NOEXIS', 'entrada')).resultado).toBe('inexistente');
      expect((await compras.usarCompra('CINE-CANCEL', 'entrada')).resultado).toBe('cancelada');
    });

    it('el empleado puede ingresar el código a mano (sin importar mayúsculas ni espacios)', async () => {
      const pantalla = TestBed.runInInjectionContext(() => new ValidarEntrada());
      pantalla.codigo.set('  cine-abc123 ');
      pantalla.validarManual();
      await vaciarPromesas();
      expect(pantalla.resultado()?.resultado).toBe('usada');
    });

    it('lee el código del JSON que tiene el QR', () => {
      const pantalla = TestBed.runInInjectionContext(() => new ValidarEntrada());
      expect(pantalla['extraerCodigo']('{"codigo":"CINE-ABC123","sala":"1"}')).toBe('CINE-ABC123');
      expect(pantalla['extraerCodigo']('CINE-ABC123')).toBe('CINE-ABC123');
    });

    it('cada lectura queda en el log de actividad', async () => {
      const pantalla = TestBed.runInInjectionContext(() => new ValidarEntrada());
      await pantalla.validar('CINE-ABC123', 'QR');
      await vaciarPromesas();
      const log = fake.tabla('auditoria').find((a) => a['accion'] === 'lectura_qr');
      expect(log?.['detalle']).toMatch(/CINE-ABC123.*QR.*ingreso a sala/);
    });
  });

  describe('Mail 03/03: puntos por compra', () => {
    it('un usuario registrado gana 1 punto por cada peso gastado', async () => {
      await loguear({ puntos: 100 });
      await TestBed.inject(ComprasService).crearCompra({
        usuarioId: 'u-1', funcionId: 'f1', peliculaTitulo: 'X', salaNombre: 'S', funcionInicio: '2030-01-01T00:00:00Z',
        asientos: ['A-1'], totalEntradas: 4500, totalFinal: 4500,
      });
      expect(fake.llamadas('crear_compra_con_credito')[0].args['p_compra']['puntos_ganados']).toBe(4500);
      expect(TestBed.inject(Auth).usuarioActual()?.puntos).toBe(4600);
    });
  });

  describe('Mail 10/03: saber que la butaca es VIP antes de pagar (directiva appTipoButaca)', () => {
    @Component({
      imports: [TipoButacaDirective],
      template: `<span class="pill" [appTipoButaca]="id()">{{ id() }}</span>`,
    })
    class ResumenDePrueba {
      id = signal('R-5');
    }

    function render(id: string) {
      const fixture = TestBed.createComponent(ResumenDePrueba);
      fixture.componentInstance.id.set(id);
      fixture.detectChanges();
      return fixture.nativeElement.querySelector('.pill') as HTMLElement;
    }

    it('las filas R, S y T son VIP; la J es accesible; el resto común', () => {
      expect(['R-1', 'S-10', 'T-28'].map(tipoButaca)).toEqual(['vip', 'vip', 'vip']);
      expect(tipoButaca('J-3')).toBe('discapacitado');
      expect(tipoButaca('A-1')).toBe('comun');
    });

    it('una butaca VIP en el resumen cambia de formato y dice que es VIP', () => {
      const pill = render('R-5');
      expect(pill.classList).toContain('butaca-vip');
      expect(pill.classList).toContain('pill');
      expect(pill.getAttribute('title')).toBe('Butaca R-5, VIP (precio diferencial)');
      expect(pill.textContent?.trim()).toBe('R-5');
    });

    it('una butaca accesible se marca distinto', () => {
      const pill = render('J-2');
      expect(pill.classList).toContain('butaca-accesible');
      expect(pill.classList).not.toContain('butaca-vip');
    });

    it('una butaca común no cambia de formato', () => {
      const pill = render('C-7');
      expect(pill.classList).not.toContain('butaca-vip');
      expect(pill.classList).not.toContain('butaca-accesible');
      expect(pill.getAttribute('title')).toBe('Butaca C-7, común');
    });

    it('el mapa de la sala usa la misma regla que la directiva', () => {
      const filas = TestBed.inject(SalaService).generarFilas();
      for (const fila of filas) expect(fila.tipo).toBe(tipoButaca(`${fila.letra}-1`));
    });
  });

  describe('Mail 10/03: cancelación con crédito', () => {
    it('se puede cancelar faltando más de 2 horas', () => {
      expect(TestBed.inject(ComprasService).puedeCancelar(compra())).toBe(true);
    });

    it('no se puede cancelar faltando menos de 2 horas', () => {
      const pronto = compra({ funcionInicio: new Date(Date.now() + 119 * 60_000).toISOString() });
      expect(TestBed.inject(ComprasService).puedeCancelar(pronto)).toBe(false);
    });

    it('no se puede cancelar una entrada ya usada o con el candy retirado', () => {
      const compras = TestBed.inject(ComprasService);
      expect(compras.puedeCancelar(compra({ estado: 'usado' }))).toBe(false);
      expect(compras.puedeCancelar(compra({ candyEntregadoEn: new Date().toISOString() }))).toBe(false);
    });

    it('cancelar no devuelve dinero: acredita saldo en la cuenta del usuario', async () => {
      await loguear({ credito: 0 });
      fake.rpcs['cancelar_compra'] = () => ({ puntos: 0, credito: 5000, credito_acreditado: 5000 });
      const acreditado = await TestBed.inject(ComprasService).cancelarCompra(compra());
      expect(acreditado).toBe(5000);
      expect(TestBed.inject(Auth).usuarioActual()?.credito).toBe(5000);
      await vaciarPromesas();
      expect(fake.tabla('auditoria').some((a) => a['accion'] === 'compra_cancelada')).toBe(true);
    });

    it('el crédito se usa junto con otro medio de pago: cubre una parte y el resto se paga', async () => {
      await loguear({ credito: 3000 });
      const candy = TestBed.runInInjectionContext(() => new SeleccionCandyComponent());
      candy.compraContexto.set({ funcionId: 'f1', asientos: ['A-1'], totalEntradas: 5000 });
      candy.aplicarCredito.set(true);
      expect(candy.creditoAplicado()).toBe(3000);
      expect(candy.totalAPagar()).toBe(2000);
    });

    it('el crédito nunca supera el total de la compra', async () => {
      await loguear({ credito: 20000 });
      const candy = TestBed.runInInjectionContext(() => new SeleccionCandyComponent());
      candy.compraContexto.set({ funcionId: 'f1', asientos: ['A-1'], totalEntradas: 5000 });
      candy.aplicarCredito.set(true);
      expect(candy.creditoAplicado()).toBe(5000);
      expect(candy.totalAPagar()).toBe(0);
    });

    it('la compra le pide al servidor descontar el crédito', async () => {
      await loguear({ credito: 3000 });
      await TestBed.inject(ComprasService).crearCompra({
        usuarioId: 'u-1', funcionId: 'f1', peliculaTitulo: 'X', salaNombre: 'S', funcionInicio: '2030-01-01T00:00:00Z',
        asientos: ['A-1'], totalEntradas: 5000, totalFinal: 5000, aplicarCredito: true,
      });
      expect(fake.llamadas('crear_compra_con_credito')[0].args['p_aplicar_credito']).toBe(true);
      expect(TestBed.inject(Auth).usuarioActual()?.credito).toBe(0);
    });
  });
});
