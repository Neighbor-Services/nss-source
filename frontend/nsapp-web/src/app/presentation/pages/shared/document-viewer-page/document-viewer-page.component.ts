import { Component, OnInit, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { API_CONFIG } from '../../../../data/datasources/api.config';

@Component({
  selector: 'ns-document-viewer-page',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './document-viewer-page.component.html',
  styleUrl: './document-viewer-page.component.css'
})
export class DocumentViewerPageComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly sanitizer = inject(DomSanitizer);

  readonly title = signal('Document Viewer');
  readonly rawUrl = signal('');
  readonly safeViewerUrl = signal<SafeResourceUrl | null>(null);
  readonly isPdf = signal(false);

  ngOnInit(): void {
    const q = this.route.snapshot.queryParamMap;
    const url = q.get('url') || '';
    const title = q.get('title') || 'Document Viewer';
    this.title.set(title);

    if (url) {
      let resolved = url.trim();
      if (!resolved.startsWith('http') && !resolved.startsWith('blob:') && !resolved.startsWith('data:')) {
        resolved = `${API_CONFIG.domainUrl}${resolved.startsWith('/') ? '' : '/'}${resolved}`;
      }
      this.rawUrl.set(resolved);
      const lower = resolved.toLowerCase();
      this.isPdf.set(lower.endsWith('.pdf'));

      // If PDF/DOC, use embedded viewer URL or direct resource
      const target = lower.endsWith('.pdf') || lower.endsWith('.doc') || lower.endsWith('.docx')
        ? `https://docs.google.com/viewer?url=${encodeURIComponent(resolved)}&embedded=true`
        : resolved;

      this.safeViewerUrl.set(this.sanitizer.bypassSecurityTrustResourceUrl(target));
    }
  }

  openExternal(): void {
    const u = this.rawUrl();
    if (u) window.open(u, '_blank', 'noopener');
  }
}
