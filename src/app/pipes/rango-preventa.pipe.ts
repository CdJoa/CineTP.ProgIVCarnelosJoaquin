import { Pipe, PipeTransform } from '@angular/core';
import { formatearFechaCorta, rangoPreventa } from '../utils/preventa';

export interface RangoPreventaLegible {
  desde: string;   // DD/MM/AAAA: abre la venta (7 días antes del estreno)
  hasta: string;   // DD/MM/AAAA: último día con precio de preventa
  estreno: string; // DD/MM/AAAA: desde este día se cobra el precio normal
}

/**
 * Fechas de la preventa a partir del estreno, listas para mostrar, o null si la fecha no es válida.
 * Uso: `@if (fechaEstreno | rangoPreventa; as rango) { del {{ rango.desde }} al {{ rango.hasta }} }`
 *
 * Es pura: Angular solo la recalcula cuando cambia la fecha de estreno.
 */
@Pipe({
  name: 'rangoPreventa',
  standalone: true,
})
export class RangoPreventaPipe implements PipeTransform {
  transform(fechaEstreno: string | null | undefined): RangoPreventaLegible | null {
    const rango = rangoPreventa(fechaEstreno);
    if (!rango) return null;
    return {
      desde: formatearFechaCorta(rango.desde),
      hasta: formatearFechaCorta(rango.hasta),
      estreno: formatearFechaCorta(rango.estreno),
    };
  }
}
