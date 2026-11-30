import { Injectable, inject } from '@angular/core';
import { CrearPeliculaDto, Pelicula } from '../models/pelicula';
import { BaseSupabaseService } from './base-supabase';
import { AuditoriaService } from './auditoria';

@Injectable({
  providedIn: 'root',
})
export class PeliculasService extends BaseSupabaseService<Pelicula> {
  protected readonly nombreTabla = 'peliculas';
  private auditoriaService = inject(AuditoriaService);

  async crearPelicula(datos: CrearPeliculaDto): Promise<Pelicula> {
    const pelicula = await this.insertar({
      titulo: datos.titulo,
      sinopsis: datos.sinopsis,
      duracion: Number(datos.duracion),
      generos: datos.generos,
      restriccion_edad: Number(datos.restriccionEdad),
      puntaje_compra: Number(datos.puntajeCompra),
      poster: datos.poster || null,
      fecha_estreno: datos.fechaEstreno,
      en_cartelera: datos.enCartelera ?? true,
      boletos_vendidos: Number(datos.boletosVendidos || 0),
      activa: true,
      preventa_activa: Boolean(datos.preventaActiva),
      preventa_porcentaje: Number(datos.preventaPorcentaje || 0),
      proximamente: Boolean(datos.proximamente),
    });

    void this.auditoriaService.registrar(
      'pelicula_creada',
      `Película: "${pelicula.titulo}" (${pelicula.duracion} min, +${pelicula.restriccionEdad})`
    );

    return pelicula;
  }

  async obtenerPeliculas(): Promise<Pelicula[]> {
    const peliculas = await this.obtenerTodos('fecha_estreno', false);

    // Sincronizar conteo real de boletos vendidos desde la tabla compras
    try {
      const { data: compras } = await this.supabase
        .from('compras')
        .select('pelicula_id, asientos, estado');

      if (compras && compras.length > 0) {
        const mapaBoletos = new Map<string, number>();
        for (const c of compras) {
          if (c.estado === 'cancelada' || !c.pelicula_id) continue;
          const cant = Array.isArray(c.asientos) && c.asientos.length > 0 ? c.asientos.length : 1;
          mapaBoletos.set(c.pelicula_id, (mapaBoletos.get(c.pelicula_id) || 0) + cant);
        }

        for (const p of peliculas) {
          const boletosCompras = mapaBoletos.get(p.id) || 0;
          p.boletosVendidos = Math.max(Number(p.boletosVendidos || 0), boletosCompras);
        }
      }
    } catch (err) {
      console.warn('No se pudo sincronizar boletos desde compras:', err);
    }

    return peliculas;
  }

  async actualizarPelicula(id: string, datos: Partial<CrearPeliculaDto>): Promise<Pelicula> {
    const payload: Record<string, any> = { ...datos };

    if (datos.duracion !== undefined) payload['duracion'] = Number(datos.duracion);
    if (datos.restriccionEdad !== undefined) payload['restriccionEdad'] = Number(datos.restriccionEdad);
    if (datos.puntajeCompra !== undefined) payload['puntajeCompra'] = Number(datos.puntajeCompra);
    if (datos.boletosVendidos !== undefined) payload['boletosVendidos'] = Number(datos.boletosVendidos);
    if (datos.enCartelera !== undefined) payload['enCartelera'] = Boolean(datos.enCartelera);
    if (datos.poster !== undefined) payload['poster'] = datos.poster || null;
    if (datos.preventaActiva !== undefined) {
      payload['preventaActiva'] = Boolean(datos.preventaActiva);
      payload['preventaPorcentaje'] = Number(datos.preventaPorcentaje || 0);
    }
    if (datos.proximamente !== undefined) payload['proximamente'] = Boolean(datos.proximamente);

    const anterior = datos.preventaActiva !== undefined ? await this.obtenerPorId(id) : null;

    const res = await this.actualizarAuto(id, payload);
    this.notificarCanalLocal(res);

    void this.auditoriaService.registrar(
      'pelicula_editada',
      `Película: "${res.titulo}"`
    );
    if (
      anterior &&
      (Boolean(anterior.preventaActiva) !== Boolean(res.preventaActiva) ||
        Number(anterior.preventaPorcentaje || 0) !== Number(res.preventaPorcentaje || 0) ||
        (anterior.fechaEstreno || '') !== (res.fechaEstreno || ''))
    ) {
      void this.auditoriaService.registrar(
        'precio_modificado',
        res.preventaActiva
          ? `Preventa de "${res.titulo}": ${res.preventaPorcentaje}% sobre el precio normal hasta el estreno (${res.fechaEstreno})`
          : `Preventa de "${res.titulo}" desactivada`
      );
    }

    return res;
  }

  /**
   * Una película de "Próximamente" recibió su primera función: pasa a preventa. Su estreno
   * pasa a ser el día de esa función, así la preventa corre los 7 días previos (con el % que
   * haya configurado el admin; sin %, se cobra el precio normal) y las alertas avisan ese día.
   */
  async pasarAPreventa(pelicula: Pelicula, fechaPrimeraFuncion: string): Promise<Pelicula> {
    const estreno = fechaPrimeraFuncion > (pelicula.fechaEstreno || '').slice(0, 10)
      ? fechaPrimeraFuncion
      : pelicula.fechaEstreno.slice(0, 10);
    const actualizada = await this.actualizar(pelicula.id, {
      proximamente: false,
      preventa_activa: true,
      fecha_estreno: estreno,
    });
    this.notificarCanalLocal(actualizada);
    void this.auditoriaService.registrar(
      'pelicula_editada',
      `Película "${actualizada.titulo}" pasó de Próximamente a preventa: estreno el ${estreno}, preventa ${Number(actualizada.preventaPorcentaje || 0)}%`
    );
    return actualizada;
  }

  async incrementarBoletosVendidos(peliculaId: string, cantidad: number): Promise<void> {
    if (!peliculaId || cantidad <= 0) return;
    try {
      const { data } = await this.supabase
        .from(this.nombreTabla)
        .select('boletos_vendidos')
        .eq('id', peliculaId)
        .maybeSingle();

      const actual = Number(data?.['boletos_vendidos'] || 0);
      const { data: updated } = await this.supabase
        .from(this.nombreTabla)
        .update({ boletos_vendidos: actual + cantidad })
        .eq('id', peliculaId)
        .select()
        .maybeSingle();

      if (updated) {
        this.notificarCanalLocal(this.mapear(updated));
      }
    } catch (err) {
      console.warn('No se pudo incrementar boletos_vendidos en pelicula:', err);
    }
  }

  private notificarCanalLocal(pelicula: Pelicula): void {
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        const bc = new BroadcastChannel('cinetp-peliculas-local');
        bc.postMessage({ pelicula });
        bc.close();
      } catch {}
    }
  }

  suscribirCambios(alCambiar: (pelicula: Pelicula) => void): import('@supabase/supabase-js').RealtimeChannel {
    return this.supabase
      .channel('cartelera-peliculas-realtime')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: this.nombreTabla,
        },
        (payload) => {
          const row = payload.new as Record<string, any> | undefined;
          if (row?.['id']) {
            alCambiar(this.mapear(row));
          }
        }
      )
      .subscribe();
  }

  async desuscribir(canal: import('@supabase/supabase-js').RealtimeChannel): Promise<void> {
    await this.supabase.removeChannel(canal);
  }

  protected override mapear(data: Record<string, any>): Pelicula {
    return {
      id: data['id'],
      titulo: data['titulo'],
      sinopsis: data['sinopsis'],
      duracion: data['duracion'],
      generos: data['generos'],
      restriccionEdad: data['restriccion_edad'],
      puntajeCompra: data['puntaje_compra'],
      poster: data['poster'],
      fechaEstreno: data['fecha_estreno'],
      activa: data['activa'] ?? true,
      enCartelera: data['en_cartelera'] ?? true,
      boletosVendidos: data['boletos_vendidos'] || 0,
      creadoEn: data['creado_en'],
      formato: data['formato'],
      idioma: data['idioma'],
      preventaActiva: Boolean(data['preventa_activa']),
      preventaPorcentaje: Number(data['preventa_porcentaje'] || 0),
      proximamente: Boolean(data['proximamente']),
    };
  }
}

