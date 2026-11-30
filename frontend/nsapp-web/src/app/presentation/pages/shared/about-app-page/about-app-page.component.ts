import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'ns-about-app-page',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './about-app-page.component.html',
  styleUrl: './about-app-page.component.css'
})
export class AboutAppPageComponent {}
