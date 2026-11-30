import { Component, signal } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { Navbar } from './componentes/navbar/navbar';
import { DialogoConfirmacion } from './componentes/compartidos/dialogo-confirmacion/dialogo-confirmacion';

@Component({
  imports: [RouterOutlet, Navbar, DialogoConfirmacion],
  selector: 'app-root',
  styleUrl: './app.css',
  templateUrl: './app.html',
})
export class App {
  protected readonly title = signal('cineTP');
}
