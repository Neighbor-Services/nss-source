import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { MarketplaceUseCases } from '../../../../core/usecases/domain.usecases';
import { SessionStore } from '../../../../core/state/session.store';
import { ToastService } from '../../../../core/services/toast.service';
import { AISuggestionItem, Profile } from '../../../../core/domain/entities/models';
import { FlashDispatchModalComponent } from '../../../components/flash-dispatch-modal.component';

@Component({
  selector: 'ns-ai-search-page',
  standalone: true,
  imports: [FormsModule, RouterLink, FlashDispatchModalComponent],
  templateUrl: './ai-search-page.component.html',
  styleUrl: './ai-search-page.component.css'
})
export class AISearchPageComponent implements OnInit {
  private readonly marketUC = inject(MarketplaceUseCases);
  private readonly session = inject(SessionStore);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);

  readonly query = signal<string>('');
  readonly suggestions = signal<AISuggestionItem[]>([]);
  readonly matches = signal<Profile[]>([]);
  readonly searching = signal(false);
  readonly hasSearched = signal(false);
  readonly listening = signal(false);
  readonly activeFilter = signal<'all' | 'high' | 'top' | 'verified'>('all');
  readonly sosOpen = signal(false);

  readonly recognition = signal<any>(null);

  readonly filteredMatches = computed(() => {
    const f = this.activeFilter();
    return this.matches().filter((p) => {
      if (f === 'high') return (p.matchPercentage ?? 0) >= 70;
      if (f === 'top') return (p.averageRating ?? 0) >= 4.5;
      if (f === 'verified') return p.isIdentityVerified;
      return true;
    });
  });

  ngOnInit(): void {
    this.marketUC.getAISuggestions().subscribe({
      next: (list) => this.suggestions.set(list),
      error: () => {}
    });
  }

  applySuggestion(text: string): void {
    this.query.set(text);
    this.runMatch();
  }

  runMatch(): void {
    if (!this.query().trim()) return;
    this.searching.set(true);
    const p = this.session.profile();
    this.marketUC
      .matchProvidersAI({
        description: this.query().trim(),
        latitude: p?.latitude ?? undefined,
        longitude: p?.longitude ?? undefined,
        maxDistance: p?.searchRadiusKm || 25
      })
      .subscribe({
        next: (pros) => {
          this.matches.set(pros);
          this.hasSearched.set(true);
          this.searching.set(false);
        },
        error: () => {
          this.searching.set(false);
          this.toast.error('AI provider matching encountered an error.');
        }
      });
  }

  toggleVoice(): void {
    if (typeof window === 'undefined') return;
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      this.toast.warning('Speech recognition is not supported in this browser.');
      return;
    }
    if (this.listening()) {
      this.recognition()?.stop();
      this.listening.set(false);
      return;
    }
    const rec = new SpeechRec();
    rec.lang = 'en-US';
    rec.interimResults = false;
    rec.onresult = (event: any) => {
      const transcript = event?.results?.[0]?.[0]?.transcript || '';
      if (transcript) {
        this.query.set(transcript);
        this.runMatch();
      }
      this.listening.set(false);
    };
    rec.onerror = () => this.listening.set(false);
    rec.onend = () => this.listening.set(false);
    this.recognition.set(rec);
    this.listening.set(true);
    this.recognition()?.start();
  }

  openStorefront(pro: Profile): void {
    this.router.navigate(['/portfolio-view', pro.userId || pro.id]);
  }
}
