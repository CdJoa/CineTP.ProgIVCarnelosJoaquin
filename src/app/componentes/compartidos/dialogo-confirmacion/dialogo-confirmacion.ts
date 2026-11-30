import { Component, ElementRef, effect, inject, viewChild } from '@angular/core';
import { ConfirmacionService } from '../../../servicios/confirmacion';

/**
 * Cuadro de confirmación de la app. Va una sola vez en app.html y muestra lo que pida
 * ConfirmacionService. Escape o tocar fuera cancelan; el foco arranca en "Cancelar"
 * para que un Enter apurado no ejecute una acción destructiva.
 */
@Component({
  selector: 'app-dialogo-confirmacion',
  standalone: true,
  templateUrl: './dialogo-confirmacion.html',
  styleUrl: './dialogo-confirmacion.css',
  host: {
    '(document:keydown.escape)': 'confirmacion.responder(false)',
  },
})
export class DialogoConfirmacion {
  readonly confirmacion = inject(ConfirmacionService);
  private botonCancelar = viewChild<ElementRef<HTMLButtonElement>>('botonCancelar');

  constructor() {
    effect(() => {
      if (this.confirmacion.pregunta()) {
        queueMicrotask(() => this.botonCancelar()?.nativeElement.focus());
      }
    });
  }
}
