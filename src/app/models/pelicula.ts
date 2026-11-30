import type { Formato, Idioma } from './funcion';

export type { Formato, Idioma };

export type GenerosPelicula =
  | 'accion'
  | 'comedia'
  | 'drama'
  | 'terror'
  | 'romance'
  | 'animacion'
  | 'ciencia_ficcion'
  | 'documental'
  | 'thriller'
  | 'aventura'
  | 'fantasia'
  | 'musical';

export interface Pelicula {
  id: string;
  titulo: string;
  sinopsis: string;
  duracion: number;          // en minutos
  generos: GenerosPelicula[];
  restriccionEdad: number;   // edad mínima requerida (ej: 0, 13, 16, 18)
  puntajeCompra: number;     // puntos que otorga la compra
  poster?: string;           // URL de imagen de poster
  fechaEstreno: string;      // ISO date string
  activa: boolean;
  enCartelera: boolean;      // Visibilidad en cartelera pública
  boletosVendidos: number;   // Contador de entradas/boletos vendidos
  creadoEn?: string;
  formato?: Formato;
  idioma?: Idioma;
  // Preventa: durante los 7 días previos al estreno el precio de cada función se ajusta
  // por `preventaPorcentaje` (-50 a +50). Desde el estreno vuelve al normal.
  preventaActiva?: boolean;
  preventaPorcentaje?: number;
  // Próximamente: anunciada sin funciones todavía (solo el botón de alerta). Al crearle la
  // primera función pasa sola a preventa y su estreno pasa a ser el día de esa función.
  proximamente?: boolean;
}

export interface CrearPeliculaDto {
  titulo: string;
  sinopsis: string;
  duracion: number;
  generos: GenerosPelicula[];
  restriccionEdad: number;
  puntajeCompra: number;
  poster?: string;
  fechaEstreno: string;
  enCartelera?: boolean;
  boletosVendidos?: number;
  formato?: Formato;
  idioma?: Idioma;
  preventaActiva?: boolean;
  preventaPorcentaje?: number;
  proximamente?: boolean;
}
