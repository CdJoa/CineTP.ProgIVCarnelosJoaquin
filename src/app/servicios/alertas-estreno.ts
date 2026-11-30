import { Injectable, inject } from '@angular/core';
import { SupabaseClientService } from './supabase-client';

const FALTA_SQL = 'Falta ejecutar supabase/alertas-estreno.sql en Supabase.';

/**
 * Alertas de "Próximamente" (mail del 08/03): el usuario pide que le avisen cuando abre la venta
 * de una película. El aviso lo genera procesar_alertas_estreno() en Supabase como una notificación
 * más, que llega en tiempo real por el canal de notificaciones.
 */
@Injectable({ providedIn: 'root' })
export class AlertasEstrenoService {
  private supabase = inject(SupabaseClientService).client;

  /** Ids de las películas para las que el usuario tiene una alerta pendiente. */
  async obtenerMisAlertas(usuarioId: string): Promise<Set<string>> {
    const { data, error } = await this.supabase
      .from('alertas_estreno')
      .select('pelicula_id')
      .eq('usuario_id', usuarioId)
      .is('avisada_en', null);
    if (error) throw new Error(this.traducirError(error));
    return new Set((data || []).map((row) => String(row['pelicula_id'])));
  }

  async activar(usuarioId: string, peliculaId: string): Promise<void> {
    const { error } = await this.supabase
      .from('alertas_estreno')
      .insert({ usuario_id: usuarioId, pelicula_id: peliculaId });
    // 23505: ya tenía la alerta activada (índice único): no es un error para el usuario.
    if (error && error.code !== '23505') throw new Error(this.traducirError(error));
  }

  async desactivar(usuarioId: string, peliculaId: string): Promise<void> {
    const { error } = await this.supabase
      .from('alertas_estreno')
      .delete()
      .eq('usuario_id', usuarioId)
      .eq('pelicula_id', peliculaId);
    if (error) throw new Error(this.traducirError(error));
  }

  /**
   * Genera las notificaciones de las películas que ya abrieron la venta. Es idempotente
   * (cada alerta se avisa una vez) y no lanza: si falla, el aviso sale en la próxima llamada.
   */
  async procesarPendientes(): Promise<number> {
    try {
      const { data, error } = await this.supabase.rpc('procesar_alertas_estreno');
      if (error) return 0;
      return Number(data || 0);
    } catch {
      return 0;
    }
  }

  private traducirError(error: { code?: string; message: string }): string {
    // 42P01: tabla inexistente · PGRST205: tabla no encontrada en el esquema
    if (['42P01', 'PGRST205'].includes(error.code || '')) return FALTA_SQL;
    return error.message;
  }
}
