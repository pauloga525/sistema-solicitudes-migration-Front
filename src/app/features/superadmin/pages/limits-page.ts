import { COURSE_LABELS_SHORT } from '../../../core/catalogs';
import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { apiMessage } from '../../../core/utils/errors';
import { ConfirmService } from '../../../shared/ui/confirm.service';
import { fmtDateTime } from '../../../shared/ui/format';
import { EmptyState, SkeletonRows } from '../../../shared/ui/states';
import { ToastService } from '../../../shared/ui/toast.service';
import { Dict, Period, SaApi } from '../sa-api.service';

const RT = 'proceso_mejora';

interface QuotaGroup { key: string; label: string; range: string; materias: number; solicitudes: number;
  default: { materias: number; solicitudes: number }; uso: { estudiantes: number; sinMaterias: number; sinSolicitudes: number }; }
interface QuotaData { groups: QuotaGroup[]; aporte: { trimestre: string; aporte: string } | null; updatedAt: string | null; }

@Component({
  selector: 'app-sa-limits',
  imports: [FormsModule, RouterLink, EmptyState, SkeletonRows],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page-head"><div><h1>Plazos y límites</h1>
      <p class="lede">Todo se valida en el servidor al crear la solicitud, también con envíos simultáneos. Las horas son de Ecuador (America/Guayaquil).</p></div></div>

    <div class="tabs" role="tablist">
      @for (t of tabs; track t.k) {
        <button type="button" role="tab" [attr.aria-selected]="tab() === t.k" (click)="tab.set(t.k)">{{ t.label }}</button>
      }
    </div>

    @switch (tab()) {
      @case ('plazos') {
        <section class="section">
          <header><h2>Periodo de envío</h2>
            @if (win(); as w) {
              <span class="end"><span class="tag" [class.ok]="w.state === 'abierto'" [class.bad]="w.state === 'cerrado' || w.state === 'sin_fechas'" [class.info]="w.state === 'proximo'">
                {{ stateLabel[w.state] ?? w.state }}</span></span>
            }</header>
          <form class="body pform" (submit)="$event.preventDefault(); saveWindow()">
            <p class="muted wide">Los estudiantes pueden enviar solicitudes solo entre estas fechas (hora de Ecuador). Fuera de ellas el formulario
              se cierra con un aviso. El cupo por nivel y "una materia por periodo" se cuentan dentro de estas fechas: al definir un periodo nuevo,
              el cupo de cada estudiante empieza de cero.</p>
            <label class="field"><span class="field-label">Desde</span>
              <input class="input" type="datetime-local" name="ws" [(ngModel)]="wf.start" required /></label>
            <label class="field"><span class="field-label">Hasta</span>
              <input class="input" type="datetime-local" name="we" [(ngModel)]="wf.end" required /></label>
            <label class="field"><span class="field-label">Trimestre</span>
              <select class="select" name="wt" [(ngModel)]="wf.trimestre">
                <option value="">Elegir…</option>
                @for (t of trimestres; track t) { <option [value]="t">{{ t }}</option> }
              </select>
              <span class="field-hint">Aparece en el comprobante: "evaluación de mejora del …".</span></label>
            @if (win()?.message; as m) { <p class="alert alert-info wide"><span class="material-symbols-outlined" aria-hidden="true">info</span>{{ m }}</p> }
            <div class="form-actions wide">
              <button type="submit" class="btn btn-primary" [disabled]="busy() || !wf.start || !wf.end || !wf.trimestre">Guardar periodo</button></div>
          </form>
        </section>
      }
      @case ('limites') {
        <section class="section">
          <header><h2>Cupo por nivel</h2>@if (quotas()?.aporte; as a) { <span class="end muted">Periodo: {{ a.trimestre }} · {{ a.aporte }}</span> }</header>
          <div class="body qbody">
            <div class="qhelp">
              <p><b>Materias por periodo:</b> cuántas materias puede pedir un estudiante en total durante el periodo de envío.</p>
              <p><b>Solicitudes por periodo:</b> cuántas veces puede enviar una solicitud (cada envío lleva una o varias materias). No puede ser mayor que las materias.</p>
            </div>
            @if (quotas(); as q) {
              <form class="qgrid" (submit)="$event.preventDefault(); saveQuotas()">
                @for (g of q.groups; track g.key) {
                  <fieldset class="qcard" [attr.aria-labelledby]="'qh-' + g.key">
                    <div class="qhead" [id]="'qh-' + g.key"><span class="qtitle">{{ g.label }}</span><span class="qrange">{{ g.range }}</span></div>
                    <label class="field"><span class="field-label">Materias por periodo</span>
                      <input class="input tnum" type="number" min="1" max="20" [name]="'m-' + g.key" [(ngModel)]="qf[g.key].materias" /></label>
                    <label class="field"><span class="field-label">Solicitudes por periodo</span>
                      <input class="input tnum" type="number" min="1" max="20" [name]="'s-' + g.key" [(ngModel)]="qf[g.key].solicitudes"
                             [class.invalid]="qf[g.key].solicitudes > qf[g.key].materias" /></label>
                    @if (qf[g.key].solicitudes > qf[g.key].materias) { <p class="qerr">No puede ser mayor que las materias.</p> }
                    <p class="quso muted">
                      @if (q.aporte) {
                        En este periodo: <b class="tnum">{{ g.uso.estudiantes }}</b> {{ g.uso.estudiantes === 1 ? 'estudiante envió' : 'estudiantes enviaron' }}
                        · <b class="tnum">{{ g.uso.sinMaterias }}</b> ya usaron todas sus materias
                        · <b class="tnum">{{ g.uso.sinSolicitudes }}</b> todas sus solicitudes.
                      } @else { No hay un periodo de envío definido. }
                      @if (g.materias !== g.default.materias || g.solicitudes !== g.default.solicitudes) { <br />Valor original: {{ g.default.materias }} materias y {{ g.default.solicitudes }} solicitudes. }
                    </p>
                  </fieldset>
                }
                <div class="qactions">
                  @if (quotaChanged()) { <span class="muted">Hay cambios sin guardar.</span> }
                  <button type="button" class="btn btn-text btn-sm" [disabled]="busy() || !quotaChanged()" (click)="resetQuotaForm()">Deshacer</button>
                  <button type="submit" class="btn btn-primary" [disabled]="busy() || !quotaChanged() || quotaInvalid()">Guardar cupo</button>
                </div>
              </form>
            } @else { <app-skeleton-rows [rows]="3" [cols]="3" /> }
          </div>
        </section>

        <details class="section extra">
          <summary><h2>Límites adicionales por día o por semana (opcional)</h2></summary>
          <div class="split">
            <div class="body">
              @if (limits(); as l) {
                <table class="dtable">
                  <thead><tr><th>Ventana</th><th class="num">Máximo de solicitudes</th><th>Estado</th></tr></thead>
                  <tbody>
                    @for (x of l['limits']; track x.id) {
                      <tr><td>{{ x.scopeLabel }}</td><td class="num">{{ x.maxRequests }}</td><td>@if (x.isActive) { <span class="tag ok">Activo</span> } @else { <span class="tag">Inactivo</span> }</td></tr>
                    } @empty { <tr><td colspan="3" class="muted">Ninguno. Solo rige el cupo por nivel.</td></tr> }
                  </tbody>
                </table>
              } @else { <app-skeleton-rows [rows]="2" [cols]="3" /> }
            </div>
            <form class="body form-grid one" (submit)="$event.preventDefault(); saveLimit()">
              <label class="field"><span class="field-label">Ventana</span>
                <select class="select" name="scope" [(ngModel)]="lim.scope" (ngModelChange)="preview.set(null)">
                  <option value="week">Por semana</option><option value="day">Por día</option></select></label>
              <label class="field"><span class="field-label">Máximo de solicitudes por estudiante</span>
                <input class="input" type="number" min="1" max="100" name="max" [(ngModel)]="lim.maxRequests" (ngModelChange)="preview.set(null)" /></label>
              <label class="check"><input type="checkbox" name="act" [(ngModel)]="lim.isActive" /> Límite activo</label>
              <button type="button" class="btn btn-outline btn-sm" (click)="doPreview()" [disabled]="busy()">Ver a quién afecta</button>
              @if (preview(); as p) {
                <div class="alert" [class.alert-warning]="p['over'] > 0" [class.alert-info]="!p['over']" role="status">
                  <span class="material-symbols-outlined" aria-hidden="true">group</span>
                  <span>@if (p['note']) { {{ p['note'] }} } @else {
                    En la ventana actual, {{ p['students'] }} estudiantes ya enviaron solicitudes: <strong>{{ p['over'] }}</strong> quedarían por encima del límite,
                    <strong>{{ p['atLimit'] }}</strong> justo en el límite y {{ p['below'] }} por debajo. }</span>
                </div>
              }
              <div class="form-actions"><button type="submit" class="btn btn-primary btn-sm" [disabled]="busy() || !preview()">Guardar límite</button></div>
            </form>
          </div>
        </details>
      }
      @case ('excepciones') {
        <div class="split">
          <section class="section"><header><h2>Excepciones</h2></header>
            @if (exceptions(); as ex) {
              @if (ex.length) {
                <table class="dtable">
                  <thead><tr><th>Estudiante</th><th class="num">Extra</th><th>Motivo</th><th>Estado</th><th></th></tr></thead>
                  <tbody>
                    @for (e of ex; track e['id']) {
                      <tr>
                        <td><a class="cell-link" [routerLink]="['/superadmin/estudiantes', e['studentUserId']]">{{ e['studentName'] || 'Estudiante' }}</a><span class="sub">{{ dt(e['createdAt']) }}</span></td>
                        <td class="num">+{{ e['extra'] }}</td><td class="reason">{{ e['reason'] }}</td>
                        <td>@if (e['isActive']) { <span class="tag ok">Vigente</span> } @else { <span class="tag" [title]="$any(e['revokeReason'])">Revocada</span> }</td>
                        <td class="row-actions">@if (e['isActive']) { <button type="button" class="btn btn-text btn-sm" (click)="revoke(e)">Revocar</button> }</td>
                      </tr>
                    }
                  </tbody>
                </table>
              } @else { <app-empty icon="approval" title="Sin excepciones" text="Una excepción permite a un estudiante pedir más materias y enviar más solicitudes de las que permite su nivel en un aporte." /> }
            } @else { <app-skeleton-rows [cols]="4" /> }
          </section>
          <section class="section"><header><h2>Nueva excepción</h2></header>
            <form class="body form-grid one" (submit)="$event.preventDefault(); grant()">
              <label class="field"><span class="field-label">Buscar estudiante</span>
                <div class="row"><input class="input" name="sq" [(ngModel)]="sq" placeholder="Nombre o cédula" />
                  <button type="button" class="btn btn-outline btn-sm" (click)="findStudents()">Buscar</button></div></label>
              @if (found().length) {
                <label class="field"><span class="field-label">Estudiante</span>
                  <select class="select" name="sid" [(ngModel)]="ex.studentUserId">
                    @for (s of found(); track s['id']) { <option [value]="s['id']">{{ s['name'] || s['email'] }}</option> }</select></label>
              }
              <p class="field-hint">Vale para el periodo de envío actual.</p>
              <label class="field"><span class="field-label">Materias y solicitudes adicionales</span><input class="input" type="number" min="1" max="20" name="extra" [(ngModel)]="ex.extra" /></label>
              <label class="field"><span class="field-label">Motivo (queda en la auditoría)</span><textarea class="textarea" name="reason" rows="2" [(ngModel)]="ex.reason" maxlength="500"></textarea></label>
              <div class="form-actions"><button type="submit" class="btn btn-primary btn-sm" [disabled]="busy() || !ex.studentUserId || ex.reason.trim().length < 10">Otorgar excepción</button></div>
            </form>
          </section>
        </div>
      }
      @case ('permisos') {
        <div class="split">
          <section class="section"><header><h2>Estudiantes con permiso especial</h2></header>
            <p class="body muted ptop">Pueden enviar solicitudes aunque el periodo de envío esté cerrado para los demás, hasta la fecha de su permiso.
              Rigen las demás reglas (cupo por nivel y una materia por periodo).</p>
            @if (passes(); as list) {
              @if (list.length) {
                <table class="dtable">
                  <thead><tr><th>Estudiante</th><th>Hasta</th><th>Estado</th><th></th></tr></thead>
                  <tbody>
                    @for (x of list; track x.id) {
                      <tr [class.off]="x.state !== 'vigente'">
                        <td><a class="cell-link" [routerLink]="['/superadmin/estudiantes', x.studentUserId]">{{ x.studentName || x.email }}</a>
                          <span class="sub">{{ x.course ? courseShort(x.course) + ' ' + (x.paralelo ?? '') + ' · ' : '' }}{{ x.reason }}</span></td>
                        <td class="nowrap tnum">{{ x.until?.replace('T', ' ') }}</td>
                        <td><span class="tag" [class.ok]="x.state === 'vigente'">{{ passLabel[x.state] }}</span></td>
                        <td class="row-actions">@if (x.state === 'vigente') { <button type="button" class="btn btn-text btn-sm" (click)="revokePass(x)">Quitar</button> }</td>
                      </tr>
                    }
                  </tbody>
                </table>
              } @else { <app-empty icon="key" title="Nadie tiene permiso especial" text="Elige a los estudiantes que podrán enviar sin abrir el sistema para todos." /> }
            } @else { <app-skeleton-rows [cols]="4" /> }
          </section>
          <section class="section"><header><h2>Dar permiso</h2></header>
            <form class="body form-grid one" (submit)="$event.preventDefault(); grantPass()">
              <label class="field"><span class="field-label">Buscar estudiante</span>
                <div class="row"><input class="input" name="pq" [(ngModel)]="pq" placeholder="Nombre, correo o cédula" (keydown.enter)="$event.preventDefault(); findForPass()" />
                  <button type="button" class="btn btn-outline btn-sm" (click)="findForPass()">Buscar</button></div></label>
              @if (pFound().length) {
                <div class="picks" role="group" aria-label="Resultados">
                  @for (s of pFound(); track s['id']) {
                    <label class="check"><input type="checkbox" [checked]="pSel().has($any(s['id']))" (change)="togglePick(s)" />
                      {{ s['name'] || s['email'] }}@if (s['course']) { <span class="muted"> · {{ courseShort($any(s['course'])) }} {{ s['paralelo'] }}</span> }</label>
                  }
                </div>
              }
              @if (pSel().size) {
                <div class="chosen">
                  <span class="field-label">Seleccionados ({{ pSel().size }})</span>
                  @for (s of pSelList(); track s.id) {
                    <span class="chip">{{ s.name }}<button type="button" class="x" (click)="unpick(s.id)" [attr.aria-label]="'Quitar ' + s.name">×</button></span>
                  }
                </div>
              }
              <label class="field"><span class="field-label">Pueden enviar hasta</span>
                <input class="input" type="datetime-local" name="pu" [(ngModel)]="pUntil" /></label>
              <label class="field"><span class="field-label">Motivo (queda en la auditoría)</span>
                <textarea class="textarea" name="pr" rows="2" [(ngModel)]="pReason" maxlength="500" placeholder="Ej.: estuvieron enfermos en el periodo de envío"></textarea></label>
              <div class="form-actions"><button type="submit" class="btn btn-primary btn-sm"
                [disabled]="busy() || !pSel().size || !pUntil || pReason.trim().length < 10">Dar permiso a {{ pSel().size }} {{ pSel().size === 1 ? 'estudiante' : 'estudiantes' }}</button></div>
            </form>
          </section>
        </div>
      }
    }
  `,
  styles: `
    .ptop { padding-bottom: 0; margin: 0; }
    form .row { display: flex; gap: 8px; } form .row .input { flex: 1 1 auto; min-width: 0; } form .row .btn { flex: 0 0 auto; }
    .picks { display: grid; gap: 4px; max-height: 220px; overflow: auto; padding: 6px 8px; border: 1px solid var(--outline-variant); border-radius: 8px; }
    .chosen { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
    .chosen .field-label { width: 100%; }
    .chip { display: inline-flex; align-items: center; gap: 4px; padding: 4px 4px 4px 10px; border-radius: 999px; background: var(--surface-container-high); font: var(--label-md); }
    .chip .x { border: 0; background: none; cursor: pointer; font-size: 16px; line-height: 1; padding: 0 6px; color: var(--on-surface-variant); }
    tr.off td { color: var(--on-surface-variant); } .nowrap { white-space: nowrap; }
    .pform { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; align-items: start; }
    .pform .wide { grid-column: 1 / -1; } .pform p { margin: 0; } .pform .form-actions { display: flex; justify-content: flex-end; }
    @media (max-width: 760px) { .pform { grid-template-columns: 1fr; } }
    .qbody { display: grid; gap: 14px; }
    .qhelp { display: grid; gap: 4px; padding: 10px 14px; border-radius: 10px; background: var(--surface-container-low); }
    .qhelp p { margin: 0; font: var(--body-md); }
    .qgrid { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 14px; }
    .qcard { border: 1px solid var(--outline-variant); border-radius: 12px; padding: 14px; margin: 0; display: grid; gap: 10px; min-width: 0; }
    .qhead { display: grid; gap: 2px; padding-bottom: 8px; border-bottom: 1px solid var(--surface-container-high); }
    .qtitle { font: var(--title-md); } .qrange { color: var(--on-surface-variant); font: var(--label-md); }
    .qcard .input.invalid { border-color: var(--error); }
    .qerr { margin: -4px 0 0; color: var(--error); font: var(--label-md); }
    .quso { margin: 0; font-size: 0.8125rem; line-height: 1.45; }
    .qactions { grid-column: 1 / -1; display: flex; gap: 8px; justify-content: flex-end; align-items: center; flex-wrap: wrap; }
    details.extra { margin-top: 16px; }
    details.extra > summary { cursor: pointer; padding: 14px 18px; list-style: revert; }
    details.extra > summary h2 { display: inline; font: var(--title-sm, var(--title-md)); }
    .col { display: grid; gap: 16px; align-content: start; }
    .one { grid-template-columns: 1fr; }
    .row { display: flex; gap: 8px; align-items: flex-end; } .row > * { flex: 1; }
    .checks { display: grid; gap: 6px; max-height: 220px; overflow: auto; }
    .reason { max-width: 280px; color: var(--on-surface-variant); }
    .section > table { border-top: 0; }
  `,
})
export class LimitsPage {
  private readonly api = inject(SaApi);
  private readonly confirm = inject(ConfirmService);
  private readonly toast = inject(ToastService);
  readonly excepcion = input<string>();
  readonly tabs = [{ k: 'plazos', label: 'Periodo de envío' }, { k: 'limites', label: 'Cupo por nivel' }, { k: 'excepciones', label: 'Excepciones' }, { k: 'permisos', label: 'Permisos especiales' }];
  readonly tab = signal('plazos');
  readonly periods = signal<Period[]>([]);
  readonly deadlines = signal<Dict[] | null>(null);
  readonly limits = signal<any>(null);
  readonly exceptions = signal<Dict[] | null>(null);
  readonly preview = signal<any>(null);
  readonly found = signal<Dict[]>([]);
  readonly bulkKeys = signal<string[]>([]);
  readonly busy = signal(false);
  readonly dt = (v: unknown) => fmtDateTime(v as string);
  dl = { periodKey: '', opensAt: '', closesAt: '' };
  openHour = '00:00'; closeHour = '23:59';
  lim = { scope: 'week', maxRequests: 2, isActive: true };
  // cupo por nivel
  readonly quotas = signal<QuotaData | null>(null);
  qf: Record<string, { materias: number; solicitudes: number }> = {};
  resetQuotaForm() {
    const q = this.quotas();
    this.qf = Object.fromEntries((q?.groups ?? []).map((g) => [g.key, { materias: g.materias, solicitudes: g.solicitudes }]));
  }
  quotaChanged() { return (this.quotas()?.groups ?? []).some((g) => this.qf[g.key] && (Number(this.qf[g.key].materias) !== g.materias || Number(this.qf[g.key].solicitudes) !== g.solicitudes)); }
  quotaInvalid() {
    return Object.values(this.qf).some((v) => !(v.materias >= 1 && v.materias <= 20 && v.solicitudes >= 1 && v.solicitudes <= 20) || Number(v.solicitudes) > Number(v.materias));
  }
  async saveQuotas() {
    const q = this.quotas();
    if (!q || this.quotaInvalid()) return;
    const lines = q.groups.map((g) => `${g.label}: ${this.qf[g.key].materias} materias y ${this.qf[g.key].solicitudes} solicitudes`).join(' · ');
    const r = await this.confirm.ask({ title: 'Guardar cupo por nivel', confirmLabel: 'Guardar', tone: 'primary',
      risk: `${lines}. Rige desde el siguiente envío; lo ya enviado no cambia.` });
    if (r === null) return;
    const body = Object.fromEntries(q.groups.map((g) => [g.key, { materias: Number(this.qf[g.key].materias), solicitudes: Number(this.qf[g.key].solicitudes) }]));
    await this.run(() => this.api.putQuotas(body), 'Cupo guardado');
  }
  ex = { studentUserId: '', periodKey: '', extra: 1, reason: '' };
  sq = '';

  constructor() {
    this.api.periods().then((p) => this.periods.set(p), () => undefined);
    void this.reload();
    queueMicrotask(() => {
      const sid = this.excepcion();
      if (sid) {
        this.tab.set('excepciones');
        this.ex.studentUserId = sid;
        this.api.student(sid).then((s: any) => this.found.set([{ id: sid, name: s.profile?.names, email: s.user?.email }]), () => undefined);
      }
    });
  }

  // ── periodo de envío (única fecha que rige el envío) ──
  readonly win = signal<{ state: string; start: string | null; end: string | null; trimestre: string | null; message: string | null } | null>(null);
  readonly trimestres = ['Primer trimestre', 'Segundo trimestre', 'Tercer trimestre'];
  readonly stateLabel: Record<string, string> = { abierto: 'Abierto', cerrado: 'Cerrado', proximo: 'Todavía no abre', sin_fechas: 'Sin fechas: nadie puede enviar' };
  wf = { start: '', end: '', trimestre: '' };
  async loadWindow() {
    try {
      const w = await this.api.submissionWindow();
      this.win.set(w);
      this.wf = { start: w.start ?? '', end: w.end ?? '', trimestre: w.trimestre ?? '' };
    } catch (e) { this.toast.error(apiMessage(e)); }
  }
  async saveWindow() {
    const r = await this.confirm.ask({ title: 'Guardar periodo de envío', confirmLabel: 'Guardar', tone: 'primary',
      risk: `Los estudiantes podrán enviar solicitudes desde ${this.wf.start.replace('T', ' ')} hasta ${this.wf.end.replace('T', ' ')} (${this.wf.trimestre}).` });
    if (r === null) return;
    const ok = await this.run(() => this.api.setSubmissionWindow({ start: this.wf.start, end: this.wf.end, trimestre: this.wf.trimestre }), 'Periodo guardado');
    if (ok) await this.loadWindow();
  }

  // ── permisos especiales: solo ciertos estudiantes pueden enviar ──
  readonly passes = signal<any[] | null>(null);
  readonly passLabel: Record<string, string> = { vigente: 'Vigente', vencido: 'Vencido', revocado: 'Quitado' };
  readonly pFound = signal<Dict[]>([]);
  readonly pSel = signal<Map<string, string>>(new Map());
  pq = ''; pUntil = ''; pReason = '';
  pSelList() { return [...this.pSel()].map(([id, name]) => ({ id, name })); }
  courseShort(c: string) { return COURSE_LABELS_SHORT[c] ?? c; }
  async loadPasses() { try { this.passes.set(await this.api.submissionPasses()); } catch { this.passes.set([]); } }
  async findForPass() {
    if (!this.pq.trim()) return;
    try {
      const p = await this.api.students({ q: this.pq.trim(), pageSize: 20 });
      this.pFound.set(p.rows);
      if (!p.rows.length) this.toast.show('No encontramos estudiantes con ese dato', 'info');
    } catch (e) { this.toast.error(apiMessage(e)); }
  }
  togglePick(s: Dict) {
    const id = String(s['id']);
    this.pSel.update((m) => { const n = new Map(m); if (n.has(id)) n.delete(id); else n.set(id, String(s['name'] || s['email'])); return n; });
  }
  unpick(id: string) { this.pSel.update((m) => { const n = new Map(m); n.delete(id); return n; }); }
  async grantPass() {
    const n = this.pSel().size;
    const r = await this.confirm.ask({ title: 'Dar permiso especial', confirmLabel: 'Dar permiso', tone: 'primary',
      risk: `${n} ${n === 1 ? 'estudiante podrá' : 'estudiantes podrán'} enviar solicitudes hasta ${this.pUntil.replace('T', ' ')}, aunque el periodo esté cerrado para los demás.` });
    if (r === null) return;
    this.busy.set(true);
    try {
      this.passes.set(await this.api.grantSubmissionPasses({ studentUserIds: [...this.pSel().keys()], until: this.pUntil, reason: this.pReason.trim() }));
      this.toast.ok('Permiso otorgado');
      this.pSel.set(new Map()); this.pFound.set([]); this.pq = ''; this.pReason = '';
    } catch (e) { this.toast.error(apiMessage(e)); } finally { this.busy.set(false); }
  }
  async revokePass(x: any) {
    const r = await this.confirm.ask({ title: 'Quitar permiso', confirmLabel: 'Quitar', tone: 'danger',
      risk: `${x.studentName || x.email} ya no podrá enviar solicitudes mientras el periodo esté cerrado. Lo que ya envió no cambia.` });
    if (r === null) return;
    this.busy.set(true);
    try { this.passes.set(await this.api.revokeSubmissionPass(x.id)); this.toast.ok('Permiso quitado'); }
    catch (e) { this.toast.error(apiMessage(e)); } finally { this.busy.set(false); }
  }

  async reload() {
    void this.loadWindow();
    void this.loadPasses();
    const [d, l, e, q] = await Promise.allSettled([this.api.deadlines(), this.api.limits(), this.api.exceptions(), this.api.quotas()]);
    if (q.status === 'fulfilled') { this.quotas.set(q.value); this.resetQuotaForm(); }
    if (d.status === 'fulfilled') this.deadlines.set(d.value);
    if (l.status === 'fulfilled') this.limits.set(l.value);
    if (e.status === 'fulfilled') this.exceptions.set(e.value);
  }

  private async run(fn: () => Promise<unknown>, ok: string) {
    this.busy.set(true);
    try { await fn(); this.toast.ok(ok); await this.reload(); return true; }
    catch (e) { this.toast.error(apiMessage(e)); return false; }
    finally { this.busy.set(false); }
  }

  saveDeadline() {
    return this.run(() => this.api.putDeadline({ requestType: RT, periodKey: this.dl.periodKey || null, opensAt: this.dl.opensAt, closesAt: this.dl.closesAt }), 'Ventana guardada');
  }
  toggleKey(k: string) { this.bulkKeys.update((l) => (l.includes(k) ? l.filter((x) => x !== k) : [...l, k])); }
  async bulk() {
    const ok = await this.run(() => this.api.bulkDeadlines({ requestType: RT, periodKeys: this.bulkKeys(), openHour: this.openHour, closeHour: this.closeHour }), 'Ventanas aplicadas');
    if (ok) this.bulkKeys.set([]);
  }
  async toggle(d: Dict) {
    if (d['isActive']) {
      const r = await this.confirm.ask({ title: 'Desactivar ventana', confirmLabel: 'Desactivar', tone: 'primary',
        risk: 'Sin esta ventana, el envío solo queda limitado por el aporte activo del calendario.' });
      if (r === null) return;
    }
    await this.run(() => this.api.toggleDeadline(String(d['id'])), 'Ventana actualizada');
  }

  async doPreview() {
    try { this.preview.set(await this.api.previewLimit({ requestType: RT, scope: this.lim.scope, maxRequests: Number(this.lim.maxRequests) })); }
    catch (e) { this.toast.error(apiMessage(e)); }
  }
  async saveLimit() {
    const over = Number(this.preview()?.['over'] ?? 0);
    const r = await this.confirm.ask({ title: 'Guardar límite', confirmLabel: 'Guardar', tone: over ? 'danger' : 'primary',
      risk: over ? `${over} estudiantes ya superan este límite y no podrán enviar más solicitudes en esta ventana.` : 'El nuevo límite rige desde el siguiente envío.' });
    if (r === null) return;
    await this.run(() => this.api.putLimit({ requestType: RT, scope: this.lim.scope, maxRequests: Number(this.lim.maxRequests), isActive: this.lim.isActive }), 'Límite guardado');
    this.preview.set(null);
  }

  async findStudents() {
    try {
      const p = await this.api.students({ q: this.sq.trim(), pageSize: 20 });
      this.found.set(p.rows);
      this.ex.studentUserId = p.rows[0] ? String(p.rows[0]['id']) : '';
      if (!p.rows.length) this.toast.show('No encontramos estudiantes con ese dato', 'info');
    } catch (e) { this.toast.error(apiMessage(e)); }
  }
  async grant() {
    const ok = await this.run(() => this.api.grantException({ studentUserId: this.ex.studentUserId, requestType: RT, periodKey: this.ex.periodKey || null,
      extra: Number(this.ex.extra), reason: this.ex.reason.trim() }), 'Excepción otorgada');
    if (ok) this.ex = { studentUserId: '', periodKey: '', extra: 1, reason: '' };
  }
  async revoke(e: Dict) {
    const reason = await this.confirm.ask({ title: 'Revocar excepción', confirmLabel: 'Revocar', reasonMin: 10,
      risk: 'El estudiante vuelve al límite general desde su próximo envío. Lo que ya envió no cambia.' });
    if (reason === null) return;
    await this.run(() => this.api.revokeException(String(e['id']), reason), 'Excepción revocada');
  }
}
