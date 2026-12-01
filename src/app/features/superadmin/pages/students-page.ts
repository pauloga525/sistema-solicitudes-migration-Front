import { ChangeDetectionStrategy, Component, ElementRef, inject, input, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { COURSE_CODES, COURSE_LABELS_LONG, PARALELOS, SPECIALTY_NAMES, isBach, paralelosFor } from '../../../core/catalogs';
import { ToastService } from '../../../shared/ui/toast.service';
import { apiMessage } from '../../../core/utils/errors';
import { fmtAgo } from '../../../shared/ui/format';
import { Pager } from '../../../shared/ui/pager';
import { EmptyState, SkeletonRows } from '../../../shared/ui/states';
import { Dict, Page, SaApi } from '../sa-api.service';

@Component({
  selector: 'app-sa-students',
  imports: [FormsModule, Pager, EmptyState, SkeletonRows],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page-head">
      <div><h1>Estudiantes</h1><p class="lede">Cuentas de estudiantes con sus datos (descifrados solo para ti; cada consulta queda auditada).</p></div>
      <div class="actions"><button type="button" class="btn btn-primary" (click)="openNew()">
        <span class="material-symbols-outlined" aria-hidden="true">person_add</span>Agregar estudiante</button></div>
    </div>
    <form class="filters" (submit)="$event.preventDefault(); search()" role="search">
      <label class="field grow"><span class="field-label">Buscar</span>
        <input class="input" type="search" name="q" [(ngModel)]="f.q" placeholder="Nombre, correo o cédula exacta" /></label>
      <label class="field"><span class="field-label">Curso</span>
        <select class="select" name="course" [(ngModel)]="f.course" (ngModelChange)="search()"><option value="">Todos</option>
          @for (c of courses; track c[0]) { <option [value]="c[0]">{{ c[1] }}</option> }</select></label>
      <label class="field"><span class="field-label">Paralelo</span>
        <select class="select" name="paralelo" [(ngModel)]="f.paralelo" (ngModelChange)="search()"><option value="">Todos</option>
          @for (p of paralelos; track p) { <option [value]="p">{{ p }}</option> }</select></label>
      <label class="field"><span class="field-label">Datos</span>
        <select class="select" name="profile" [(ngModel)]="f.profile" (ngModelChange)="search()"><option value="">Todos</option>
          <option value="complete">Completos</option><option value="incomplete">Incompletos</option></select></label>
      <label class="field"><span class="field-label">Padrón</span>
        <select class="select" name="padron" [(ngModel)]="f.padron" (ngModelChange)="search()"><option value="">Todos</option>
          <option value="yes">En el padrón</option><option value="no">No encontrado</option></select></label>
      <button type="submit" class="btn btn-outline">Buscar</button>
    </form>
    <div class="table-wrap">
      @if (error()) { <p class="alert alert-error" role="alert" style="margin:12px">{{ error() }}</p> }
      @if (loading() && !page()) { <app-skeleton-rows [cols]="6" /> }
      @else if (page()?.rows?.length) {
        <div class="table-scroll">
          <table class="dtable">
            <thead><tr><th>Estudiante</th><th>Curso</th><th>Datos</th><th class="num">Repr.</th><th class="num">Solicitudes</th><th>Último ingreso</th></tr></thead>
            <tbody>
              @for (s of page()!.rows; track s['id']) {
                <tr class="clickable" tabindex="0" (click)="open(s)" (keydown.enter)="open(s)">
                  <td><span class="strong">{{ s['name'] || '(sin datos)' }}</span><span class="sub">{{ s['email'] }}</span></td>
                  <td>{{ s['course'] ? courseLabel(s['course']) + ' ' + s['paralelo'] : '—' }}</td>
                  <td>
                    @if (s['profileCompleted']) { <span class="tag ok">Completos</span> } @else { <span class="tag warn">Incompletos</span> }
                    @if (!s['padronMatch'] && s['course']) { <span class="tag" title="La cédula no aparece en el padrón importado">Fuera del padrón</span> }
                    @if (!s['isActive']) { <span class="tag bad">Desactivado</span> }
                  </td>
                  <td class="num" [class.bad-n]="!s['representatives']">{{ s['representatives'] }}</td>
                  <td class="num">{{ s['requests'] }}</td>
                  <td class="muted">{{ s['lastLoginAt'] ? ago($any(s['lastLoginAt'])) : 'Nunca' }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <app-pager [page]="page()!.page" [pageSize]="page()!.pageSize" [total]="page()!.total" [totalPages]="page()!.totalPages" (go)="go($event)" />
      } @else if (!loading()) {
        <app-empty icon="school" title="No hay estudiantes con esos filtros" text="Los estudiantes aparecen aquí cuando crean su cuenta con el correo institucional." />
      }
    </div>

    <dialog #nd class="sheet" aria-labelledby="nd-title" (close)="ndError.set(null)">
      <div class="sheet-head"><h2 id="nd-title">Agregar estudiante</h2>
        <button type="button" class="icon-btn" (click)="nd.close()" aria-label="Cerrar"><span class="material-symbols-outlined">close</span></button></div>
      <form class="sheet-body nform" (submit)="$event.preventDefault(); createStudent()">
        <p class="muted wide">Quedan registrados sus datos y los de su representante. Cuando el estudiante ingrese con su correo institucional
          (Google) ya podrá enviar su solicitud. Si ya tiene una cuenta sin datos con ese correo, se le completan.</p>
        <h3 class="wide">Estudiante</h3>
        <label class="field wide"><span class="field-label">Correo institucional</span>
          <input class="input" type="email" name="ne" [(ngModel)]="ns.email" placeholder="nombreapellido.est@uets.edu.ec" autocomplete="off" /></label>
        <label class="field"><span class="field-label">Nombres</span><input class="input" name="nfn" [(ngModel)]="ns.firstNames" maxlength="60" /></label>
        <label class="field"><span class="field-label">Apellidos</span><input class="input" name="nln" [(ngModel)]="ns.lastNames" maxlength="60" /></label>
        <label class="field"><span class="field-label">Documento</span>
          <select class="select" name="ndt" [(ngModel)]="ns.docType"><option value="cedula">Cédula</option><option value="pasaporte">Pasaporte</option></select></label>
        <label class="field"><span class="field-label">Número</span><input class="input tnum" name="nced" [(ngModel)]="ns.cedula" maxlength="20" /></label>
        <label class="field"><span class="field-label">Curso</span>
          <select class="select" name="nc" [(ngModel)]="ns.course" (ngModelChange)="ns.paralelo = ''; ns.specialty = ''">
            <option value="">Elegir…</option>@for (c of courseCodes; track c) { <option [value]="c">{{ courseLabel(c) }}</option> }</select></label>
        @if (isBach(ns.course)) {
          <label class="field"><span class="field-label">Especialidad</span>
            <select class="select" name="nsp" [(ngModel)]="ns.specialty" (ngModelChange)="ns.paralelo = ''">
              <option value="">Elegir…</option>@for (e of specialties; track e) { <option [value]="e">{{ e }}</option> }</select></label>
        }
        <label class="field"><span class="field-label">Paralelo</span>
          <select class="select" name="npa" [(ngModel)]="ns.paralelo" [disabled]="!ns.course || (isBach(ns.course) && !ns.specialty)">
            <option value="">Elegir…</option>@for (pp of paralelosOf(); track pp) { <option [value]="pp">{{ pp }}</option> }</select></label>
        <h3 class="wide">Representante legal</h3>
        <label class="field"><span class="field-label">Nombres</span><input class="input" name="rfn" [(ngModel)]="ns.rep.firstNames" maxlength="60" /></label>
        <label class="field"><span class="field-label">Apellidos</span><input class="input" name="rln" [(ngModel)]="ns.rep.lastNames" maxlength="60" /></label>
        <label class="field"><span class="field-label">Documento</span>
          <select class="select" name="rdt" [(ngModel)]="ns.rep.docType"><option value="cedula">Cédula</option><option value="pasaporte">Pasaporte</option></select></label>
        <label class="field"><span class="field-label">Número</span><input class="input tnum" name="rced" [(ngModel)]="ns.rep.cedula" maxlength="20" /></label>
        <label class="field"><span class="field-label">Celular o teléfono</span><input class="input tnum" name="rph" [(ngModel)]="ns.rep.phone" maxlength="20" placeholder="09xxxxxxxx" /></label>
        <label class="field"><span class="field-label">Correo personal</span><input class="input" type="email" name="rem" [(ngModel)]="ns.rep.email" maxlength="254" /></label>
        <label class="field"><span class="field-label">Parentesco</span>
          <select class="select" name="rrel" [(ngModel)]="ns.rep.relationship">@for (r of rels; track r) { <option [value]="r">{{ r }}</option> }</select></label>
        @if (ndError()) { <p class="alert alert-error wide" role="alert">{{ ndError() }}</p> }
        <div class="form-actions wide">
          <button type="button" class="btn btn-text" (click)="nd.close()">Cancelar</button>
          <button type="submit" class="btn btn-primary" [disabled]="saving()">{{ saving() ? 'Guardando…' : 'Registrar estudiante' }}</button></div>
      </form>
    </dialog>
  `,
  styles: `.bad-n { color: var(--error); font-weight: 650; }
    .nform { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 12px; align-content: start; }
    .nform .wide { grid-column: 1 / -1; } .nform h3 { margin: 6px 0 0; font: var(--title-sm, var(--title-md)); }
    .nform p { margin: 0; } .nform .form-actions { display: flex; justify-content: flex-end; gap: 8px; }`,
})
export class StudentsPage {
  private readonly api = inject(SaApi);
  private readonly router = inject(Router);
  readonly courses = Object.entries(COURSE_LABELS_LONG);
  readonly paralelos = PARALELOS;
  readonly ago = fmtAgo;
  f = { q: '', course: '', paralelo: '', profile: '', padron: '' };
  readonly pageNo = signal(1);
  readonly page = signal<Page<Dict> | null>(null);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);

  // ── alta manual ──
  private readonly toast = inject(ToastService);
  private readonly nd = viewChild.required<ElementRef<HTMLDialogElement>>('nd');
  /** ?agregar=correo (desde la ficha de una cuenta sin datos) abre el formulario con ese correo. */
  readonly agregar = input<string | undefined>();
  readonly courseCodes = COURSE_CODES;
  readonly specialties = SPECIALTY_NAMES;
  readonly isBach = isBach;
  readonly rels = ['Madre', 'Padre', 'Representante legal', 'Abuelo/a', 'Tío/a', 'Hermano/a', 'Tutor legal', 'Otro'];
  readonly saving = signal(false);
  readonly ndError = signal<string | null>(null);
  ns = this.blank();
  private blank() {
    return { email: '', firstNames: '', lastNames: '', docType: 'cedula', cedula: '', course: '', paralelo: '', specialty: '',
             rep: { firstNames: '', lastNames: '', docType: 'cedula', cedula: '', phone: '', email: '', relationship: 'Madre' } };
  }
  paralelosOf() { return this.ns.course ? paralelosFor(this.ns.course, isBach(this.ns.course) ? this.ns.specialty || null : null) : []; }
  openNew(email = '') {
    this.ns = this.blank();
    this.ns.email = email;
    this.ndError.set(null);
    this.nd().nativeElement.showModal();
  }
  async createStudent() {
    const n = this.ns;
    if (!n.email.trim() || !n.firstNames.trim() || !n.lastNames.trim() || !n.cedula.trim() || !n.paralelo
        || !n.rep.firstNames.trim() || !n.rep.lastNames.trim() || !n.rep.cedula.trim() || !n.rep.phone.trim() || !n.rep.email.trim()) {
      this.ndError.set('Completa todos los datos del estudiante y del representante.');
      return;
    }
    this.saving.set(true);
    this.ndError.set(null);
    try {
      const r = await this.api.createStudent({
        email: n.email.trim(), firstNames: n.firstNames.trim(), lastNames: n.lastNames.trim(), docType: n.docType, cedula: n.cedula.trim(),
        course: n.course, paralelo: n.paralelo, specialty: isBach(n.course) ? n.specialty || null : null,
        representative: { ...n.rep, firstNames: n.rep.firstNames.trim(), lastNames: n.rep.lastNames.trim(), cedula: n.rep.cedula.trim(),
                          phone: n.rep.phone.trim(), email: n.rep.email.trim() } });
      this.nd().nativeElement.close();
      this.toast.ok(r.created ? 'Estudiante registrado: al ingresar con su correo ya puede enviar su solicitud' : 'Datos completados en su cuenta');
      void this.router.navigate(['/superadmin/estudiantes', r.id]);
    } catch (e) { this.ndError.set(apiMessage(e, 'No se pudo registrar.')); }
    finally { this.saving.set(false); }
  }

  constructor() {
    void this.load();
    queueMicrotask(() => { const e = this.agregar(); if (e) this.openNew(e); });
  }
  courseLabel(c: unknown) { return (COURSE_LABELS_LONG as Record<string, string>)[String(c)] ?? String(c); }
  search() { this.pageNo.set(1); void this.load(); }
  go(p: number) { this.pageNo.set(p); void this.load(); }
  open(s: Dict) { void this.router.navigate(['/superadmin/estudiantes', s['id']]); }

  async load() {
    this.loading.set(true);
    this.error.set(null);
    try { this.page.set(await this.api.students({ ...this.f, q: this.f.q.trim(), page: this.pageNo() })); }
    catch (e) { this.error.set(apiMessage(e, 'No pudimos cargar los estudiantes.')); }
    finally { this.loading.set(false); }
  }
}
