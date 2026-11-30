import { AfterViewInit, Component, ElementRef, viewChild, inject, signal, input, output } from '@angular/core';
import { CurrencyPipe } from '@angular/common';
import { StripeWebService } from '../../core/services/stripe-web.service';
import { StripePaymentSheetConfig } from '../../core/domain/entities/models';

@Component({
  selector: 'ns-stripe-modal',
  standalone: true,
  imports: [CurrencyPipe],
  templateUrl: './stripe-modal.component.html',
  styleUrl: './stripe-modal.component.css'
})
export class StripeModalComponent implements AfterViewInit {
  private readonly stripeService = inject(StripeWebService);

  readonly paymentEl = viewChild.required<ElementRef<HTMLDivElement>>('paymentElement');
  readonly config = input.required<StripePaymentSheetConfig>();
  readonly title = input<string>('Complete Payment');
  readonly amount = input<number>(0);

  readonly paid = output<string>();
  readonly cancelled = output<void>();

  readonly ready = signal(false);
  readonly submitting = signal(false);
  readonly errorMsg = signal('');

  readonly stripe = signal<any>(null);
  readonly elements = signal<any>(null);

  async ngAfterViewInit(): Promise<void> {
    if (!this.config()?.paymentIntent) {
      this.errorMsg.set('Missing Stripe PaymentIntent secret from server.');
      return;
    }
    try {
      const inst = await this.stripeService.createElementsInstance(
        this.config().paymentIntent,
        this.config().publishableKey
      );
      this.stripe.set(inst.stripe);
      this.elements.set(inst.elements);
      const paymentElement = this.elements()?.create('payment');
      paymentElement.mount(this.paymentEl().nativeElement);
      this.ready.set(true);
    } catch (err: any) {
      this.errorMsg.set(err?.message || 'Unable to initialize Stripe payment form.');
    }
  }

  async confirmPayment(): Promise<void> {
    if (!this.stripe || !this.elements) return;
    this.submitting.set(true);
    this.errorMsg.set('');
    try {
      const result = await this.stripe()?.confirmPayment({
        elements: this.elements,
        redirect: 'if_required'
      });
      if (result.error) {
        this.errorMsg.set(result.error.message || 'Payment failed.');
      } else {
        const piId = String(this.config().paymentIntent).split('_secret_')[0];
        this.paid.emit(piId);
      }
    } catch (err: any) {
      this.errorMsg.set(err?.message || 'Payment confirmation failed.');
    } finally {
      this.submitting.set(false);
    }
  }
}
