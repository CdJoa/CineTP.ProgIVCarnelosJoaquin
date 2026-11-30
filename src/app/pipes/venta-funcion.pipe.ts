import { Pipe, PipeTransform } from '@angular/core';
import { Funcion } from '../models/funcion';
import { aperturaVentaFuncion, formatearFechaCorta, ventaFuncionHabilitada } from '../utils/preventa';

/**
 * Aviso corto de cuándo abre la venta de una función ("🗓️ Venta desde el 02/12"),
 * o null si ya se pueden comprar entradas. La venta abre 7 días antes de cada función.
 * Uso: `{{ (fn | ventaFuncion) || 'Comprar' }}`
 *
 * Es pura: Angular solo la recalcula cuando cambia la función, no en cada detección de cambios.
 */
@Pipe({
  name: 'ventaFuncion',
  standalone: true,
})
export class VentaFuncionPipe implements PipeTransform {
  transform(funcion: Pick<Funcion, 'inicio'> | null | undefined): string | null {
    if (!funcion || ventaFuncionHabilitada(funcion.inicio)) return null;
    const apertura = aperturaVentaFuncion(funcion.inicio)!;
    return `🗓️ Venta desde el ${formatearFechaCorta(apertura).slice(0, 5)}`;
  }
}
