import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { SupabaseClientService } from '../app/servicios/supabase-client';
import { Usuario } from '../app/models/usuario';
import { Auth } from '../app/servicios/auth';

/**
 * Supabase falso en memoria para los tests de requerimientos.
 * Implementa lo que usa la app: from().select/insert/update/delete/upsert con filtros
 * eq/neq/is/in, order, limit, single/maybeSingle; rpc(); auth; channel().
 * No se conecta a ninguna base real.
 */
type Fila = Record<string, any>;
type ErrorFake = { message: string; code?: string };

export interface LlamadaRpc {
  nombre: string;
  args: Record<string, any>;
}

class ConsultaFake implements PromiseLike<{ data: any; error: ErrorFake | null }> {
  private operacion: 'select' | 'insert' | 'update' | 'delete' | 'upsert' = 'select';
  private filtros: ((fila: Fila) => boolean)[] = [];
  private datos: any;
  private modo: 'muchos' | 'uno' | 'quizas' = 'muchos';
  private orden?: { columna: string; ascendente: boolean };
  private limite?: number;

  constructor(private db: SupabaseFake, private tabla: string) {}

  select(_columnas?: string): this {
    return this;
  }
  insert(datos: any): this {
    this.operacion = 'insert';
    this.datos = datos;
    return this;
  }
  update(datos: any): this {
    this.operacion = 'update';
    this.datos = datos;
    return this;
  }
  upsert(datos: any): this {
    this.operacion = 'upsert';
    this.datos = datos;
    return this;
  }
  delete(): this {
    this.operacion = 'delete';
    return this;
  }
  eq(columna: string, valor: any): this {
    this.filtros.push((f) => f[columna] === valor);
    return this;
  }
  neq(columna: string, valor: any): this {
    this.filtros.push((f) => f[columna] !== valor);
    return this;
  }
  is(columna: string, valor: any): this {
    this.filtros.push((f) => (valor === null ? f[columna] === null || f[columna] === undefined : f[columna] === valor));
    return this;
  }
  in(columna: string, valores: any[]): this {
    this.filtros.push((f) => valores.includes(f[columna]));
    return this;
  }
  order(columna: string, opciones?: { ascending?: boolean }): this {
    this.orden = { columna, ascendente: opciones?.ascending !== false };
    return this;
  }
  limit(n: number): this {
    this.limite = n;
    return this;
  }
  single(): this {
    this.modo = 'uno';
    return this;
  }
  maybeSingle(): this {
    this.modo = 'quizas';
    return this;
  }

  then<A = any, B = never>(
    ok?: ((valor: { data: any; error: ErrorFake | null }) => A | PromiseLike<A>) | null,
    mal?: ((motivo: any) => B | PromiseLike<B>) | null
  ): PromiseLike<A | B> {
    return Promise.resolve().then(() => this.ejecutar()).then(ok, mal);
  }

  private ejecutar(): { data: any; error: ErrorFake | null } {
    const errorForzado = this.db.errores[this.tabla];
    if (errorForzado) return { data: null, error: errorForzado };

    const filas = this.db.tabla(this.tabla);
    const coincide = (f: Fila) => this.filtros.every((filtro) => filtro(f));
    let resultado: Fila[];

    switch (this.operacion) {
      case 'insert':
      case 'upsert': {
        const nuevas = (Array.isArray(this.datos) ? this.datos : [this.datos]).map((d: Fila) => ({ ...d }));
        resultado = [];
        for (const nueva of nuevas) {
          const existente = this.operacion === 'upsert' && nueva['id'] !== undefined
            ? filas.find((f) => f['id'] === nueva['id'])
            : undefined;
          if (existente) {
            Object.assign(existente, nueva);
            resultado.push(existente);
          } else {
            nueva['id'] ??= `${this.tabla}-${++this.db.secuencia}`;
            filas.push(nueva);
            resultado.push(nueva);
          }
        }
        break;
      }
      case 'update':
        resultado = filas.filter(coincide);
        for (const f of resultado) Object.assign(f, this.datos);
        break;
      case 'delete':
        resultado = filas.filter(coincide);
        this.db.tablas[this.tabla] = filas.filter((f) => !coincide(f));
        break;
      default:
        resultado = filas.filter(coincide);
    }

    if (this.orden) {
      const { columna, ascendente } = this.orden;
      resultado = [...resultado].sort((a, b) => {
        const va = a[columna] ?? '';
        const vb = b[columna] ?? '';
        const cmp = va < vb ? -1 : va > vb ? 1 : 0;
        return ascendente ? cmp : -cmp;
      });
    }
    if (this.limite !== undefined) resultado = resultado.slice(0, this.limite);

    const copia = resultado.map((f) => ({ ...f }));
    if (this.modo === 'uno') {
      return copia.length
        ? { data: copia[0], error: null }
        : { data: null, error: { message: 'No rows found', code: 'PGRST116' } };
    }
    if (this.modo === 'quizas') return { data: copia[0] ?? null, error: null };
    return { data: copia, error: null };
  }
}

export class SupabaseFake {
  tablas: Record<string, Fila[]> = {};
  errores: Record<string, ErrorFake | undefined> = {};
  rpcs: Record<string, (args: Record<string, any>) => any> = {};
  llamadasRpc: LlamadaRpc[] = [];
  secuencia = 0;
  sesion: any = null;

  auth = {
    getSession: async () => ({ data: { session: this.sesion } }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    signInWithPassword: async (_c: any): Promise<any> => ({ data: { user: null }, error: { message: 'Invalid login credentials' } }),
    signUp: async (datos: { email: string; options?: { data?: Fila } }): Promise<any> => ({
      data: {
        user: { id: `auth-${++this.secuencia}`, email: datos.email, user_metadata: datos.options?.data || {} },
      },
      error: null,
    }),
    signOut: async () => ({ error: null }),
    setSession: async () => ({ data: {}, error: null }),
  };

  tabla(nombre: string): Fila[] {
    return (this.tablas[nombre] ??= []);
  }

  from(tabla: string): ConsultaFake {
    return new ConsultaFake(this, tabla);
  }

  async rpc(nombre: string, args: Record<string, any> = {}): Promise<{ data: any; error: ErrorFake | null }> {
    this.llamadasRpc.push({ nombre, args });
    const handler = this.rpcs[nombre];
    if (!handler) return { data: null, error: { message: `RPC ${nombre} no simulada`, code: 'PGRST202' } };
    try {
      return { data: await handler(args), error: null };
    } catch (e) {
      return { data: null, error: { message: e instanceof Error ? e.message : String(e) } };
    }
  }

  channel(_nombre: string) {
    const canal = {
      callbacks: [] as ((payload: any) => void)[],
      on(_tipo: string, _filtro: any, cb: (payload: any) => void) {
        canal.callbacks.push(cb);
        return canal;
      },
      subscribe() {
        return canal;
      },
      unsubscribe() {},
    };
    this.canales.push(canal);
    return canal;
  }

  canales: { callbacks: ((payload: any) => void)[] }[] = [];

  async removeChannel() {
    return 'ok';
  }

  llamadas(nombre: string): LlamadaRpc[] {
    return this.llamadasRpc.filter((l) => l.nombre === nombre);
  }
}

/** Configura TestBed con el Supabase falso y un router vacío. */
export function configurarTestBed(extraProviders: any[] = []): SupabaseFake {
  const fake = new SupabaseFake();
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      { provide: SupabaseClientService, useValue: { client: fake } },
      ...extraProviders,
    ],
  });
  return fake;
}

/** Fecha YYYY-MM-DD de hace `anios` años (para armar edades exactas). */
export function nacidoHace(anios: number, diasExtra = 0): string {
  const d = new Date();
  d.setFullYear(d.getFullYear() - anios);
  d.setDate(d.getDate() - diasExtra);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Fecha local YYYY-MM-DD desplazada `dias` desde hoy. */
export function diaRelativo(dias: number): string {
  const d = new Date();
  d.setDate(d.getDate() + dias);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function usuarioDePrueba(parcial: Partial<Usuario> = {}): Usuario {
  return {
    id: 'u-1',
    email: 'cliente@test.com',
    nombre: 'Ana',
    apellido: 'Pérez',
    fechaNacimiento: nacidoHace(30),
    rol: 'cliente',
    puntos: 0,
    credito: 0,
    ...parcial,
  };
}

/**
 * Deja un usuario logueado en el servicio Auth. Espera a que Auth termine de restaurar
 * la sesión (asíncrono en su constructor) para que no pise el usuario con null.
 */
export async function loguear(parcial: Partial<Usuario> = {}): Promise<Usuario> {
  const auth = TestBed.inject(Auth);
  await vaciarPromesas();
  const usuario = usuarioDePrueba(parcial);
  auth.usuarioActual.set(usuario);
  return usuario;
}

/** Espera a que se resuelvan las promesas pendientes (auditoría "fire and forget", etc.). */
export async function vaciarPromesas(): Promise<void> {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
}
