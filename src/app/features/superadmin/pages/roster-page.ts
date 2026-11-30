import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { apiMessage } from '../../../core/utils/errors';
import { ConfirmService } from '../../../shared/ui/confirm.service';
import { fmtDateTime } from '../../../shared/ui/format';
import { ToastService } from '../../../shared/ui/toast.service';
import { RosterSummary, SaApi } from '../sa-api.service';

const LABELS: Record<string, string> = {
  filas_validas: 'Estudiantes listos para importar', pasaportes: 'Con pasaporte u otro documento extranjero',
  sin_correo: 'Sin correo (no se importan)', sin_documento: 'Sin número de documento (no se importan)',
  duplicado: 'Correo repetido (se toma el primero)', cedula_no_valida: 'Cédula que no pasa la verificación (se importan igual)',
  sin_representante: 'Sin padre ni madre con documento', curso_no_reconocido: 'Curso no reconocido (el estudiante lo elige igual)',
};

/** Base de estudiantes de secretaría: el estudiante nuevo solo confirma sus datos y elige su curso. */
@Component({
  selector: 'app-sa-roster',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page-head"><div><h1>Base de estudiantes</h1>
      <p class="lede">Excel de secretaría con los datos de los estudiantes y sus padres. Al ingresar por primera vez, cada estudiante ve sus datos,
        elige su curso y paralelo y confirma. No cambia a quienes ya registraron sus datos ni sus solicitudes.</p></div></div>

    @if (status(); as s) {
      <div class="stages three">
        <div class="stage"><span class="n tnum">{{ s.activos }}</span><span class="lbl">En la base</span></div>
        <div class="stage"><span class="n tnum">{{ s.confirmados }}</span><span class="lbl">Ya confirmaron sus datos</span></div>
        <div class="stage"><span class="lbl">Última importación</span><span class="cap">{{ s.lastImport ? dt(s.lastImport.at) : 'Nunca' }}</span></div>
      </div>
    }

    <section class="section">
      <header><span class="material-symbols-outlined hicon" aria-hidden="true">upload_file</span><h2>Importar Excel</h2></header>
      <div class="body stack">
        <label class="field"><span class="field-label">Archivo (.xlsx)</span>
          <input class="input" type="file" accept=".xlsx" (change)="pick($event)" /></label>
        <p class="field-hint">Se leen solo: nombres, apellidos, tipo y número de documento, correo, y de padre y madre sus nombres, documento,
          teléfonos, correo y si es representante legal. Las columnas de banco y pago no se leen. Todo se guarda cifrado.</p>
        <div class="row"><button type="button" class="btn btn-outline" [disabled]="!file || busy()" (click)="check()">Revisar archivo</button></div>
        @if (summary(); as sm) {
          <table class="dtable"><tbody>
            @for (k of keys; track k) { @if (sm[k] !== undefined) { <tr><td>{{ labels[k] }}</td><td class="num tnum">{{ sm[k] }}</td></tr> } }
          </tbody></table>
          <div class="row"><button type="button" class="btn btn-primary" [disabled]="busy() || !sm['filas_validas']" (click)="doImport()">
            {{ busy() ? 'Importando…' : 'Importar ' + sm['filas_validas'] + ' estudiantes' }}</button></div>
        }
      </div>
    </section>
  `,
  styles: `
    .stages.three { grid-template-columns: repeat(3, minmax(0, 1fr)); margin-bottom: 16px; }
    .stage { display: grid; gap: 2px; padding: 14px 16px; }
    .stage .lbl { font: var(--label-lg); } .stage .cap { color: var(--on-surface-variant); }
    .hicon { color: var(--on-surface-variant); font-size: 20px; }
    .stack { display: grid; gap: 12px; } .row { display: flex; gap: 8px; }
  `,
})
export class RosterPage {
  private readonly api = inject(SaApi);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);
  readonly status = signal<{ activos: number; confirmados: number; lastImport: { at: string } | null } | null>(null);
  readonly summary = signal<RosterSummary | null>(null);
  readonly busy = signal(false);
  readonly labels = LABELS;
  readonly keys = Object.keys(LABELS);
  readonly dt = fmtDateTime;
  file: File | null = null;

  constructor() { void this.load(); }
  async load() { try { this.status.set(await this.api.rosterStatus()); } catch (e) { this.toast.error(apiMessage(e)); } }
  pick(ev: Event) { this.file = (ev.target as HTMLInputElement).files?.[0] ?? null; this.summary.set(null); }

  async check() {
    if (!this.file) return;
    this.busy.set(true);
    try { this.summary.set((await this.api.rosterImport(this.file, true)).summary); }
    catch (e) { this.toast.error(apiMessage(e, 'No se pudo leer el archivo.')); }
    finally { this.busy.set(false); }
  }

  async doImport() {
    if (!this.file) return;
    const ok = await this.confirm.ask({ title: 'Importar base de estudiantes', confirmLabel: 'Importar', tone: 'primary',
      risk: 'Se actualizan los datos que verán los estudiantes que aún no confirman. Quienes ya registraron sus datos no cambian.' });
    if (ok === null) return;
    this.busy.set(true);
    try {
      const r = await this.api.rosterImport(this.file, false);
      this.toast.ok(`Base importada: ${r.result?.['nuevos'] ?? 0} nuevos, ${r.result?.['actualizados'] ?? 0} actualizados`);
      this.summary.set(null);
      await this.load();
    } catch (e) { this.toast.error(apiMessage(e, 'No se pudo importar.')); }
    finally { this.busy.set(false); }
  }
}
