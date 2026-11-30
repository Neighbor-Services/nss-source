import { Component, OnInit, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SessionStore } from '../../../../core/state/session.store';

@Component({
  selector: 'ns-favorites-page',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './favorites-page.component.html',
  styleUrl: './favorites-page.component.css'
})
export class FavoritesPageComponent implements OnInit {
  readonly session = inject(SessionStore);
  ngOnInit(): void {
    this.session.refreshFavorites();
  }
}
