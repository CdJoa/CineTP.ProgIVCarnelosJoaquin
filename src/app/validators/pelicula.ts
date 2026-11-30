import { AbstractControl, FormBuilder, FormGroup, ValidationErrors, ValidatorFn, Validators } from '@angular/forms';
import { GenerosPelicula, Pelicula } from '../models/pelicula';
import { fechaLocalIso, PREVENTA_PORCENTAJE_MAX, PREVENTA_PORCENTAJE_MIN } from '../utils/preventa';

/** La fecha que arma el selector de 3 cajas es 'YYYY-MM-DD' o 'invalida'. */
export const fechaIsoValidator: ValidatorFn = (control: AbstractControl): ValidationErrors | null => {
  const valor = String(control.value || '');
  if (!valor) return null;
  return /^\d{4}-\d{2}-\d{2}$/.test(valor.slice(0, 10)) ? null : { fechaInvalida: true };
};

/**
 * La preventa dura hasta el estreno, así que solo tiene sentido si el estreno es futuro:
 * el día del estreno empiezan las funciones y vuelve el precio normal.
 */
export const preventaValidator: ValidatorFn = (grupo: AbstractControl): ValidationErrors | null => {
  // Próximamente también necesita un estreno (tentativo) a futuro: todavía no se estrenó.
  if (!grupo.get('preventaActiva')?.value && !grupo.get('proximamente')?.value) return null;
  const estreno = String(grupo.get('fechaEstreno')?.value || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(estreno)) return null; // ya lo marca el validador del campo
  if (estreno <= fechaLocalIso()) return { preventaEstrenoPasado: true };
  return null;
};

export const GENEROS_PELICULA = [
  { value: 'accion', label: 'Acción' },
  { value: 'comedia', label: 'Comedia' },
  { value: 'drama', label: 'Drama' },
  { value: 'terror', label: 'Terror' },
  { value: 'romance', label: 'Romance' },
  { value: 'animacion', label: 'Animación' },
  { value: 'ciencia_ficcion', label: 'Ciencia Ficción' },
  { value: 'documental', label: 'Documental' },
  { value: 'thriller', label: 'Thriller' },
  { value: 'aventura', label: 'Aventura' },
  { value: 'fantasia', label: 'Fantasía' },
  { value: 'musical', label: 'Musical' },
];

export const peliculaValidators = {
  titulo: [Validators.required, Validators.minLength(2)],
  sinopsis: [Validators.required, Validators.minLength(10)],
  duracion: [Validators.required, Validators.min(1), Validators.max(600)],
  generos: [Validators.required],
  restriccionEdad: [Validators.required, Validators.min(0), Validators.max(18)],
  puntajeCompra: [Validators.required, Validators.min(0)],
  fechaEstreno: [Validators.required, fechaIsoValidator],
};

export function crearFormularioPelicula(fb: FormBuilder): FormGroup {
  return fb.group({
    titulo: ['', peliculaValidators.titulo],
    sinopsis: ['', peliculaValidators.sinopsis],
    duracion: ['', peliculaValidators.duracion],
    restriccionEdad: [0, peliculaValidators.restriccionEdad],
    puntajeCompra: [0, peliculaValidators.puntajeCompra],
    fechaEstreno: ['', peliculaValidators.fechaEstreno],
    poster: [''],
    enCartelera: [true],
    boletosVendidos: [0],
    preventaActiva: [false],
    preventaPorcentaje: [0, [Validators.min(PREVENTA_PORCENTAJE_MIN), Validators.max(PREVENTA_PORCENTAJE_MAX)]],
    proximamente: [false],
  }, { validators: preventaValidator });
}

export function generarPreviewPelicula(
  val: Record<string, any>,
  generos: GenerosPelicula[],
  basePelicula?: Pelicula | null
): Pelicula {
  return {
    id: basePelicula?.id || 'preview',
    titulo: val['titulo'] || basePelicula?.titulo || 'Título de la película',
    sinopsis: val['sinopsis'] || basePelicula?.sinopsis || 'Sinopsis...',
    duracion: val['duracion'] ? Number(val['duracion']) : (basePelicula?.duracion || 0),
    generos: generos,
    restriccionEdad: val['restriccionEdad'] !== undefined && val['restriccionEdad'] !== '' ? Number(val['restriccionEdad']) : (basePelicula?.restriccionEdad || 0),
    puntajeCompra: val['puntajeCompra'] !== undefined && val['puntajeCompra'] !== '' ? Number(val['puntajeCompra']) : (basePelicula?.puntajeCompra || 0),
    poster: val['poster'] !== undefined ? val['poster'] : basePelicula?.poster,
    fechaEstreno: val['fechaEstreno'] || basePelicula?.fechaEstreno || 'YYYY-MM-DD',
    activa: basePelicula?.activa ?? true,
    enCartelera: val['enCartelera'] !== undefined ? val['enCartelera'] : (basePelicula?.enCartelera ?? true),
    boletosVendidos: val['boletosVendidos'] !== undefined && val['boletosVendidos'] !== '' ? Number(val['boletosVendidos']) : (basePelicula?.boletosVendidos || 0),
  };
}

