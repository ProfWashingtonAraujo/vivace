import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { AccessReport } from './report-csv';
import { barSize, mostActive, seriesLabel } from './report-charts';

const RANKING_LIMIT = 10;

@Component({
  selector: 'vivace-access-charts',
  standalone: true,
  templateUrl: './access-charts.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class AccessChartsComponent {
  readonly report = input.required<AccessReport>();
  /** Barra sob o mouse ou o foco, no gráfico por dia. */
  readonly active = signal<number | null>(null);

  readonly monthly = computed(() => this.report().series[0]?.key.length === 7);
  readonly max = computed(() => Math.max(0, ...this.report().series.map(point => point.count)));
  readonly total = computed(() => this.report().series.reduce((sum, point) => sum + point.count, 0));
  readonly ranking = computed(() => mostActive(this.report().patients, RANKING_LIMIT));
  readonly rankingMax = computed(() => this.ranking()[0]?.accessCount ?? 0);
  readonly without = computed(() => this.report().patients.filter(row => row.accessCount === 0).length);
  readonly hidden = computed(() => this.report().patients.length - this.without() - this.ranking().length);
  /** Rótulos do eixo: no máximo uns sete, sempre incluindo o mais recente. */
  readonly step = computed(() => Math.ceil(this.report().series.length / 7));

  readonly size = barSize;
  readonly label = seriesLabel;

  times(count: number): string {
    return `${count} ${count === 1 ? 'acesso' : 'acessos'}`;
  }
}
