import { Pipe, PipeTransform, inject } from '@angular/core';
import { LocalizationService } from '../services/locale/localization.service';

@Pipe({
  name: 'translate',
  standalone: true,
  pure: false
})
export class TranslatePipe implements PipeTransform {
  private readonly loc = inject(LocalizationService);

  transform(key: string): string {
    return this.loc.translate(key);
  }
}
