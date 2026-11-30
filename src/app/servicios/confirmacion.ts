import { Injectable, signal } from '@angular/core';

export interface OpcionesConfirmacion {
  titulo?: string;
  textoAceptar?: string;
  textoCancelar?: string;
  /** Acción destructiva (cancelar, borrar): el botón de aceptar se muestra en rojo. */
  peligro?: boolean;
}

interface PreguntaPendiente extends Required<OpcionesConfirmacion> {
  mensaje: string;
  responder: (aceptado: boolean) => void;
}

/**
 * Reemplaza al confirm() del navegador por un cuadro propio de la app (DialogoConfirmacion).
 * El confirm() nativo deja de funcionar si el usuario marcó "no permitir más diálogos":
 * devuelve false sin mostrar nada y la acción no se ejecuta.
 * Uso: `if (!(await this.confirmacion.preguntar('¿Seguro?', { peligro: true }))) return;`
 */
@Injectable({ providedIn: 'root' })
export class ConfirmacionService {
  readonly pregunta = signal<PreguntaPendiente | null>(null);

  preguntar(mensaje: string, opciones: OpcionesConfirmacion = {}): Promise<boolean> {
    // Si quedó una pregunta abierta, se responde que no antes de mostrar la nueva.
    this.pregunta()?.responder(false);
    return new Promise<boolean>((resolve) => {
      this.pregunta.set({
        mensaje,
        titulo: opciones.titulo ?? 'Confirmar acción',
        textoAceptar: opciones.textoAceptar ?? 'Aceptar',
        textoCancelar: opciones.textoCancelar ?? 'Cancelar',
        peligro: opciones.peligro ?? false,
        responder: (aceptado) => {
          this.pregunta.set(null);
          resolve(aceptado);
        },
      });
    });
  }

  responder(aceptado: boolean): void {
    this.pregunta()?.responder(aceptado);
  }
}
