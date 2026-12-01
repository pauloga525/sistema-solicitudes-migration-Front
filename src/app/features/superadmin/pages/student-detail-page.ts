import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { COURSE_CODES, COURSE_LABELS_LONG, SPECIALTY_NAMES, isBach, paralelosFor } from '../../../core/catalogs';
import { apiMessage } from '../../../core/utils/errors';
import { normalizePassport, validateEcuadorianDni, validatePassport } from '../../../core/utils/validators';
import { ConfirmService } from '../../../shared/ui/confirm.service';
import { STATUS_LABELS, fmtDate, fmtDateTime } from '../../../shared/ui/format';
import { EmptyState, SkeletonRows, StatusKey } from '../../../shared/ui/states';
import { ToastService } from '../../../shared/ui/toast.service';
import { SaApi } from '../sa-api.service';

const RELS = ['Madre', 'Padre', 'Abuelo/a', 'Tío/a', 'Hermano/a', 'Tutor legal', 'Otro'];

@Component({
  selector: 'app-sa-student-detail',
  imports: [FormsModule, RouterLink, StatusKey, EmptyState, SkeletonRows],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <a routerLink="/superadmin/estudiantes" class="back"><span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>Estudiantes</a>
    @if (error()) { <p class="alert alert-error" role="alert">{{ error() }}</p> }
    @if (d(); as x) {
      <div class="page-head">
        <div><h1>{{ x.profile?.names || x.user.email }}</h1>
          <p class="lede">{{ x.user.email }} · cuenta creada el {{ fmtDate(x.user.createdAt) }}
            @if (!x.user.isActive) { · <span class="tag bad">Desactivada</span> }</p></div>
        <div class="actions">
          <a class="btn btn-outline btn-sm" routerLink="/superadmin/solicitudes" [queryParams]="{ search: x.profile?.cedula }">Ver sus solicitudes</a>
          <a class="btn btn-outline btn-sm" routerLink="/superadmin/plazos" [queryParams]="{ excepcion: id() }">Dar excepción de límite</a>
        </div>
      </div>
      <div class="split">
        <div class="col">
          <section class="section">
            <header><h2>Datos personales</h2>
              <span class="end">@if (x.profile?.padronMatch) { <span class="tag ok">En el padrón</span> } @else if (x.profile) { <span class="tag warn">No está en el padrón</span> }
                @if (x.profile && !sEdit) { <button type="button" class="btn btn-text btn-sm" (click)="startStudentEdit(x.profile)">
                  <span class="material-symbols-outlined" aria-hidden="true">edit</span>Editar</button> }</span></header>
            <div class="body">
              @if (sEdit && x.profile) {
                <form class="eform" (submit)="$event.preventDefault(); saveStudent()">
                  <label class="field"><span class="field-label">Nombres</span><input class="input" name="sfn" [(ngModel)]="sEdit.firstNames" maxlength="60" /></label>
                  <label class="field"><span class="field-label">Apellidos</span><input class="input" name="sln" [(ngModel)]="sEdit.lastNames" maxlength="60" /></label>
                  <label class="field"><span class="field-label">Documento</span>
                    <select class="select" name="sdt" [(ngModel)]="sEdit.docType"><option value="cedula">Cédula</option><option value="pasaporte">Pasaporte</option></select></label>
                  <label class="field"><span class="field-label">Número</span><input class="input tnum" name="sced" [(ngModel)]="sEdit.cedula" maxlength="20"
                    [disabled]="hasRequests()" /></label>
                  @if (hasRequests()) { <p class="field-hint wide">El documento no se puede cambiar: ya tiene solicitudes (quedan con el documento con que se enviaron).</p> }
                  <label class="field"><span class="field-label">Curso</span>
                    <select class="select" name="sc" [(ngModel)]="sEdit.course" (ngModelChange)="sEdit.paralelo = ''; sEdit.specialty = ''">
                      @for (c of courseCodes; track c) { <option [value]="c">{{ course(c) }}</option> }</select></label>
                  @if (isBach(sEdit.course)) {
                    <label class="field"><span class="field-label">Especialidad</span>
                      <select class="select" name="ssp" [(ngModel)]="sEdit.specialty" (ngModelChange)="sEdit.paralelo = ''">
                        <option value="">Elegir…</option>@for (e of specialties; track e) { <option [value]="e">{{ e }}</option> }</select></label>
                  }
                  <label class="field"><span class="field-label">Paralelo</span>
                    <select class="select" name="spa" [(ngModel)]="sEdit.paralelo">
                      <option value="">Elegir…</option>@for (pp of paralelosOf(sEdit.course, sEdit.specialty); track pp) { <option [value]="pp">{{ pp }}</option> }</select></label>
                  <p class="field-hint wide">El nombre corregido se actualiza también en sus solicitudes (lo ven los docentes y la administración); curso, paralelo y documento quedan como se enviaron. Al guardar se pide el motivo y queda en la auditoría.</p>
                  <div class="form-actions wide">
                    <button type="button" class="btn btn-text btn-sm" (click)="sEdit = null">Cancelar</button>
                    <button type="submit" class="btn btn-primary btn-sm" [disabled]="busy() || !sEdit.paralelo">Guardar cambios</button></div>
                </form>
              } @else if (x.profile; as p) {
                <dl class="kv">
                  <dt>Nombres</dt><dd>{{ p.names }}</dd><dt>{{ p.docType === 'pasaporte' ? 'Pasaporte' : 'Cédula' }}</dt><dd>{{ p.cedula }}</dd>
                  <dt>Curso</dt><dd>{{ course(p.course) }} {{ p.paralelo }}@if (p.specialty) { · {{ p.specialty }} }</dd>
                  
                  
                  <dt>Estado</dt><dd>{{ p.completed ? 'Datos completos' : 'Le falta el representante principal' }}</dd>
                </dl>
              } @else { <p class="muted">Aún no llena sus datos personales.</p>
                <a class="btn btn-outline btn-sm" routerLink="/superadmin/estudiantes" [queryParams]="{ agregar: x.user.email }">
                  <span class="material-symbols-outlined" aria-hidden="true">edit_note</span>Registrar sus datos y su representante</a> }
            </div>
          </section>

          <section class="section">
            <header><h2>Solicitudes</h2>
              <span class="end">@for (k of statusKeys(x.requestsByStatus); track k) { <span class="tag">{{ labels[k] }}: {{ x.requestsByStatus[k] }}</span> }</span></header>
            @if (x.requests.length) {
              <table class="dtable">
                <thead><tr><th>Número</th><th>Estado</th><th>Fecha</th><th>Plazo</th></tr></thead>
                <tbody>
                  @for (r of x.requests; track r._id) {
                    <tr><td><a class="cell-link mono" [routerLink]="['/superadmin/solicitudes', r._id]">{{ r.requestNumber }}</a></td>
                      <td><app-status-key [status]="r.status" [label]="labels[r.status]" /></td>
                      <td class="mono">{{ fmtDateTime(r.createdAt) }}</td><td class="mono muted">{{ r.dueAt ? fmtDateTime(r.dueAt) : '—' }}</td></tr>
                  }
                </tbody>
              </table>
            } @else { <app-empty icon="description" title="Sin solicitudes" /> }
          </section>
        </div>

        <div class="col">
        <section class="section" aria-labelledby="h-lock">
          <header><span class="material-symbols-outlined hicon" aria-hidden="true">{{ anyUnlocked(x) ? 'lock_open' : 'lock' }}</span><h2 id="h-lock">Edición de datos</h2></header>
          <div class="body stack">
            @if (!x.profile) {
              <p class="muted">El estudiante todavía no registra sus datos.</p>
            } @else {
              <dl class="kv">
                <dt>Datos del estudiante</dt><dd>@if (x.locks.student) { <span class="key k-cancelado"><span class="sq" aria-hidden="true"></span>Bloqueados</span> } @else { <span class="key k-pendiente"><span class="sq" aria-hidden="true"></span>Edición habilitada</span> }</dd>
                <dt>Representante</dt><dd>@if (x.locks.representative) { <span class="key k-cancelado"><span class="sq" aria-hidden="true"></span>Bloqueado</span> } @else { <span class="key k-pendiente"><span class="sq" aria-hidden="true"></span>Edición habilitada</span> }</dd>
                @if (x.locks.unlockedAt) { <dt>Última habilitación</dt><dd>{{ fmtDateTime(x.locks.unlockedAt) }} · {{ x.locks.unlockReason }}</dd> }
              </dl>
              <p class="muted small">El estudiante registra sus datos una sola vez. Para corregirlos debe solicitarlo en persona; al guardar, se bloquean de nuevo.</p>
              <div class="row">
                <select class="select" [(ngModel)]="unlockScope" aria-label="Qué habilitar">
                  <option value="all">Estudiante y representante</option><option value="student">Solo datos del estudiante</option>
                  <option value="representative">Solo representante</option>
                </select>
                <button type="button" class="btn btn-outline btn-sm" (click)="unlock()" [disabled]="busy()">Habilitar edición…</button>
              </div>
              @if (anyUnlocked(x)) { <button type="button" class="btn btn-text btn-sm lockbtn" (click)="relock()" [disabled]="busy()">Volver a bloquear ahora</button> }
            }
          </div>
        </section>
        <section class="section">
          <header><h2>Representantes</h2></header>
          <div class="body reps">
            @for (r of x.representatives; track r.linkId) {
              <article class="rep" [class.primary]="r.isPrimary">
                <div class="rep-top">
                  <a class="strong" [routerLink]="['/superadmin/representantes', r.id]">{{ r.names }}</a>
                  @if (r.isPrimary) { <span class="tag gold">Principal</span> }
                </div>
                <p class="muted">{{ r.relationship }} · {{ r.docType === 'pasaporte' ? 'Pasaporte' : 'Cédula' }} {{ r.cedula }} · {{ r.phone || 'sin teléfono' }}@if (r.email) { · {{ r.email }} }</p>
                @if (rEdit?.id === r.id) {
                  <form class="eform" (submit)="$event.preventDefault(); saveRep()">
                    <label class="field"><span class="field-label">Nombres</span><input class="input" name="rfn" [(ngModel)]="rEdit!.firstNames" maxlength="60" /></label>
                    <label class="field"><span class="field-label">Apellidos</span><input class="input" name="rln" [(ngModel)]="rEdit!.lastNames" maxlength="60" /></label>
                    <label class="field"><span class="field-label">Documento</span>
                      <select class="select" name="rdt" [(ngModel)]="rEdit!.docType"><option value="cedula">Cédula</option><option value="pasaporte">Pasaporte</option></select></label>
                    <label class="field"><span class="field-label">Número</span><input class="input tnum" name="rced" [(ngModel)]="rEdit!.cedula" maxlength="20" /></label>
                    <label class="field"><span class="field-label">Teléfono</span><input class="input tnum" name="rph" [(ngModel)]="rEdit!.phone" maxlength="20" placeholder="09xxxxxxxx" /></label>
                    <label class="field"><span class="field-label">Correo personal</span><input class="input" type="email" name="rem" [(ngModel)]="rEdit!.email" maxlength="254" /></label>
                    <p class="field-hint wide">Si también representa a otro estudiante, el cambio se verá en todos. Al guardar se pide el motivo.</p>
                    <div class="form-actions wide">
                      <button type="button" class="btn btn-text btn-sm" (click)="rEdit = null">Cancelar</button>
                      <button type="submit" class="btn btn-primary btn-sm" [disabled]="busy()">Guardar cambios</button></div>
                  </form>
                }
                <div class="rep-act">
                  @if (rEdit?.id !== r.id) { <button type="button" class="btn btn-text btn-sm" (click)="startRepEdit(r)" [disabled]="busy()">Editar datos</button> }
                  @if (!r.isPrimary) { <button type="button" class="btn btn-text btn-sm" (click)="primary(r.linkId)" [disabled]="busy()">Hacer principal</button> }
                  <button type="button" class="btn btn-text btn-sm danger" (click)="unlink(r)" [disabled]="busy()">Desvincular</button>
                </div>
              </article>
            } @empty { <p class="alert alert-warning"><span class="material-symbols-outlined" aria-hidden="true">warning</span>Este estudiante no tiene representante vinculado.</p> }

            <details class="add">
              <summary>Vincular representante</summary>
              <form class="form-grid one" (submit)="$event.preventDefault(); addLink()">
                <label class="field"><span class="field-label">Nombres y apellidos</span><input class="input" name="n" [(ngModel)]="nl.names" /></label>
                <label class="field"><span class="field-label">Cédula o pasaporte</span><input class="input" name="c" [(ngModel)]="nl.cedula" maxlength="20" /></label>
                <label class="field"><span class="field-label">Teléfono</span><input class="input" name="t" [(ngModel)]="nl.phone" maxlength="10" inputmode="tel" placeholder="09xxxxxxxx" /></label>
                <label class="field"><span class="field-label">Parentesco</span>
                  <select class="select" name="r" [(ngModel)]="nl.relationship">@for (r of rels; track r) { <option>{{ r }}</option> }</select></label>
                <label class="check"><input type="checkbox" name="p" [(ngModel)]="nl.isPrimary" /> Representante principal</label>
                <p class="field-hint">Si la cédula ya existe, se vincula el representante registrado.</p>
                <div class="form-actions"><button type="submit" class="btn btn-primary btn-sm" [disabled]="busy()">Vincular</button></div>
              </form>
            </details>
          </div>
        </section>
        </div>
      </div>

      <section class="section acct" aria-labelledby="h-acct">
        <header><span class="material-symbols-outlined hicon" aria-hidden="true">manage_accounts</span><h2 id="h-acct">Cuenta</h2></header>
        <div class="body stack">
          <p class="muted small">Desactivar solo impide el ingreso. Eliminar borra la cuenta, sus datos de estudiante y los representantes que no estén vinculados a otro estudiante; sus solicitudes y la auditoría se conservan.</p>
          @if (!x.profile && !x.user.inRoster) {
            <div class="test">
              <div><strong>No está en la base de estudiantes</strong>@if (x.user.allowManualProfile) { <span class="tag ok">Registro manual habilitado</span> }
                <p class="muted small">Si es un estudiante nuevo que no figura en el Excel de secretaría, permítele llenar sus datos a mano.</p></div>
              <button type="button" class="btn btn-outline btn-sm" (click)="toggleManual(x)" [disabled]="busy()">{{ x.user.allowManualProfile ? 'Quitar permiso' : 'Permitir registro manual' }}</button>
            </div>
          }
          <div class="test">
            <div><strong>Cuenta de prueba</strong>@if (x.user.testAccount) { <span class="tag warn">Activada</span> }
              <p class="muted small">Puede pedir la "Materia de prueba (sistema)" para probar el flujo con un docente de prueba. Sus solicitudes quedan marcadas como prueba. Úsala solo con cuentas de prueba, nunca con estudiantes reales.</p></div>
            <button type="button" class="btn btn-outline btn-sm" (click)="toggleTest(x)" [disabled]="busy()">{{ x.user.testAccount ? 'Quitar marca de prueba' : 'Marcar como cuenta de prueba' }}</button>
          </div>
          <div class="row wrap">
            @if (x.user.isActive) {
              <button type="button" class="btn btn-danger-outline btn-sm" (click)="deactivate(x)" [disabled]="busy()">
                <span class="material-symbols-outlined" aria-hidden="true">block</span>Desactivar</button>
            } @else {
              <button type="button" class="btn btn-success btn-sm" (click)="reactivate()" [disabled]="busy()">Reactivar</button>
            }
            <button type="button" class="btn btn-danger-outline btn-sm" (click)="remove(x)" [disabled]="busy()">
              <span class="material-symbols-outlined" aria-hidden="true">delete_forever</span>Eliminar cuenta…</button>
          </div>
        </div>
      </section>
    } @else if (!error()) { <app-skeleton-rows [rows]="8" [cols]="3" /> }
  `,
  styles: `
    .eform { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px; margin-top: 6px; }
    .eform .wide { grid-column: 1 / -1; } .eform .field-hint { margin: 0; }
    .eform .form-actions { display: flex; gap: 8px; justify-content: flex-end; }
    .back { display: inline-flex; align-items: center; gap: 6px; text-decoration: none; font: var(--label-lg); width: fit-content; }
    .col { display: grid; gap: 16px; }
    .reps { display: grid; gap: 10px; }
    .rep { border: 1px solid var(--outline-variant); border-radius: 10px; padding: 12px 14px; display: grid; gap: 4px; }
    .rep.primary { border-color: #e2b62c; background: #fffbea; }
    .rep-top { display: flex; align-items: center; gap: 8px; justify-content: space-between; }
    .rep-top a { text-decoration: none; color: var(--on-surface); }
    .rep-act { display: flex; gap: 4px; margin-left: -10px; }
    .danger { --btn-fg: var(--error); }
    .add summary { cursor: pointer; font: var(--label-lg); color: var(--primary-container); padding: 6px 0; }
    .add form { margin-top: 10px; }
    .one { grid-template-columns: 1fr; }
    .stack { display: grid; gap: 10px; } .row { display: flex; gap: 8px; } .row .select { flex: 1; }
    .small { font: var(--label-md); font-weight: 400; } .hicon { color: var(--on-surface-variant); font-size: 20px; } .lockbtn { justify-self: start; }
    .section > table { border-top: 0; }
    .acct { margin-top: 16px; }
    .test { display: flex; gap: 12px; align-items: center; justify-content: space-between; flex-wrap: wrap; padding: 12px 14px; border-radius: 10px;
      background: var(--surface-container-low); }
    .test .tag { margin-left: 8px; } .test p { margin: 4px 0 0; max-width: 640px; } .row.wrap { flex-wrap: wrap; }
  `,
})
export class StudentDetailPage {
  private readonly api = inject(SaApi);
  private readonly confirm = inject(ConfirmService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  readonly id = input.required<string>();
  readonly d = signal<any>(null);
  readonly error = signal<string | null>(null);
  readonly busy = signal(false);
  readonly labels = STATUS_LABELS;
  readonly rels = RELS;
  readonly fmtDate = fmtDate;
  readonly fmtDateTime = fmtDateTime;
  nl = { names: '', cedula: '', phone: '', relationship: 'Madre', isPrimary: false };
  unlockScope = 'all';
  anyUnlocked(x: any) { return !!x.profile && (!x.locks.student || !x.locks.representative); }

  constructor() { queueMicrotask(() => void this.load()); }

  // ── corrección de datos (SUPERADMIN) ──
  readonly courseCodes = COURSE_CODES;
  readonly specialties = SPECIALTY_NAMES;
  readonly isBach = isBach;
  sEdit: { firstNames: string; lastNames: string; docType: string; cedula: string; course: string; paralelo: string; specialty: string } | null = null;
  rEdit: { id: string; firstNames: string; lastNames: string; docType: string; cedula: string; phone: string; email: string } | null = null;
  paralelosOf(c: string, sp: string) { return c ? paralelosFor(c, isBach(c) ? sp || null : null) : []; }
  hasRequests() { return Object.values(this.d()?.requestsByStatus ?? {}).some((n) => Number(n) > 0); }
  startStudentEdit(p: any) {
    this.sEdit = { firstNames: p.firstNames ?? '', lastNames: p.lastNames ?? '', docType: p.docType ?? 'cedula', cedula: p.cedula ?? '',
                   course: p.course ?? '', paralelo: p.paralelo ?? '', specialty: p.specialty ?? '' };
  }
  async saveStudent() {
    const e = this.sEdit;
    if (!e) return;
    const reason = await this.confirm.ask({ title: 'Corregir datos del estudiante', confirmLabel: 'Guardar cambios', tone: 'primary', reasonMin: 10,
      reasonLabel: 'Motivo de la corrección', risk: 'Se cambian los datos del estudiante. Las solicitudes ya enviadas no cambian. Queda registrado a tu nombre.' });
    if (reason === null) return;
    this.busy.set(true);
    try {
      await this.api.editStudentProfile(this.id(), { firstNames: e.firstNames.trim(), lastNames: e.lastNames.trim(), docType: e.docType,
        cedula: e.cedula.trim(), course: e.course, paralelo: e.paralelo, specialty: isBach(e.course) ? e.specialty || null : null, reason });
      this.sEdit = null;
      this.toast.ok('Datos del estudiante corregidos');
      await this.load();
    } catch (err) { this.toast.error(apiMessage(err)); } finally { this.busy.set(false); }
  }
  startRepEdit(r: any) {
    this.rEdit = { id: r.id, firstNames: r.firstNames ?? '', lastNames: r.lastNames ?? '', docType: r.docType ?? 'cedula',
                   cedula: r.cedula ?? '', phone: r.phone ?? '', email: r.email ?? '' };
    if (!this.rEdit.firstNames && !this.rEdit.lastNames && r.names) {  // datos antiguos con el nombre en un solo campo
      const w = String(r.names).split(' ');
      this.rEdit.firstNames = w.slice(0, Math.max(1, w.length - 2)).join(' ');
      this.rEdit.lastNames = w.slice(Math.max(1, w.length - 2)).join(' ');
    }
  }
  async saveRep() {
    const e = this.rEdit;
    if (!e) return;
    const reason = await this.confirm.ask({ title: 'Corregir datos del representante', confirmLabel: 'Guardar cambios', tone: 'primary', reasonMin: 10,
      reasonLabel: 'Motivo de la corrección', risk: 'Se cambian los datos del representante para todos los estudiantes vinculados a él. Las solicitudes ya enviadas no cambian. Queda registrado a tu nombre.' });
    if (reason === null) return;
    this.busy.set(true);
    try {
      const b: Record<string, unknown> = { firstNames: e.firstNames.trim(), lastNames: e.lastNames.trim(), docType: e.docType,
        cedula: e.cedula.trim(), reason };
      if (e.phone.trim()) b['phone'] = e.phone.trim();
      b['email'] = e.email.trim();
      await this.api.editRep(e.id, b);
      this.rEdit = null;
      this.toast.ok('Datos del representante corregidos');
      await this.load();
    } catch (err) { this.toast.error(apiMessage(err)); } finally { this.busy.set(false); }
  }
  course(c: string) { return COURSE_LABELS_LONG[c] ?? c; }
  statusKeys(o: Record<string, number>) { return Object.keys(o ?? {}); }

  async load() {
    try { this.d.set(await this.api.student(this.id())); } catch (e) { this.error.set(apiMessage(e, 'No pudimos cargar la ficha.')); }
  }

  private async run(fn: () => Promise<{ representatives: unknown[] }>, ok: string) {
    this.busy.set(true);
    try { await fn(); this.toast.ok(ok); await this.load(); } catch (e) { this.toast.error(apiMessage(e)); } finally { this.busy.set(false); }
  }

  async unlock() {
    const what = { all: 'sus datos y los del representante', student: 'sus datos', representative: 'los datos del representante' }[this.unlockScope] ?? 'sus datos';
    const reason = await this.confirm.ask({ title: 'Habilitar edición de datos', confirmLabel: 'Habilitar', tone: 'primary', reasonMin: 10,
      reasonLabel: 'Motivo (solicitud presencial)',
      risk: `El estudiante podrá corregir ${what} desde su cuenta. Al guardar, se bloquean otra vez. Queda registrado a tu nombre.` });
    if (reason === null) return;
    this.busy.set(true);
    try { this.d.set(await this.api.unlockStudent(this.id(), reason, this.unlockScope)); this.toast.ok('Edición habilitada'); }
    catch (e) { this.toast.error(apiMessage(e)); } finally { this.busy.set(false); }
  }

  async relock() {
    this.busy.set(true);
    try { this.d.set(await this.api.lockStudent(this.id())); this.toast.ok('Datos bloqueados'); }
    catch (e) { this.toast.error(apiMessage(e)); } finally { this.busy.set(false); }
  }

  primary(linkId: string) { return this.run(() => this.api.setPrimary(linkId), 'Representante principal actualizado'); }

  async unlink(r: { linkId: string; names: string; isPrimary: boolean }) {
    const reason = await this.confirm.ask({ title: `Desvincular a ${r.names}`, confirmLabel: 'Desvincular', reasonMin: 10,
      risk: r.isPrimary ? 'Es el representante principal: si hay otro vinculado, pasará a ser el principal. Si no, el estudiante no podrá enviar solicitudes hasta registrar uno.'
        : 'El vínculo se marca como inactivo (no se borra) y deja de aparecer en las solicitudes nuevas.' });
    if (reason === null) return;
    await this.run(() => this.api.unlink(r.linkId, reason), 'Representante desvinculado');
  }

  async addLink() {
    // Cédula ecuatoriana o, si no lo es, pasaporte (5 a 20 letras y números).
    const ced = validateEcuadorianDni(this.nl.cedula.trim());
    if (!ced && !validatePassport(this.nl.cedula)) { this.toast.error('Escribe una cédula válida o un pasaporte (5 a 20 letras y números).'); return; }
    const doc = ced ? { cedula: this.nl.cedula.trim(), docType: 'cedula' } : { cedula: normalizePassport(this.nl.cedula), docType: 'pasaporte' };
    await this.run(() => this.api.link({ studentUserId: this.id(), ...this.nl, ...doc, names: this.nl.names.trim() }), 'Representante vinculado');
    this.nl = { names: '', cedula: '', phone: '', relationship: 'Madre', isPrimary: false };
  }

  async deactivate(x: any) {
    const reason = await this.confirm.ask({ title: 'Desactivar cuenta', confirmLabel: 'Desactivar', reasonMin: 10,
      risk: `${x.user.email} no podrá ingresar hasta que se reactive. Sus datos y solicitudes se conservan.` });
    if (reason === null) return;
    this.busy.set(true);
    try { await this.api.deactivate(this.id(), reason); this.toast.ok('Cuenta desactivada'); await this.load(); }
    catch (e) { this.toast.error(apiMessage(e)); } finally { this.busy.set(false); }
  }

  async toggleManual(x: any) {
    this.busy.set(true);
    try { await this.api.setManualProfile(this.id(), !x.user.allowManualProfile); this.toast.ok('Actualizado'); await this.load(); }
    catch (e) { this.toast.error(apiMessage(e)); } finally { this.busy.set(false); }
  }

  async toggleTest(x: any) {
    this.busy.set(true);
    try {
      const r = await this.api.setTestAccount(this.id(), !x.user.testAccount);
      this.toast.ok(r.testAccount ? 'Marcada como cuenta de prueba' : 'Ya no es cuenta de prueba');
      await this.load();
    } catch (e) { this.toast.error(apiMessage(e)); } finally { this.busy.set(false); }
  }

  async reactivate() {
    this.busy.set(true);
    try { await this.api.reactivate(this.id()); this.toast.ok('Cuenta reactivada'); await this.load(); }
    catch (e) { this.toast.error(apiMessage(e)); } finally { this.busy.set(false); }
  }

  async remove(x: any) {
    const ident = x.user.email ?? '';
    const reason = await this.confirm.ask({ title: 'Eliminar cuenta', confirmLabel: 'Eliminar definitivamente', reasonMin: 10, typeToConfirm: ident,
      risk: 'Se borran la cuenta, sus datos de estudiante y los representantes que no estén vinculados a otro estudiante. No se puede deshacer. Sus solicitudes se conservan.' });
    if (reason === null) return;
    this.busy.set(true);
    try {
      await this.api.deleteUser(this.id(), reason, ident);
      this.toast.ok('Cuenta eliminada');
      void this.router.navigate(['/superadmin/estudiantes']);
    } catch (e) { this.toast.error(apiMessage(e)); } finally { this.busy.set(false); }
  }
}
