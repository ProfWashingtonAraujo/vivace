import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { AccessChartsComponent } from './access-charts.component';
import { AccessReport, reportCsv, reportDay, reportMoment } from './report-csv';
import { VivaceService } from './vivace.service';

@Component({
  selector: 'vivace-access-report',
  standalone: true,
  imports: [AccessChartsComponent],
  templateUrl: './access-report.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class AccessReportComponent implements OnInit {
  private readonly vivace = inject(VivaceService);
  readonly period = signal('30');
  readonly report = signal<AccessReport | null>(null);
  readonly loading = signal(true);
  readonly day = reportDay;
  readonly moment = reportMoment;

  ngOnInit(): void {
    void this.load();
  }

  async load(period = this.period()): Promise<void> {
    this.period.set(period);
    this.loading.set(true);
    const report = await this.vivace.accessReport(period);
    // Trocou o período enquanto esperava: a resposta antiga não vale.
    if (this.period() !== period) return;
    this.report.set(report);
    this.loading.set(false);
  }

  download(): void {
    const report = this.report();
    if (!report) return;
    const url = URL.createObjectURL(new Blob([reportCsv(report.patients)], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `acessos-pacientes-${new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }
}
