import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { ToastHostComponent } from './presentation/components/toast-host.component';
import { ThemeService } from './core/services/theme.service';
import { inject } from '@angular/core';

@Component({
  selector: 'ns-root',
  standalone: true,
  imports: [RouterOutlet, ToastHostComponent],
  templateUrl: './app.component.html',
  styleUrl: './app.component.css'
})
export class AppComponent {
  readonly theme = inject(ThemeService);
}
