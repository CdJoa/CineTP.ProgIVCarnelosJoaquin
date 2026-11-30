import { Pelicula } from '../models/pelicula';

export const PREVENTA_PORCENTAJE_MIN = -50;
export const PREVENTA_PORCENTAJE_MAX = 50;

/** Fecha local en formato YYYY-MM-DD (no UTC, para que el cambio ocurra a medianoche en Argentina). */
export function fechaLocalIso(fecha: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${fecha.getFullYear()}-${pad(fecha.getMonth() + 1)}-${pad(fecha.getDate())}`;
}

/**
 * El admin tildó la preventa y el estreno todavía no llegó. Puede faltar más de una semana:
 * la preventa queda programada y empieza sola cuando abre la venta.
 */
export function preventaConfigurada(
  pelicula: Pick<Pelicula, 'preventaActiva' | 'fechaEstreno'> | null | undefined,
  ahora: Date = new Date()
): boolean {
  if (!pelicula?.preventaActiva || !pelicula.fechaEstreno) return false;
  return fechaLocalIso(ahora) < pelicula.fechaEstreno.slice(0, 10);
}

/**
 * Una película está en preventa durante los 7 días previos al estreno (mail del 08/03:
 * "abrir la venta 7 días antes del estreno con un precio especial de preventa").
 * Antes de eso está en Próximamente; desde el estreno se cobra el precio normal.
 * No hace falta ningún proceso que la prenda o la apague: se calcula con la fecha.
 */
export function estaEnPreventa(
  pelicula: Pick<Pelicula, 'preventaActiva' | 'fechaEstreno'> | null | undefined,
  ahora: Date = new Date()
): boolean {
  return preventaConfigurada(pelicula, ahora) && ventaHabilitada(pelicula, ahora);
}

/**
 * Primer día en que se pueden programar funciones de la película (YYYY-MM-DD):
 * el estreno, o hoy si el estreno ya pasó. Antes del estreno solo hay venta anticipada.
 */
export function primerDiaFunciones(
  pelicula: Pick<Pelicula, 'fechaEstreno'> | null | undefined,
  ahora: Date = new Date()
): string {
  const hoy = fechaLocalIso(ahora);
  const estreno = pelicula?.fechaEstreno?.slice(0, 10);
  return estreno && estreno > hoy ? estreno : hoy;
}

/** La venta de entradas abre esta cantidad de días antes del estreno (mail del 08/03). */
export const DIAS_PREVENTA = 7;

/** Día en que abre la venta de entradas (YYYY-MM-DD): una semana antes del estreno. */
export function aperturaVenta(pelicula: Pick<Pelicula, 'fechaEstreno'> | null | undefined): string | null {
  if (!pelicula?.fechaEstreno) return null;
  const apertura = new Date(`${pelicula.fechaEstreno.slice(0, 10)}T00:00:00`);
  apertura.setDate(apertura.getDate() - DIAS_PREVENTA);
  return fechaLocalIso(apertura);
}

/** Días de la preventa (YYYY-MM-DD): desde la apertura hasta el día anterior al estreno. */
export interface RangoPreventa {
  desde: string;
  hasta: string;
  estreno: string;
}

export function rangoPreventa(fechaEstreno: string | null | undefined): RangoPreventa | null {
  const estreno = String(fechaEstreno || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(estreno)) return null;
  const hasta = new Date(`${estreno}T00:00:00`);
  if (isNaN(hasta.getTime())) return null;
  hasta.setDate(hasta.getDate() - 1);
  return { desde: aperturaVenta({ fechaEstreno: estreno })!, hasta: fechaLocalIso(hasta), estreno };
}

/** Se pueden comprar entradas si ya se llegó a la apertura (o la película no tiene estreno cargado). */
export function ventaHabilitada(
  pelicula: Pick<Pelicula, 'fechaEstreno'> | null | undefined,
  ahora: Date = new Date()
): boolean {
  const apertura = aperturaVenta(pelicula);
  return !apertura || fechaLocalIso(ahora) >= apertura;
}

/**
 * Día en que abre la venta de una función (YYYY-MM-DD): 7 días antes del día de la función.
 * Como ninguna función es anterior al estreno, esto también respeta la apertura de la película.
 */
export function aperturaVentaFuncion(inicioFuncion: string | null | undefined): string | null {
  if (!inicioFuncion) return null;
  const apertura = new Date(inicioFuncion);
  if (isNaN(apertura.getTime())) return null;
  apertura.setHours(0, 0, 0, 0);
  apertura.setDate(apertura.getDate() - DIAS_PREVENTA);
  return fechaLocalIso(apertura);
}

/** Se pueden comprar entradas de esta función: faltan 7 días o menos y la película ya abrió la venta. */
export function ventaFuncionHabilitada(
  inicioFuncion: string | null | undefined,
  pelicula?: Pick<Pelicula, 'fechaEstreno'> | null,
  ahora: Date = new Date()
): boolean {
  const apertura = aperturaVentaFuncion(inicioFuncion);
  const funcionAbierta = !apertura || fechaLocalIso(ahora) >= apertura;
  return funcionAbierta && ventaHabilitada(pelicula, ahora);
}

/** YYYY-MM-DD → DD/MM/AAAA */
export function formatearFechaCorta(fechaIso: string): string {
  const [anio, mes, dia] = fechaIso.slice(0, 10).split('-');
  return `${dia}/${mes}/${anio}`;
}

/** Aplica el porcentaje de preventa (-50% a +50%) al precio normal de la función. */
export function aplicarPorcentaje(precioNormal: number, porcentaje: number): number {
  const pct = Math.min(PREVENTA_PORCENTAJE_MAX, Math.max(PREVENTA_PORCENTAJE_MIN, Number(porcentaje) || 0));
  return Math.round(Number(precioNormal || 0) * (1 + pct / 100));
}

/** Precio que corresponde cobrar hoy para una función de esta película. */
export function precioVigente(
  precioNormal: number,
  pelicula: Pick<Pelicula, 'preventaActiva' | 'fechaEstreno' | 'preventaPorcentaje'> | null | undefined,
  ahora: Date = new Date()
): number {
  if (!estaEnPreventa(pelicula, ahora)) return Number(precioNormal || 0);
  return aplicarPorcentaje(precioNormal, pelicula?.preventaPorcentaje || 0);
}

/** Texto legible del ajuste, ej: "20% más barato", "10% más caro", "mismo precio". */
export function describirPorcentaje(porcentaje: number): string {
  const pct = Number(porcentaje) || 0;
  if (pct === 0) return 'mismo precio que el normal';
  return pct < 0 ? `${Math.abs(pct)}% más barato` : `${pct}% más caro`;
}
