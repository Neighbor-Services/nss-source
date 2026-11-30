import { Component, OnDestroy, OnInit, signal, input, output } from '@angular/core';

@Component({
  selector: 'ns-voice-search-modal',
  standalone: true,
  templateUrl: './voice-search-modal.component.html',
  styleUrl: './voice-search-modal.component.css'
})
export class VoiceSearchModalComponent implements OnInit, OnDestroy {
  readonly open = input<boolean>(false);
  readonly close = output<void>();
  readonly result = output<{ text: string; isEmergency: boolean }>();

  readonly wordsSpoken = signal('');
  readonly isListening = signal(false);
  readonly isEmergency = signal(false);
  readonly speechAvailable = signal(false);
  readonly statusMessage = signal('Tap microphone and start speaking...');

  readonly recognition = signal<any>(null);

  private readonly emergencyKeywords = signal<string[]>([
    'urgent', 'urgently', 'emergency', 'asap', 'immediately',
    'burst', 'flooding', 'flood', 'leak', 'power out', 'sparking',
    'locked out', 'fire', 'danger', 'broke down', 'breakdown'
  ]);

  ngOnInit(): void {
    this.initSpeechRecognition();
  }

  ngOnDestroy(): void {
    this.stopListening();
  }

  private initSpeechRecognition(): void {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      this.speechAvailable.set(false);
      this.statusMessage.set('Speech recognition is not supported in this browser. Please use text search.');
      return;
    }

    this.speechAvailable.set(true);
    try {
      this.recognition.set(new SpeechRecognition());
      const rec = this.recognition(); if (rec) rec.continuous = true;
      if (rec) rec.interimResults = true;
      if (rec) rec.lang = 'en-US';

      if (rec) rec.onstart = () => {
        this.isListening.set(true);
        this.statusMessage.set('Listening... speak now');
      };

      if (rec) rec.onresult = (event: any) => {
        let transcript = '';
        for (let i = 0; i < event.results.length; i++) {
          transcript += event.results[i][0].transcript + ' ';
        }
        const cleaned = transcript.trim();
        this.wordsSpoken.set(cleaned);
        this.checkEmergency(cleaned);
      };

      if (rec) rec.onerror = (err: any) => {
        this.isListening.set(false);
        this.statusMessage.set('Speech recognition error: ' + (err.error || 'Check microphone access'));
      };

      if (rec) rec.onend = () => {
        this.isListening.set(false);
        if (!this.wordsSpoken()) {
          this.statusMessage.set('Stopped listening. Tap mic to retry.');
        }
      };
    } catch {
      this.speechAvailable.set(false);
    }
  }

  toggleListening(): void {
    if (this.isListening()) {
      this.stopListening();
    } else {
      this.startListening();
    }
  }

  startListening(): void {
    if (!this.recognition) {
      this.initSpeechRecognition();
    }
    if (this.recognition()) {
      try {
        this.wordsSpoken.set('');
        this.isEmergency.set(false);
        this.recognition()?.start();
      } catch {
        this.recognition()?.stop();
        setTimeout(() => {
          try { this.recognition()?.start(); } catch {}
        }, 150);
      }
    }
  }

  stopListening(): void {
    if (this.recognition && this.isListening()) {
      try {
        this.recognition()?.stop();
      } catch {}
    }
    this.isListening.set(false);
  }

  private checkEmergency(text: string): void {
    const lower = text.toLowerCase();
    const hasEmergency = this.emergencyKeywords().some((kw) => lower.includes(kw));
    this.isEmergency.set(hasEmergency);
  }

  submit(): void {
    const text = this.wordsSpoken().trim();
    if (!text) return;
    this.stopListening();
    this.result.emit({ text, isEmergency: this.isEmergency() });
    this.onClose();
  }

  onClose(): void {
    this.stopListening();
    this.close.emit();
  }
}
