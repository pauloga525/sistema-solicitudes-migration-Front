import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { COURSE_LABELS_SHORT } from '../../../core/catalogs';
import { apiMessage } from '../../../core/utils/errors';
import { ConfirmService } from '../../../shared/ui/confirm.service';
import { fmtDateTime } from '../../../shared/ui/format';
import { Pager } from '../../../shared/ui/pager';
import { EmptyState, SkeletonRows } from '../../../shared/ui/states';
import { ToastService } from '../../../shared/ui/toast.service';
import { Page, RosterRow, RosterStatus, RosterSummary, SaApi } from '../sa-api.service';

const LABELS: Record<string, string> = {
  filas_validas: 'Estudiantes listos para importar', pasaportes: 'Con pasaporte u otro documento extranjero',
  sin_correo: 'Sin correo (no se importan)', sin_documento: 'Sin número de documento (no se importan)',
  duplicado: 'Correo repetido (se toma el primero)', cedula_no_valida: 'Cédula que no pasa la verificación (se importan igual)',
  sin_representante: 'Sin padre ni madre con documento', curso_no_reconocido: 'Curso no reconocido (el estudiante lo elige igual)',
};
type Estado = '' | 'sin_ingreso' | 'ingreso' | 'registrado';

/** Base de estudiantes de secretaría: cada estudiante con su estado y su cuenta del sistema. */
@Component({
  selector: 'app-sa-roster',
  imports: [FormsModule, RouterLink, Pager, EmptyState, SkeletonRows],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page-head"><div><h1>Base de estudiantes</h1>
      <p class="lede">Todos los estudiantes del Excel de secretaría están guardados en la base de datos. Cuando un estudiante ingresa con su
        correo institucional, su cuenta se asocia sola a su registro; al confirmar sus datos queda como <b>Registrado</b>.</p></div>
      <div class="actions"><button type="button" class="btn btn-outline" [disabled]="busy()" (click)="link()">
        <span class="material-symbols-outlined" aria-hidden="true">sync</span>Vincular cuentas existentes</button></div></div>

    @if (status(); as s) {
      <div class="stages four" role="group" aria-label="Filtrar por estado">
        <button type="button" class="stage" [class.sel]="estado() === ''" (click)="setEstado('')">
          <span class="n tnum">{{ s.activos }}</span><span class="lbl">En la base</span><span class="cap">Última importación: {{ s.lastImport ? dt(s.lastImport.at) : 'nunca' }}</span></button>
        <button type="button" class="stage" [class.sel]="estado() === 'sin_ingreso'" (click)="setEstado('sin_ingreso')">
          <span class="n tnum">{{ s.estados.sin_ingreso }}</span><span class="lbl">No han ingresado</span><span class="cap">Aún no entran al sistema</span></button>
        <button type="button" class="stage" [class.sel]="estado() === 'ingreso'" (click)="setEstado('ingreso')">
          <span class="n tnum">{{ s.estados.ingreso }}</span><span class="lbl">Ingresaron sin confirmar</span><span class="cap">Entraron, falta confirmar sus datos</span></button>
        <button type="button" class="stage" [class.sel]="estado() === 'registrado'" (click)="setEstado('registrado')">
          <span class="n tnum">{{ s.estados.registrado }}</span><span class="lbl">Registrados</span><span class="cap">Datos confirmados</span></button>
      </div>
      @if (s.cuentasFuera) {
        <p class="alert alert-info"><span class="material-symbols-outlined" aria-hidden="true">info</span>
          <span><b class="tnum">{{ s.cuentasFuera }}</b> {{ s.cuentasFuera === 1 ? 'cuenta de estudiante no corresponde' : 'cuentas de estudiante no corresponden' }} a nadie de la base
            (correo y cédula distintos a los del Excel). Puedes revisarlas en <a routerLink="/superadmin/estudiantes">Estudiantes</a>.</span></p>
      }
    }

    <section class="section">
      <header><span class="material-symbols-outlined hicon" aria-hidden="true">groups</span><h2>Estudiantes de la base</h2></header>
      <form class="rfilters" role="search" (submit)="$event.preventDefault(); load(1)">
        <div class="field grow"><label class="field-label" for="rq">Buscar</label>
          <input id="rq" class="input" type="search" name="q" [(ngModel)]="q" placeholder="Nombre, correo o cédula" /></div>
        <div class="factions"><button type="submit" class="btn btn-primary btn-sm">Buscar</button>
          @if (q || estado()) { <button type="button" class="btn btn-text btn-sm" (click)="q = ''; setEstado('')">Limpiar</button> }</div>
      </form>
      @if (rows(); as d) {
        @if (d.rows.length) {
          <table class="dtable">
            <thead><tr><th>Estudiante</th><th>Curso (Excel)</th><th>Estado</th><th><span class="sr-only">Cuenta</span></th></tr></thead>
            <tbody>
              @for (r of d.rows; track r.email) {
                <tr>
                  <td><span class="strong">{{ r.names }}</span><span class="sub">{{ r.email }} · {{ r.docType === 'pasaporte' ? 'Pasaporte' : 'CI' }} <span class="tnum">{{ r.cedula }}</span></span></td>
                  <td class="nowrap">{{ r.course ? short(r.course) + ' ' + (r.paralelo ?? '') : '—' }}</td>
                  <td><span class="tag" [class]="'tag ' + tagCls[r.estado]">{{ r.estadoLabel }}</span>
                    @if (r.statusAt && r.estado !== 'sin_ingreso') { <span class="sub tnum">{{ dt(r.statusAt) }}</span> }</td>
                  <td class="act">@if (r.userId) { <a class="btn btn-text btn-sm" [routerLink]="['/superadmin/estudiantes', r.userId]">Ver cuenta</a> }</td>
                </tr>
              }
            </tbody>
          </table>
          @if (d.totalPages > 1) { <app-pager [page]="d.page" [pageSize]="d.pageSize" [total]="d.total" [totalPages]="d.totalPages" (go)="load($event)" /> }
        } @else {
          <app-empty icon="person_search" [title]="q || estado() ? 'Nadie con esa búsqueda' : 'La base está vacía'"
                     [text]="q || estado() ? 'Cambia o limpia la búsqueda.' : 'Importa el Excel de secretaría.'" />
        }
      } @else { <app-skeleton-rows [rows]="8" [cols]="4" /> }
    </section>

    <section class="section">
      <header><span class="material-symbols-outlined hicon" aria-hidden="true">upload_file</span><h2>Importar Excel</h2></header>
      <div class="body stack">
        <label class="field"><span class="field-label">Archivo (.xlsx)</span>
          <input class="input" type="file" accept=".xlsx" (change)="pick($event)" /></label>
        <p class="field-hint">Se leen solo: nombres, apellidos, tipo y número de documento, correo, curso, y de padre y madre sus nombres, documento,
          teléfonos, correo y si es representante legal. Las columnas de banco y pago no se leen. Todo se guarda cifrado. Al importar se actualizan
          los datos y se vuelven a asociar las cuentas; no cambia a quienes ya registraron sus datos ni sus solicitudes.</p>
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
    .stages.four { grid-template-columns: repeat(4, minmax(0, 1fr)); margin-bottom: 16px; }
    .stage { display: grid; gap: 2px; padding: 14px 16px; text-align: left; }
    .stage .lbl { font: var(--label-lg); } .stage .cap { color: var(--on-surface-variant); font-size: 0.8125rem; }
    .hicon { color: var(--on-surface-variant); font-size: 20px; }
    .stack { display: grid; gap: 12px; } .row { display: flex; gap: 8px; }
    .section { margin-bottom: 16px; }
    .rfilters { padding: 12px 16px; display: flex; gap: 10px; align-items: flex-end; flex-wrap: wrap; border-bottom: 1px solid var(--outline-variant); }
    .rfilters .grow { flex: 1 1 280px; } .factions { display: flex; gap: 6px; }
    .act { text-align: right; white-space: nowrap; } .nowrap { white-space: nowrap; }
    @media (max-width: 900px) { .stages.four { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  `,
})
export class RosterPage {
  private readonly api = inject(SaApi);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);
  readonly status = signal<RosterStatus | null>(null);
  readonly rows = signal<Page<RosterRow> | null>(null);
  readonly estado = signal<Estado>('');
  readonly summary = signal<RosterSummary | null>(null);
  readonly busy = signal(false);
  readonly labels = LABELS;
  readonly keys = Object.keys(LABELS);
  readonly dt = fmtDateTime;
  readonly tagCls: Record<string, string> = { sin_ingreso: '', ingreso: 'warn', registrado: 'ok' };
  q = '';
  file: File | null = null;

  constructor() { void this.loadStatus(); void this.load(1); }
  short(c: string) { return COURSE_LABELS_SHORT[c] ?? c; }
  async loadStatus() { try { this.status.set(await this.api.rosterStatus()); } catch (e) { this.toast.error(apiMessage(e)); } }
  async load(page: number) {
    try { this.rows.set(await this.api.rosterStudents({ q: this.q.trim(), estado: this.estado(), page })); }
    catch (e) { this.toast.error(apiMessage(e, 'No se pudo cargar la lista.')); }
  }
  setEstado(e: Estado) { this.estado.set(e); void this.load(1); }

  async link() {
    this.busy.set(true);
    try {
      const r = await this.api.rosterLink();
      this.toast.ok(`${r.cuentasVinculadas} cuentas asociadas con la base · ${r.registrados} registradas`);
      await Promise.all([this.loadStatus(), this.load(1)]);
    } catch (e) { this.toast.error(apiMessage(e)); }
    finally { this.busy.set(false); }
  }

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
      risk: 'Se actualizan los datos que verán los estudiantes que aún no confirman y se vuelven a asociar las cuentas. Quienes ya registraron sus datos no cambian.' });
    if (ok === null) return;
    this.busy.set(true);
    try {
      const r = await this.api.rosterImport(this.file, false);
      this.toast.ok(`Base importada: ${r.result?.['nuevos'] ?? 0} nuevos, ${r.result?.['actualizados'] ?? 0} actualizados, ${r.result?.['cuentasVinculadas'] ?? 0} cuentas asociadas`);
      this.summary.set(null);
      await Promise.all([this.loadStatus(), this.load(1)]);
    } catch (e) { this.toast.error(apiMessage(e, 'No se pudo importar.')); }
    finally { this.busy.set(false); }
  }
}
