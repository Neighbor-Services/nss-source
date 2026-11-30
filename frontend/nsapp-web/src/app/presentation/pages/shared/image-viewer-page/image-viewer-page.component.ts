import { Component, OnInit, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { API_CONFIG } from '../../../../data/datasources/api.config';

@Component({
  selector: 'ns-image-viewer-page',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './image-viewer-page.component.html',
  styleUrl: './image-viewer-page.component.css'
})
export class ImageViewerPageComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);

  readonly imageUrl = signal('');
  readonly title = signal('Image Preview');
  readonly scale = signal(1);

  ngOnInit(): void {
    const q = this.route.snapshot.queryParamMap;
    const url = q.get('url') || '';
    this.title.set(q.get('title') || 'Image Preview');

    if (url) {
      let resolved = url.trim();
      if (!resolved.startsWith('http') && !resolved.startsWith('blob:') && !resolved.startsWith('data:')) {
        resolved = `${API_CONFIG.domainUrl}${resolved.startsWith('/') ? '' : '/'}${resolved}`;
      }
      this.imageUrl.set(resolved);
    }
  }

  zoomIn(): void {
    this.scale.update((s) => Math.min(s + 0.25, 3));
  }

  zoomOut(): void {
    this.scale.update((s) => Math.max(s - 0.25, 0.5));
  }

  resetZoom(): void {
    this.scale.set(1);
  }
}
