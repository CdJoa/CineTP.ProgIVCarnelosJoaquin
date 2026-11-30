import { Directive, computed, input } from '@angular/core';
import { TipoFila } from '../models/sala';
import { tipoButaca } from '../servicios/sala';

const DESCRIPCION: Record<TipoFila, string> = {
  comun: 'común',
  vip: 'VIP (precio diferencial)',
  discapacitado: 'accesible para personas con discapacidad',
};

/**
 * Marca una butaca según su tipo, a partir del id (ej: "R-5"). Las VIP (filas R, S y T)
 * y las accesibles (fila J) cambian de color y suman la etiqueta "VIP" o "♿", para que el
 * cliente sepa qué está comprando antes de pagar (mail 10/03).
 * Uso: `<span [appTipoButaca]="asientoId">{{ asientoId }}</span>`
 *
 * Los estilos (.butaca-vip / .butaca-accesible) están en styles.css porque la directiva
 * se usa en varias pantallas.
 */
@Directive({
  selector: '[appTipoButaca]',
  standalone: true,
  host: {
    '[class.butaca-vip]': "tipo() === 'vip'",
    '[class.butaca-accesible]': "tipo() === 'discapacitado'",
    '[attr.title]': 'descripcion()',
    '[attr.aria-label]': 'descripcion()',
  },
})
export class TipoButacaDirective {
  readonly appTipoButaca = input.required<string>();

  readonly tipo = computed<TipoFila>(() => tipoButaca(this.appTipoButaca()));
  readonly descripcion = computed(() => `Butaca ${this.appTipoButaca()}, ${DESCRIPCION[this.tipo()]}`);
}
