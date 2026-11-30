/**
 * Requerimientos de usuarios, cupones y restricción de edad.
 *  - Mail 01/01: el registro pide mail, nombre, apellido, fecha de nacimiento, tipo de sangre,
 *    color de ojos y días de vacaciones. Cupón de 20% en la primera compra. Se puede comprar anónimo.
 *  - Mail 30/01: el porcentaje del cupón de primera compra es configurable. Cupones solo para
 *    mayores de 50 años.
 *  - Mail 12/02: películas +13 / +18; los menores no pueden comprar y el ticket avisa que
 *    deben ir con un adulto.
 */
import { TestBed } from '@angular/core/testing';
import { FormBuilder, FormControl } from '@angular/forms';
import { Auth } from '../servicios/auth';
import { CuponesService } from '../servicios/cupones';
import { ComprasService } from '../servicios/compras';
import { registroValidators, fechaNacimientoValidator } from '../validators/registro';
import { crearFormularioCupon } from '../validators/cupon';
import { configurarTestBed, diaRelativo, loguear, nacidoHace, SupabaseFake } from '../../testing/supabase-fake';

const datosRegistro = {
  email: 'nuevo@test.com',
  password: 'secreta123',
  nombre: 'Juan',
  apellido: 'Gómez',
  fechaNacimiento: nacidoHace(25),
  tipoSangre: 'O+',
  colorOjos: 'marrones',
  diasVacaciones: 14,
};

describe('Usuarios, cupones y restricción de edad', () => {
  let fake: SupabaseFake;

  beforeEach(() => {
    fake = configurarTestBed();
  });

  describe('Mail 01/01: datos del registro', () => {
    it('los siete datos pedidos son obligatorios', () => {
      const campos = ['email', 'nombre', 'apellido', 'fechaNacimiento', 'tipoSangre', 'colorOjos', 'diasVacaciones'] as const;
      for (const campo of campos) {
        const control = new FormControl('', registroValidators[campo]);
        expect(control.hasError('required')).toBe(true);
      }
    });

    it('valida el mail y que los días de vacaciones sean un número no negativo', () => {
      expect(new FormControl('no-es-mail', registroValidators.email).valid).toBe(false);
      expect(new FormControl('a@b.com', registroValidators.email).valid).toBe(true);
      expect(new FormControl('-3', registroValidators.diasVacaciones).valid).toBe(false);
      expect(new FormControl('15', registroValidators.diasVacaciones).valid).toBe(true);
    });

    it('la fecha de nacimiento no puede ser futura ni inexistente', () => {
      expect(fechaNacimientoValidator(new FormControl(diaRelativo(5)))).toEqual({ fechaFutura: true });
      expect(fechaNacimientoValidator(new FormControl('2001-02-31'))).toEqual({ fechaInvalida: true });
      expect(fechaNacimientoValidator(new FormControl('1995-06-15'))).toBeNull();
    });

    it('al registrarse se guardan todos los datos en la tabla usuarios con rol cliente', async () => {
      const resultado = await TestBed.inject(Auth).registro(datosRegistro);
      expect(resultado.exito).toBe(true);
      const fila = fake.tabla('usuarios')[0];
      expect(fila).toMatchObject({
        email: 'nuevo@test.com',
        nombre: 'Juan',
        apellido: 'Gómez',
        fecha_nacimiento: datosRegistro.fechaNacimiento,
        tipo_sangre: 'O+',
        color_ojos: 'marrones',
        dias_vacaciones: 14,
        rol: 'cliente',
      });
    });
  });

  describe('Mail 01/01 + 30/01: cupón de primera compra configurable', () => {
    it('al registrarse recibe un cupón de bienvenida del 20% (se crea si no existe)', async () => {
      await TestBed.inject(Auth).registro(datosRegistro);
      const cupon = fake.tabla('cupones').find((c) => c['es_primera_compra']);
      expect(cupon?.['porcentaje_descuento']).toBe(20);
      const usuarioId = fake.tabla('usuarios')[0]['id'];
      expect(fake.tabla('cupones_usuario')).toContainEqual(
        expect.objectContaining({ usuario_id: usuarioId, cupon_id: cupon!['id'], usado: false })
      );
    });

    it('si el admin cambió el porcentaje, el nuevo usuario recibe el cupón configurado', async () => {
      fake.tabla('cupones').push({
        id: 'c-bienvenida', codigo: 'BIENVENIDA', nombre: 'Bienvenida', descripcion: 'Primera compra',
        porcentaje_descuento: 35, es_primera_compra: true, activo: true,
      });
      await TestBed.inject(CuponesService).asignarCuponRegistro('u-9');
      expect(fake.tabla('cupones')).toHaveLength(1);
      expect(fake.tabla('cupones_usuario')[0]['cupon_id']).toBe('c-bienvenida');
    });

    it('el porcentaje del cupón se puede configurar entre 1% y 100%', () => {
      const form = crearFormularioCupon(new FormBuilder());
      const pct = form.get('porcentajeDescuento')!;
      pct.setValue(0);
      expect(pct.valid).toBe(false);
      pct.setValue(101);
      expect(pct.valid).toBe(false);
      pct.setValue(35);
      expect(pct.valid).toBe(true);
    });

    it('el cupón de primera compra deja de ofrecerse después de la primera compra', async () => {
      fake.tabla('cupones').push({ id: 'c1', codigo: 'BIENVENIDA', porcentaje_descuento: 20, es_primera_compra: true, activo: true });
      fake.tabla('cupones_usuario').push({ usuario_id: 'u-1', cupon_id: 'c1', usado: false });
      const cupones = TestBed.inject(CuponesService);
      expect(await cupones.obtenerCuponesDisponiblesUsuario('u-1', 30, true)).toHaveLength(1);
      expect(await cupones.obtenerCuponesDisponiblesUsuario('u-1', 30, false)).toHaveLength(0);
    });

    it('un cupón usado no se puede volver a usar', async () => {
      fake.tabla('cupones').push({ id: 'c1', codigo: 'BIENVENIDA', porcentaje_descuento: 20, es_primera_compra: true, activo: true });
      fake.tabla('cupones_usuario').push({ usuario_id: 'u-1', cupon_id: 'c1', usado: false });
      const cupones = TestBed.inject(CuponesService);
      await cupones.marcarCuponUsado('u-1', 'c1');
      expect(fake.tabla('cupones_usuario')[0]['usado']).toBe(true);
      expect(await cupones.obtenerCuponesDisponiblesUsuario('u-1', 30, false)).toHaveLength(0);
    });
  });

  describe('Mail 30/01: cupones para mayores de 50 años', () => {
    beforeEach(() => {
      fake.tabla('cupones').push({
        id: 'c50', codigo: 'MAYOR50', nombre: '+50', descripcion: 'Mayores de 50',
        porcentaje_descuento: 30, edad_minima_requerida: 50, es_primera_compra: false, activo: true,
      });
    });

    it('se asigna a un usuario de 50 años o más', async () => {
      const cupones = await TestBed.inject(CuponesService).obtenerCuponesDisponiblesUsuario('u-1', 50, false);
      expect(cupones.map((c) => c.codigo)).toEqual(['MAYOR50']);
    });

    it('no se ofrece a un usuario de 49 años', async () => {
      const cupones = await TestBed.inject(CuponesService).obtenerCuponesDisponiblesUsuario('u-1', 49, false);
      expect(cupones).toHaveLength(0);
      expect(fake.tabla('cupones_usuario')).toHaveLength(0);
    });

    it('al registrarse con más de 50 años recibe el cupón automáticamente', async () => {
      await TestBed.inject(Auth).registro({ ...datosRegistro, fechaNacimiento: nacidoHace(62) });
      const usuarioId = fake.tabla('usuarios')[0]['id'];
      expect(fake.tabla('cupones_usuario').some((a) => a['usuario_id'] === usuarioId && a['cupon_id'] === 'c50')).toBe(true);
    });

    it('la edad mínima del cupón es opcional y está entre 0 y 120', () => {
      const form = crearFormularioCupon(new FormBuilder());
      const edad = form.get('edadMinimaRequerida')!;
      edad.setValue(null);
      expect(edad.valid).toBe(true);
      edad.setValue(150);
      expect(edad.valid).toBe(false);
    });
  });

  describe('Mail 01/01: compra anónima', () => {
    it('se puede comprar sin estar registrado (la compra queda sin usuario y no suma puntos)', async () => {
      fake.rpcs['crear_compra_con_credito'] = ({ p_compra }) => ({ ...p_compra, id: 'compra-1' });
      const compra = await TestBed.inject(ComprasService).crearCompra({
        funcionId: 'f1', peliculaTitulo: 'X', salaNombre: 'Sala 1', funcionInicio: '2030-01-01T18:00:00Z',
        asientos: ['A-1'], totalEntradas: 5000, totalFinal: 5000,
      });
      expect(compra.id).toBe('compra-1');
      const enviado = fake.llamadas('crear_compra_con_credito')[0].args['p_compra'];
      expect(enviado['usuario_id']).toBeNull();
      expect(fake.tabla('usuarios')).toHaveLength(0);
    });
  });

  describe('Mail 12/02: restricción de edad', () => {
    let auth: Auth;
    beforeEach(() => (auth = TestBed.inject(Auth)));

    it('las películas aptas para todo público no tienen bloqueo, aunque sea anónimo', () => {
      expect(auth.motivoBloqueoPorEdad(0)).toBeNull();
    });

    it('un usuario de 17 años no puede comprar una película +18', async () => {
      await loguear({ fechaNacimiento: nacidoHace(17) });
      expect(auth.motivoBloqueoPorEdad(18)).toMatch(/mayores de 18/);
    });

    it('un usuario que cumple 18 hoy sí puede comprar una película +18', async () => {
      await loguear({ fechaNacimiento: nacidoHace(18) });
      expect(auth.motivoBloqueoPorEdad(18)).toBeNull();
    });

    it('un usuario de 12 años no puede comprar una +13, pero uno de 13 sí', async () => {
      await loguear({ fechaNacimiento: nacidoHace(12) });
      expect(auth.motivoBloqueoPorEdad(13)).not.toBeNull();
      await loguear({ fechaNacimiento: nacidoHace(13) });
      expect(auth.motivoBloqueoPorEdad(13)).toBeNull();
    });

    it('un anónimo no puede comprar una película con restricción (no se puede verificar la edad)', () => {
      expect(auth.motivoBloqueoPorEdad(13)).toMatch(/Iniciá sesión/);
    });

    it('la compra de una película con restricción lleva la edad mínima para avisar del adulto', async () => {
      fake.tabla('peliculas').push({ id: 'p18', titulo: 'Terror', restriccion_edad: 18, fecha_estreno: '2020-01-01' });
      const [compra] = await TestBed.inject(ComprasService).enriquecerCompras([{
        id: 'c', codigo: 'CINE-1', funcionId: '', peliculaId: 'p18', peliculaTitulo: 'Terror', salaNombre: 'Sala',
        funcionInicio: '', asientos: ['A-1'], totalEntradas: 1, itemsCandy: [], totalCandy: 0, descuento: 0,
        creditoUsado: 0, totalFinal: 1, puntosGanados: 1, qrData: '', estado: 'confirmada', creadoEn: '',
      }]);
      // pago.html muestra "Los menores deben ingresar acompañados por un adulto" cuando restriccionEdad > 0
      expect(compra.restriccionEdad).toBe(18);
    });
  });
});
