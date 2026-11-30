import { Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';
import { RealtimeChannel } from '@supabase/supabase-js';
import { SupabaseClientService } from './supabase-client';

export interface Notificacion {
  id: string;
  usuarioId: string;
  titulo: string;
  mensaje: string;
  tipo: string;
  leida: boolean;
  metadata: Record<string, unknown>;
  creadoEn: string;
}

const VIGENCIA_OFERTA_MS = 15 * 60 * 1000;

@Injectable({ providedIn: 'root' })
export class NotificacionesService {
  private supabase = inject(SupabaseClientService).client;

  private router = inject(Router);
  private idsVistos = new Set<string>();
  private primeraCarga = true;

  /** El navegador permite notificaciones del sistema (Notification API). */
  get notificacionesDelSistemaDisponibles(): boolean {
    return typeof window !== 'undefined' && 'Notification' in window;
  }

  /**
   * Pide permiso para mostrar notificaciones del sistema. Los navegadores solo lo permiten
   * después de un clic, por eso se llama al anotarse en una lista de espera o activar una alerta.
   */
  async pedirPermisoSistema(): Promise<boolean> {
    if (!this.notificacionesDelSistemaDisponibles) return false;
    if (Notification.permission === 'granted') return true;
    if (Notification.permission === 'denied') return false;
    try {
      return (await Notification.requestPermission()) === 'granted';
    } catch {
      return false;
    }
  }

  /**
   * Recibe la lista actual de avisos y muestra como notificación del sistema los que no se
   * vieron en esta sesión. En la primera carga (al entrar a la app) solo las ofertas de lista
   * de espera, que vencen en 15 minutos y no pueden esperar.
   */
  detectarNuevos(lista: Notificacion[]): void {
    const nuevos = lista.filter((n) => !this.idsVistos.has(n.id));
    for (const n of lista) this.idsVistos.add(n.id);
    const aMostrar = this.primeraCarga ? nuevos.filter((n) => n.tipo === 'lista_espera') : nuevos;
    this.primeraCarga = false;
    for (const n of aMostrar) void this.mostrarEnSistema(n);
  }

  /** Al cerrar sesión se olvida lo visto, así otro usuario empieza de cero. */
  reiniciarVistos(): void {
    this.idsVistos.clear();
    this.primeraCarga = true;
  }

  /** Pantalla a la que lleva el aviso (comprar la butaca ofrecida, ver la película, reubicarse). */
  rutaDeAviso(n: Notificacion): string {
    const funcionId = String(n.metadata['funcion_id'] || '');
    const peliculaId = String(n.metadata['pelicula_id'] || '');
    if (n.tipo === 'lista_espera' && funcionId) return `/sala?funcionId=${encodeURIComponent(funcionId)}`;
    if ((n.tipo === 'alerta_estreno' || n.tipo === 'funcion_cancelada') && peliculaId) {
      return `/home?reubicar=${encodeURIComponent(peliculaId)}`;
    }
    return '/perfil';
  }

  /**
   * Muestra el aviso como notificación del sistema operativo (aunque la pestaña esté en segundo
   * plano). Con el service worker de la PWA, Angular abre la ruta al hacer clic (onActionClick);
   * sin él (por ejemplo en localhost) se usa la Notification común. Sin permiso no hace nada:
   * el aviso igual queda en "Avisos".
   */
  async mostrarEnSistema(n: Notificacion): Promise<void> {
    if (!this.notificacionesDelSistemaDisponibles || Notification.permission !== 'granted') return;
    const ruta = this.rutaDeAviso(n);
    const opciones: NotificationOptions & { data?: unknown } = {
      body: n.mensaje,
      icon: '/pochoclo.png',
      tag: `cinetp-${n.id}`, // evita duplicados si llega dos veces
      requireInteraction: n.tipo === 'lista_espera', // la oferta vence en 15 min: que no se cierre sola
      data: { onActionClick: { default: { operation: 'navigateLastFocusedOrOpen', url: ruta } } },
    };
    try {
      const registro = await navigator.serviceWorker?.getRegistration();
      if (registro?.active) {
        await registro.showNotification(n.titulo, opciones);
        return;
      }
      const notificacion = new Notification(n.titulo, opciones);
      notificacion.onclick = () => {
        window.focus();
        void this.router.navigateByUrl(ruta);
        notificacion.close();
      };
    } catch (err) {
      console.warn('No se pudo mostrar la notificación del sistema:', err);
    }
  }

  /**
   * Devuelve solo los avisos pendientes: los leídos/descartados no se muestran más.
   * Las ofertas de lista de espera vencidas (15 min) se descartan solas.
   */
  async obtenerMisNotificaciones(usuarioId: string): Promise<Notificacion[]> {
    const { data, error } = await this.supabase
      .from('notificaciones')
      .select('*')
      .eq('usuario_id', usuarioId)
      .eq('leida', false)
      .order('creado_en', { ascending: false })
      .limit(50);

    if (error) throw new Error(error.message);
    const lista: Notificacion[] = (data || []).map((row) => ({
      id: String(row['id']),
      usuarioId: String(row['usuario_id']),
      titulo: String(row['titulo'] || ''),
      mensaje: String(row['mensaje'] || ''),
      tipo: String(row['tipo'] || 'info'),
      leida: Boolean(row['leida']),
      metadata: (row['metadata'] || {}) as Record<string, unknown>,
      creadoEn: String(row['creado_en'] || ''),
    }));

    const vencidas = lista.filter((n) => this.ofertaVencida(n));
    if (vencidas.length > 0) {
      void this.marcarLeidas(vencidas.map((n) => n.id)).catch(() => undefined);
    }
    return lista.filter((n) => !this.ofertaVencida(n));
  }

  /** Una oferta de lista de espera deja de servir pasados los 15 minutos. */
  private ofertaVencida(n: Notificacion): boolean {
    if (n.tipo !== 'lista_espera') return false;
    const hasta = n.metadata['oferta_hasta']
      ? new Date(String(n.metadata['oferta_hasta'])).getTime()
      : new Date(n.creadoEn).getTime() + VIGENCIA_OFERTA_MS;
    return !isNaN(hasta) && Date.now() > hasta;
  }

  async marcarLeidas(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    const { error } = await this.supabase.from('notificaciones').update({ leida: true }).in('id', ids);
    if (error) throw new Error(error.message);
  }

  async marcarLeida(id: string): Promise<void> {
    const { error } = await this.supabase
      .from('notificaciones')
      .update({ leida: true })
      .eq('id', id);
    if (error) throw new Error(error.message);
  }

  suscribirCambios(usuarioId: string, alCambiar: () => void): RealtimeChannel {
    return this.supabase
      .channel(`notificaciones-usuario-${usuarioId}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'notificaciones',
        filter: `usuario_id=eq.${usuarioId}`,
      }, alCambiar)
      .subscribe();
  }
}
