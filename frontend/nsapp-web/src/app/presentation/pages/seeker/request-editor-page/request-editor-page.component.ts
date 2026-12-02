import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MarketplaceUseCases } from '../../../../core/usecases/domain.usecases';
import { SessionStore } from '../../../../core/state/session.store';
import { GeolocationService } from '../../../../core/services/geolocation.service';
import { ToastService } from '../../../../core/services/toast.service';

@Component({
  selector: 'ns-request-editor-page',
  standalone: true,
  imports: [FormsModule, RouterLink],
  templateUrl: './request-editor-page.component.html',
  styleUrl: './request-editor-page.component.css'
})
export class RequestEditorPageComponent implements OnInit {
  readonly session = inject(SessionStore);
  private readonly marketUC = inject(MarketplaceUseCases);
  private readonly geo = inject(GeolocationService);
  private readonly toast = inject(ToastService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly editId = signal<string>('');
  readonly targetProviderId = signal<string>('');
  readonly targetProviderName = signal<string>('');

  readonly title = signal<string>('');
  readonly description = signal<string>('');
  readonly serviceId = signal<string>('');
  readonly urgency = signal<string>('SCHEDULED');
  readonly serviceLocation = signal<string>('CUSTOMER_LOCATION');
  readonly scheduledLocal = signal<string>('');
  readonly latitude = signal<number | null>(null);
  readonly longitude = signal<number | null>(null);
  readonly imageFile = signal<File | undefined>(undefined);
  readonly videoFile = signal<File | undefined>(undefined);

  // Searchable service selector (matching Flutter SearchableServiceSelector)
  readonly servicePickerOpen = signal(false);
  readonly serviceSearch = signal('');
  readonly filteredServices = computed(() => {
    const q = this.serviceSearch().trim().toLowerCase();
    const list = this.session.catalogServices();
    if (!q) return list;
    return list.filter((s) => s.name.toLowerCase().includes(q));
  });
  readonly selectedServiceName = computed(() => {
    const id = this.serviceId();
    if (!id) return '';
    return this.session.catalogServices().find((s) => s.id === id)?.name || '';
  });

  readonly aiInput = signal<string>('');
  readonly aiModalOpen = signal(false);
  readonly aiAnalyzing = signal(false);
  readonly listening = signal(false);
  readonly saving = signal(false);

  readonly quickPrompts = signal<string[]>([
    'Water leaking under bathroom sink and soaking the floor',
    'Mount 65-inch TV on drywall and conceal electrical wires',
    'Deep house cleaning for 3 bedroom 2 bath apartment',
    'Trim tall oak trees in front yard and clear branches',
    'Emergency car battery jump start and diagnostic check',
    'Full interior painting for master bedroom and hallway'
  ]);

  selectQuickPrompt(prompt: string): void {
    this.aiInput.set(prompt);
  }

  selectService(id: string): void {
    this.serviceId.set(id);
    this.servicePickerOpen.set(false);
    this.serviceSearch.set('');
  }

  ngOnInit(): void {
    if (this.session.catalogServices().length === 0) {
      this.session.loadPublicCatalog();
    }
    const p = this.session.profile();
    if (p) {
      this.latitude.set(p.latitude ?? null);
      this.longitude.set(p.longitude ?? null);
    }

    const q = this.route.snapshot.queryParamMap;
    this.targetProviderId.set(q.get('targetProviderId') || '');
    this.targetProviderName.set(q.get('providerName') || '');
    if (q.get('serviceId')) this.serviceId.set(q.get('serviceId')!);
    if (q.get('title')) this.title.set(q.get('title')!);
    if (q.get('description')) this.description.set(q.get('description')!);

    const idParam = this.route.snapshot.paramMap.get('id') || q.get('id') || '';
    if (idParam) {
      this.editId.set(idParam);
      this.marketUC.getRequestById(idParam).subscribe({
        next: ({ request }) => {
          this.title.set(request.title);
          this.description.set(request.description);
          this.serviceId.set(request.serviceId || '');
          this.urgency.set(request.urgency || 'SCHEDULED');
          this.serviceLocation.set(request.serviceLocation || 'CUSTOMER_LOCATION');
          this.latitude.set(request.latitude ?? this.latitude());
          this.longitude.set(request.longitude ?? this.longitude());
          if (request.scheduledTime) {
            this.scheduledLocal.set(request.scheduledTime.slice(0, 16));
          }
        }
      });
    }
  }

  async detectGps(): Promise<void> {
    const loc = await this.geo.detectCurrentLocation();
    if (loc) {
      this.latitude.set(loc.latitude);
      this.longitude.set(loc.longitude);
    }
  }

  onImagePicked(ev: Event): void {
    this.imageFile.set((ev.target as HTMLInputElement).files?.[0] || undefined);
  }

  onVideoPicked(ev: Event): void {
    this.videoFile.set((ev.target as HTMLInputElement).files?.[0] || undefined);
  }

  recordVoiceForDraft(): void {
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      this.toast.warning('Speech recognition is not available in this browser.');
      return;
    }
    const rec = new SpeechRec();
    rec.lang = 'en-US';
    this.listening.set(true);
    rec.onresult = (ev: any) => {
      this.aiInput.set(ev?.results?.[0]?.[0]?.transcript || '');
      this.listening.set(false);
    };
    rec.onerror = () => this.listening.set(false);
    rec.onend = () => this.listening.set(false);
    rec.start();
  }

  generateAiDraft(): void {
    if (!this.aiInput().trim()) return;
    this.aiAnalyzing.set(true);
    this.marketUC.parseSpeechDraft(this.aiInput().trim()).subscribe({
      next: (draft) => {
        this.aiAnalyzing.set(false);
        this.title.set(draft.parsedTitle || this.aiInput().trim());
        this.description.set(draft.parsedDescription || this.aiInput().trim());
        if (draft.catalogServiceId) this.serviceId.set(draft.catalogServiceId);
        if (draft.urgency === 'HIGH') this.urgency.set('EMERGENCY');
        this.aiModalOpen.set(false);
        this.toast.success('AI project draft applied!');
      },
      error: () => {
        this.aiAnalyzing.set(false);
        this.toast.error('Failed to analyze speech draft.');
      }
    });
  }

  submitRequest(): void {
    if (!this.title().trim() || !this.description().trim()) {
      this.toast.warning('Title and detailed description are required.');
      return;
    }
    if (!this.serviceId()) {
      this.toast.warning('Please select a service category.');
      return;
    }
    this.saving.set(true);
    const payload = {
      title: this.title().trim(),
      description: this.description().trim(),
      serviceId: this.serviceId() || undefined,
      urgency: this.urgency(),
      serviceLocation: this.serviceLocation(),
      targetProviderId: this.targetProviderId() || undefined,
      latitude: this.latitude(),
      longitude: this.longitude(),
      scheduledTime: this.scheduledLocal() ? new Date(this.scheduledLocal()).toISOString() : null
    };

    const obs = this.editId()
      ? this.marketUC.updateRequest(this.editId(), payload, this.imageFile(), this.videoFile())
      : this.marketUC.createRequest(payload, this.imageFile(), this.videoFile());

    obs.subscribe({
      next: (saved) => {
        this.saving.set(false);
        this.toast.success(this.editId() ? 'Service request updated!' : 'Service request published!');
        this.router.navigate(['/requests', saved.id || this.editId() || '']);
      },
      error: (err) => {
        this.saving.set(false);
        this.toast.error(err?.error?.message || 'Unable to save service request.');
      }
    });
  }
}
