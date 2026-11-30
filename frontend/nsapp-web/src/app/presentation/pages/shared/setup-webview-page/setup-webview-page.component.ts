import { Component, OnInit, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';

@Component({
  selector: 'ns-setup-webview-page',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './setup-webview-page.component.html',
  styleUrl: './setup-webview-page.component.css'
})
export class SetupWebviewPageComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly sanitizer = inject(DomSanitizer);

  readonly url = signal('');
  readonly safeUrl = signal<SafeResourceUrl | null>(null);
  readonly title = signal('Account Verification & Setup');

  ngOnInit(): void {
    const q = this.route.snapshot.queryParamMap;
    const target = q.get('url') || '';
    this.title.set(q.get('title') || 'Account Verification & Setup');
    if (target) {
      this.url.set(target);
      this.safeUrl.set(this.sanitizer.bypassSecurityTrustResourceUrl(target));
    }
  }

  openExternal(): void {
    if (this.url()) {
      window.open(this.url(), '_blank', 'noopener');
    }
  }
}
