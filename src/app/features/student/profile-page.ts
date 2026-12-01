import { ChangeDetectionStrategy, Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { SessionService } from '../../core/auth/session.service';
import { COURSE_CODES, COURSE_LABELS_LONG, SPECIALTY_NAMES, isBach, paralelosFor } from '../../core/catalogs';
import { apiMessage } from '../../core/utils/errors';
import { DocType, normalizePassport, onlyLetters, toTitleCase, validateEcuadorianDni, validateIdentity } from '../../core/utils/validators';
import { ConfirmService } from '../../shared/ui/confirm.service';
import { ToastService } from '../../shared/ui/toast.service';
import { Locks, MeApi, Rep, RosterData } from './me-api.service';

type Tab = 'estudiante' | 'representante';
const PHONE = /^0\d{8,9}$/;

/** Divide un nombre completo guardado antes del formulario actual: los dos últimos términos son los apellidos. */
function split(full: string | null | undefined): { first: string; last: string } {
  const w = (full ?? '').trim().split(/\s+/).filter(Boolean);
  return w.length >= 3 ? { first: w.slice(0, -2).join(' '), last: w.slice(-2).join(' ') } : { first: w.join(' '), last: '' };
}

/**
 * Registro de datos del estudiante en dos pestañas: 1) sus datos y 2) su representante.
 * Todo se guarda cifrado; el servidor vuelve a validar curso, paralelo y especialidad.
 */
@Component({
  selector: 'app-profile-page',
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page-head"><div><h1>Mis datos</h1>
      <p class="lede">Los usamos para llenar tus solicitudes y el comprobante oficial. Se guardan cifrados y solo el personal autorizado puede verlos.</p></div></div>

    @if (!loading() && !hasProfile() && roster(); as ro) {
      <section class="section confirm" aria-labelledby="h-conf">
        <header><h2 id="h-conf">Confirma tus datos</h2><span class="end muted">{{ email() }}</span></header>
        <div class="body stack">
          <p class="lead">La institución ya registró tus datos. Revísalos, elige tu curso y escribe los datos de tu representante legal.</p>
          <div class="card"><h3>Estudiante</h3>
            <dl class="kv"><dt>Nombres</dt><dd>{{ ro.student.names }}</dd>
              <dt>{{ ro.student.docType === 'pasaporte' ? 'Pasaporte' : 'Cédula' }}</dt><dd class="tnum">{{ ro.student.cedula }}</dd></dl></div>
          <div class="pick">
            <label class="field"><span class="field-label">Curso</span>
              <select class="select" name="ccourse" [ngModel]="p.course" (ngModelChange)="setCourse($event)" required>
                <option value="" disabled>Elige tu curso</option>
                @for (c of courses; track c) { <option [value]="c">{{ courseLabels[c] }}</option> }
              </select></label>
            @if (bach()) {
              <label class="field"><span class="field-label">Especialidad</span>
                <select class="select" name="cspec" [ngModel]="p.specialty" (ngModelChange)="setSpecialty($event)" required>
                  <option value="" disabled>Elige tu especialidad</option>
                  @for (sp of specialties; track sp) { <option [value]="sp">{{ sp }}</option> }
                </select></label>
            }
            <label class="field"><span class="field-label">{{ bach() ? 'Curso de la especialidad' : 'Paralelo' }}</span>
              <select class="select" name="cpar" [(ngModel)]="p.paralelo" required [disabled]="!paralelos().length">
                <option value="" disabled>{{ !p.course ? 'Primero elige el curso' : bach() && !p.specialty ? 'Primero elige la especialidad' : 'Elige' }}</option>
                @for (x of paralelos(); track x) { <option [value]="x">{{ x }}</option> }
              </select></label>
          </div>
          @if (ro.hasRepresentative) {
            <div class="repbox">
              <h3>Datos de tu representante legal</h3>
              <p class="muted">Eres menor de edad: tu representante legal autoriza la solicitud. Escribe sus datos junto a él o ella;
                deben coincidir con los que tiene registrados la institución.</p>
              <fieldset class="field doctype"><legend class="field-label">Documento del representante</legend>
                <label><input type="radio" name="crdt" value="cedula" [ngModel]="rc.docType" (ngModelChange)="rc.docType = $event; rc.cedula = ''" /> Cédula</label>
                <label><input type="radio" name="crdt" value="pasaporte" [ngModel]="rc.docType" (ngModelChange)="rc.docType = $event; rc.cedula = ''" /> Pasaporte</label>
              </fieldset>
              <div class="pick">
                <label class="field"><span class="field-label">{{ rc.docType === 'pasaporte' ? 'Número de pasaporte' : 'Número de cédula' }}</span>
                  @if (rc.docType === 'pasaporte') {
                    <input class="input tnum" name="crced" [ngModel]="rc.cedula" (ngModelChange)="rc.cedula = passport($event)" maxlength="20" autocomplete="off" />
                  } @else {
                    <input class="input tnum" name="crced" [ngModel]="rc.cedula" (ngModelChange)="rc.cedula = digits($event)" inputmode="numeric" maxlength="10" autocomplete="off" />
                  }</label>
                <label class="field"><span class="field-label">Correo personal</span>
                  <input class="input" type="email" name="crmail" [(ngModel)]="rc.email" autocomplete="off" placeholder="nombre@gmail.com" /></label>
                <label class="field"><span class="field-label">Celular o teléfono</span>
                  <input class="input tnum" name="crtel" [ngModel]="rc.phone" (ngModelChange)="rc.phone = phoneChars($event)" inputmode="tel" maxlength="20" autocomplete="off" placeholder="09xxxxxxxx" aria-describedby="crtel-hint" />
                  <span class="field-hint" id="crtel-hint">Uno de los números que dejó registrados en la institución.</span></label>
              </div>
            </div>
          }
          <div class="warn-big" role="note"><span class="material-symbols-outlined" aria-hidden="true">warning</span>
            <div><strong>Revisa bien antes de confirmar.</strong> Estos datos aparecerán en tus solicitudes y en el comprobante oficial,
              y después no podrás cambiarlos. Si algo está mal, <b>no confirmes</b> y acércate a secretaría.</div></div>
          @if (cErr()) { <p class="alert alert-error" role="alert">{{ cErr() }}</p> }
          <div class="form-actions spread">
            <button type="button" class="btn btn-text" (click)="wrongData()">Mis datos no son correctos</button>
            <button type="button" class="btn btn-primary btn-lg" [disabled]="busy()" (click)="confirmRoster()">
              <span class="material-symbols-outlined" aria-hidden="true">verified</span>Mis datos son correctos</button>
          </div>
        </div>
      </section>

      <dialog #confirmDlg class="dialog sure" aria-labelledby="sure-title" (close)="sureOpen.set(false)">
        @if (sureOpen()) {
          <div class="sure-icon"><span class="material-symbols-outlined" aria-hidden="true">priority_high</span></div>
          <h2 id="sure-title">¿Estás seguro de que tus datos son correctos?</h2>
          <p>{{ ro.student.names }} · {{ courseLabels[p.course] }} {{ p.paralelo }}@if (p.specialty) { · {{ p.specialty }} }</p>
          <p class="muted">Al confirmar, tus datos y los de tu representante quedan registrados y <b>no podrás cambiarlos</b>.</p>
          <div class="dialog-actions">
            <button type="button" class="btn btn-text" (click)="closeSure()">Volver a revisar</button>
            <button type="button" class="btn btn-primary" [disabled]="busy()" (click)="doConfirm()">{{ busy() ? 'Guardando…' : 'Sí, mis datos son correctos' }}</button>
          </div>
        }
      </dialog>
    } @else if (!loading() && !hasProfile() && !manualAllowed()) {
      <section class="section"><div class="body missing">
        <span class="material-symbols-outlined" aria-hidden="true">person_search</span>
        <h2>No encontramos tus datos</h2>
        <p>Tu correo ({{ email() }}) no está en la base de estudiantes de la institución. Acércate a secretaría para que registren tus datos;
          luego vuelve a ingresar.</p>
      </div></section>
    } @else {
    <div class="tabs steps" role="tablist" aria-label="Pasos del registro">
      <button type="button" role="tab" id="tab-est" aria-controls="panel-est" [attr.aria-selected]="tab() === 'estudiante'" (click)="tab.set('estudiante')">
        <span class="num" [class.done]="hasProfile()" aria-hidden="true">{{ hasProfile() ? '✓' : '1' }}</span>Datos del estudiante
      </button>
      <button type="button" role="tab" id="tab-rep" aria-controls="panel-rep" [attr.aria-selected]="tab() === 'representante'"
              [disabled]="!hasProfile()" (click)="tab.set('representante')" [attr.title]="hasProfile() ? null : 'Primero guarda tus datos'">
        <span class="num" [class.done]="hasPrimary()" aria-hidden="true">{{ hasPrimary() ? '✓' : '2' }}</span>Datos del representante
      </button>
    </div>

    @if (loading()) {
      <div class="section"><div class="body"><span class="skeleton" style="height:220px;display:block"></span></div></div>
    } @else if (tab() === 'estudiante') {
      <section class="section" id="panel-est" role="tabpanel" aria-labelledby="tab-est">
        <header><h2>Datos del estudiante</h2><span class="end muted">{{ email() }}</span></header>
        @if (locks().student) {
          <div class="body ro">
            <dl class="kv">
              <dt>Nombres</dt><dd>{{ p.firstNames }}</dd><dt>Apellidos</dt><dd>{{ p.lastNames }}</dd>
              <dt>{{ docLabel(p.docType) }}</dt><dd class="tnum">{{ p.cedula }}</dd><dt>Curso</dt><dd>{{ courseLabels[p.course] }}</dd>
              @if (p.specialty) { <dt>Especialidad</dt><dd>{{ p.specialty }}</dd> }
              <dt>{{ p.specialty ? 'Curso de la especialidad' : 'Paralelo' }}</dt><dd>{{ p.paralelo }}</dd>
            </dl>
            <p class="alert alert-info wide" role="status"><span class="material-symbols-outlined" aria-hidden="true">lock</span>
            <span>Estos datos ya están registrados y no se pueden cambiar desde tu cuenta. Si necesitas corregirlos, acércate al <strong>Departamento de Sistemas</strong> para que habiliten la edición.</span></p>
          </div>
        } @else {
        @if (hasProfile()) {
          <p class="alert alert-warning unlock-note" role="status"><span class="material-symbols-outlined" aria-hidden="true">lock_open</span>
            <span>El Departamento de Sistemas habilitó la corrección de tus datos. Al guardar, quedarán bloqueados de nuevo.</span></p>
        }
        <form class="body form-grid" (submit)="$event.preventDefault(); saveProfile()" novalidate>
          <label class="field"><span class="field-label">Nombres</span>
            <input class="input" name="fn" [ngModel]="p.firstNames" (ngModelChange)="p.firstNames = onlyLetters($event)" (blur)="p.firstNames = title(p.firstNames)"
                   autocomplete="given-name" maxlength="60" required placeholder="Ej.: María José" aria-describedby="fn-hint" />
            <span class="field-hint" id="fn-hint">Uno o más nombres.</span></label>
          <label class="field"><span class="field-label">Apellidos</span>
            <input class="input" name="ln" [ngModel]="p.lastNames" (ngModelChange)="p.lastNames = onlyLetters($event)" (blur)="p.lastNames = title(p.lastNames)"
                   autocomplete="family-name" maxlength="60" required placeholder="Ej.: Pérez López" aria-describedby="ln-hint" />
            <span class="field-hint" id="ln-hint">Escribe tus dos apellidos.</span></label>
          <fieldset class="field doctype" [disabled]="locked()"><legend class="field-label">Documento de identidad</legend>
            <label><input type="radio" name="pdt" value="cedula" [ngModel]="p.docType" (ngModelChange)="p.docType = $event; p.cedula = ''" /> Cédula</label>
            <label><input type="radio" name="pdt" value="pasaporte" [ngModel]="p.docType" (ngModelChange)="p.docType = $event; p.cedula = ''" /> Pasaporte (extranjeros)</label>
          </fieldset>
          <label class="field"><span class="field-label">{{ p.docType === 'pasaporte' ? 'Número de pasaporte' : 'Número de cédula' }}</span>
            @if (p.docType === 'pasaporte') {
              <input class="input tnum" name="ced" [ngModel]="p.cedula" (ngModelChange)="p.cedula = passport($event)" maxlength="20" required autocapitalize="characters"
                     [disabled]="locked()" [class.invalid]="p.cedula.length >= 5 && !idOk(p.cedula, 'pasaporte')" />
              <span class="field-hint">Letras y números, tal como aparece en el pasaporte.</span>
            } @else {
              <input class="input tnum" name="ced" [ngModel]="p.cedula" (ngModelChange)="p.cedula = digits($event)" inputmode="numeric" maxlength="10" required
                     [disabled]="locked()" [class.invalid]="p.cedula.length === 10 && !ced(p.cedula)" />
              @if (p.cedula.length === 10 && !ced(p.cedula)) { <span class="field-error">Revisa la cédula: no es válida.</span> }
            }
            @if (locked()) { <span class="field-hint">Ya tienes solicitudes: para cambiarla pide ayuda a la institución.</span> }</label>
          <label class="field"><span class="field-label">Curso</span>
            <select class="select" name="course" [ngModel]="p.course" (ngModelChange)="setCourse($event)" required>
              <option value="" disabled>Elige tu curso</option>
              @for (c of courses; track c) { <option [value]="c">{{ courseLabels[c] }}</option> }
            </select></label>
          @if (bach()) {
            <label class="field"><span class="field-label">Especialidad</span>
              <select class="select" name="spec" [ngModel]="p.specialty" (ngModelChange)="setSpecialty($event)" required>
                <option value="" disabled>Elige tu especialidad</option>
                @for (s of specialties; track s) { <option [value]="s">{{ s }}</option> }
              </select></label>
          }
          <label class="field"><span class="field-label">{{ bach() ? 'Curso de la especialidad' : 'Paralelo' }}</span>
            <select class="select" name="par" [(ngModel)]="p.paralelo" required [disabled]="!paralelos().length">
              <option value="" disabled>{{ !p.course ? 'Primero elige el curso' : bach() && !p.specialty ? 'Primero elige la especialidad' : 'Elige' }}</option>
              @for (x of paralelos(); track x) { <option [value]="x">{{ x }}</option> }
            </select></label>
          @if (pErr()) { <p class="alert alert-error wide" role="alert"><span class="material-symbols-outlined" aria-hidden="true">error</span>{{ pErr() }}</p> }
          <div class="form-actions wide">
            <button type="submit" class="btn btn-primary" [disabled]="busy()">
              {{ busy() ? 'Guardando…' : hasProfile() ? 'Guardar cambios' : 'Guardar y continuar' }}
              @if (!hasProfile()) { <span class="material-symbols-outlined" aria-hidden="true">arrow_forward</span> }
            </button>
          </div>
        </form>
        }
      </section>
    } @else {
      <section class="section" id="panel-rep" role="tabpanel" aria-labelledby="tab-rep">
        <header><h2>Datos del representante</h2><span class="end muted">Aparece en tus solicitudes y en el comprobante</span></header>
        @if (locks().representative && primary(); as rp) {
          <div class="body ro">
            <dl class="kv">
              <dt>Nombres</dt><dd>{{ r.firstNames }}</dd><dt>Apellidos</dt><dd>{{ r.lastNames }}</dd>
              <dt>{{ docLabel(rp.docType) }}</dt><dd class="tnum">{{ rp.cedula }}</dd><dt>Correo personal</dt><dd>{{ rp.email || '—' }}</dd>
              <dt>Celular</dt><dd class="tnum">{{ rp.phone }}</dd>
            </dl>
            <p class="alert alert-info wide" role="status"><span class="material-symbols-outlined" aria-hidden="true">lock</span>
            <span>Estos datos ya están registrados y no se pueden cambiar desde tu cuenta. Si necesitas corregirlos, acércate al <strong>Departamento de Sistemas</strong> para que habiliten la edición.</span></p>
          </div>
        } @else {
        @if (primary()) {
          <p class="alert alert-warning unlock-note" role="status"><span class="material-symbols-outlined" aria-hidden="true">lock_open</span>
            <span>El Departamento de Sistemas habilitó la corrección del representante. Al guardar, quedará bloqueado de nuevo.</span></p>
        }
        <form class="body form-grid" (submit)="$event.preventDefault(); saveRep()" novalidate>
          @if (primary() && !replacing()) {
            <p class="wide note">Representante registrado: <strong>{{ primary()!.names }}</strong>. Puedes corregir sus datos; para registrar a otra persona usa «Cambiar de representante».</p>
          }
          <label class="field"><span class="field-label">Nombres</span>
            <input class="input" name="rfn" [ngModel]="r.firstNames" (ngModelChange)="r.firstNames = onlyLetters($event)" (blur)="r.firstNames = title(r.firstNames)" maxlength="60" required /></label>
          <label class="field"><span class="field-label">Apellidos</span>
            <input class="input" name="rln" [ngModel]="r.lastNames" (ngModelChange)="r.lastNames = onlyLetters($event)" (blur)="r.lastNames = title(r.lastNames)" maxlength="60" required
                   aria-describedby="rln-hint" /><span class="field-hint" id="rln-hint">Sus dos apellidos.</span></label>
          <fieldset class="field doctype" [disabled]="!!primary() && !replacing()"><legend class="field-label">Documento del representante</legend>
            <label><input type="radio" name="rdt" value="cedula" [ngModel]="r.docType" (ngModelChange)="r.docType = $event; r.cedula = ''" /> Cédula</label>
            <label><input type="radio" name="rdt" value="pasaporte" [ngModel]="r.docType" (ngModelChange)="r.docType = $event; r.cedula = ''" /> Pasaporte (extranjeros)</label>
          </fieldset>
          <label class="field"><span class="field-label">{{ r.docType === 'pasaporte' ? 'Número de pasaporte' : 'Número de cédula' }}</span>
            @if (r.docType === 'pasaporte') {
              <input class="input tnum" name="rced" [ngModel]="r.cedula" (ngModelChange)="r.cedula = passport($event)" maxlength="20" required autocapitalize="characters"
                     [disabled]="!!primary() && !replacing()" [class.invalid]="r.cedula.length >= 5 && !idOk(r.cedula, 'pasaporte')" />
              <span class="field-hint">Letras y números, tal como aparece en el pasaporte.</span>
            } @else {
              <input class="input tnum" name="rced" [ngModel]="r.cedula" (ngModelChange)="r.cedula = digits($event)" inputmode="numeric" maxlength="10" required
                     [disabled]="!!primary() && !replacing()" [class.invalid]="r.cedula.length === 10 && !ced(r.cedula)" />
              @if (r.cedula.length === 10 && !ced(r.cedula)) { <span class="field-error">Revisa la cédula: no es válida.</span> }
            }</label>
          <label class="field"><span class="field-label">Correo personal</span>
            <input class="input" type="email" name="rmail" [(ngModel)]="r.email" autocomplete="off" required placeholder="nombre@gmail.com"
                   aria-describedby="rmail-hint" /><span class="field-hint" id="rmail-hint">El correo que usa el representante (Gmail, Hotmail, Outlook…).</span></label>
          <label class="field"><span class="field-label">Celular</span>
            <input class="input tnum" name="rphone" [ngModel]="r.phone" (ngModelChange)="r.phone = digits($event)" inputmode="tel" maxlength="10" placeholder="09xxxxxxxx" required /></label>
          @if (rErr()) { <p class="alert alert-error wide" role="alert"><span class="material-symbols-outlined" aria-hidden="true">error</span>{{ rErr() }}</p> }
          @if (rNote()) { <p class="alert alert-info wide" role="status"><span class="material-symbols-outlined" aria-hidden="true">info</span>{{ rNote() }}</p> }
          <div class="form-actions wide">
            @if (primary() && !replacing()) {
              <button type="button" class="btn btn-text" (click)="startReplace()">Cambiar de representante</button>
            } @else if (replacing()) {
              <button type="button" class="btn btn-text" (click)="cancelReplace()">Cancelar</button>
            }
            <button type="submit" class="btn btn-primary" [disabled]="busy()">
              {{ busy() ? 'Guardando…' : primary() && !replacing() ? 'Guardar cambios' : 'Guardar representante' }}</button>
          </div>
        </form>
        }
      </section>
    }

    @if (hasPrimary() && !loading()) {
      <div class="alert alert-success" role="status"><span class="material-symbols-outlined" aria-hidden="true">check_circle</span>
        <span>Todo listo. Ya puedes enviar solicitudes.</span>
        <span class="alert-actions"><button type="button" class="btn btn-gold btn-sm" (click)="go()">Nueva solicitud</button></span></div>
    }
    }
  `,
  styles: `
    .confirm .lead { margin: 0; font: var(--body-lg, var(--body-md)); }
    .confirm .two { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 12px; }
    .confirm .card { border: 1px solid var(--outline-variant); border-radius: 12px; padding: 14px; background: var(--surface-container-lowest); }
    .confirm .card h3 { font: var(--title-md); margin: 0 0 8px; display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
    .repbox { border: 1px solid var(--outline-variant); border-radius: 12px; padding: 14px; display: grid; gap: 10px; }
    .repbox h3 { margin: 0; font: var(--title-md); } .repbox p { margin: 0; }
    .repbox .pick { align-items: start; }
    .confirm .card { max-width: 520px; }
    .confirm .pick { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; }
    .warn-big { display: flex; gap: 12px; align-items: flex-start; padding: 16px 18px; border-radius: 12px; background: #fff3cd; border: 2px solid #e0a100; color: #4a3500; font: var(--body-md); }
    .warn-big .material-symbols-outlined { font-size: 28px; color: #b07d00; }
    .spread { justify-content: space-between; }
    .btn-lg { padding: 12px 22px; font-size: 1rem; }
    .stack { display: grid; gap: 16px; }
    .sure { width: min(520px, calc(100vw - 32px)); text-align: center; padding: 28px 24px; }
    .sure h2 { font: var(--headline-sm, var(--title-lg)); margin: 10px 0 8px; }
    .sure .sure-icon { width: 64px; height: 64px; border-radius: 50%; margin: 0 auto; display: grid; place-items: center; background: #fff3cd; color: #b07d00; }
    .sure .sure-icon .material-symbols-outlined { font-size: 40px; }
    .sure .dialog-actions { justify-content: center; margin-top: 16px; }
    .missing { display: grid; justify-items: center; gap: 8px; text-align: center; padding: 40px 16px; }
    .missing .material-symbols-outlined { font-size: 44px; color: var(--outline); }
    .missing h2 { margin: 0; }
    .doctype { border: 0; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px 18px; align-items: center; }
    .doctype legend { width: 100%; margin-bottom: 4px; }
    .doctype label { display: inline-flex; gap: 6px; align-items: center; font: var(--body-md); cursor: pointer; }
    .doctype input { accent-color: var(--primary-container); width: 16px; height: 16px; }
    .steps button { display: inline-flex; align-items: center; gap: 8px; }
    .steps button:disabled { opacity: 0.55; cursor: not-allowed; }
    .num { width: 22px; height: 22px; border-radius: 50%; display: grid; place-items: center; background: var(--surface-container-highest); font: var(--label-sm); }
    [aria-selected='true'] .num { background: var(--primary); color: #fff; }
    .num.done { background: #1b7a43; color: #fff; }
    .wide { grid-column: 1 / -1; }
    .note { color: var(--on-surface-variant); }
    .ro { display: grid; gap: 16px; }
    .unlock-note { margin: 14px 18px 0; }
  `,
})
export class ProfilePage {
  private readonly api = inject(MeApi);
  readonly session = inject(SessionService);
  private readonly confirm = inject(ConfirmService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  readonly courses = COURSE_CODES;
  readonly courseLabels = COURSE_LABELS_LONG;
  readonly specialties = SPECIALTY_NAMES;
  readonly ced = validateEcuadorianDni;
  readonly onlyLetters = onlyLetters;
  readonly title = toTitleCase;
  readonly tab = signal<Tab>('estudiante');
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly email = signal('');
  readonly reps = signal<Rep[]>([]);
  readonly hasProfile = signal(false);
  readonly locked = signal(false);
  readonly replacing = signal(false);
  readonly locks = signal<Locks>({ student: false, representative: false });
  readonly pErr = signal<string | null>(null);
  readonly rErr = signal<string | null>(null);
  readonly rNote = signal<string | null>(null);
  /** Curso y especialidad como señales: de ellos dependen los paralelos disponibles. */
  private readonly courseSig = signal('');
  private readonly specialtySig = signal('');
  readonly bach = computed(() => isBach(this.courseSig()));
  readonly paralelos = computed(() => paralelosFor(this.courseSig(), this.specialtySig()));
  readonly primary = computed(() => this.reps().find((x) => x.isPrimary) ?? null);
  readonly hasPrimary = computed(() => this.hasProfile() && !!this.primary());
  p: { firstNames: string; lastNames: string; cedula: string; docType: DocType; course: string; specialty: string; paralelo: string } =
    { firstNames: '', lastNames: '', cedula: '', docType: 'cedula', course: '', specialty: '', paralelo: '' };
  r: { firstNames: string; lastNames: string; cedula: string; docType: DocType; email: string; phone: string } =
    { firstNames: '', lastNames: '', cedula: '', docType: 'cedula', email: '', phone: '' };
  readonly passport = normalizePassport;
  readonly idOk = validateIdentity;
  docLabel(t?: string | null) { return t === 'pasaporte' ? 'Pasaporte' : 'Número de cédula'; }

  readonly roster = signal<RosterData | null>(null);
  /** Representante legal escrito por el estudiante (se compara en el servidor con la base de la institución). */
  rc: { docType: DocType; cedula: string; email: string; phone: string } = { docType: 'cedula', cedula: '', email: '', phone: '' };
  readonly manualAllowed = signal(true);
  readonly cErr = signal<string | null>(null);
  readonly sureOpen = signal(false);
  private readonly sureDlg = viewChild<ElementRef<HTMLDialogElement>>('confirmDlg');

  constructor() { void this.load(); }

  confirmRoster() {
    this.cErr.set(null);
    if (!this.p.course) { this.cErr.set('Elige tu curso.'); return; }
    if (this.bach() && !this.p.specialty) { this.cErr.set('Elige tu especialidad.'); return; }
    if (!this.p.paralelo) { this.cErr.set(this.bach() ? 'Elige el curso de tu especialidad.' : 'Elige tu paralelo.'); return; }
    if (this.roster()?.hasRepresentative) {
      const r = this.rc;
      // Solo forma: la cédula se compara en el servidor con la registrada (algunas oficiales no pasan el dígito verificador).
      if (r.docType === 'cedula' ? !/^\d{10}$/.test(r.cedula) : !validateIdentity(r.cedula, r.docType)) {
        this.cErr.set(r.docType === 'pasaporte' ? 'Revisa el pasaporte del representante.' : 'La cédula del representante debe tener 10 dígitos.'); return; }
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(r.email.trim())) { this.cErr.set('Revisa el correo del representante.'); return; }
      const nd = r.phone.replace(/\D/g, '').length;
      if (nd < 7 || nd > 15) { this.cErr.set('Escribe el teléfono del representante (entre 7 y 15 dígitos).'); return; }
    }
    this.sureOpen.set(true);
    queueMicrotask(() => this.sureDlg()?.nativeElement.showModal());
  }
  closeSure() { this.sureDlg()?.nativeElement.close(); }
  async doConfirm(phoneAck = false) {
    if (this.busy()) return; // evita el doble envío (doble toque en celulares)
    this.busy.set(true);
    try {
      const rep = this.roster()?.hasRepresentative
        ? { repDocType: this.rc.docType, repCedula: this.rc.cedula, repEmail: this.rc.email.trim(), repPhone: this.rc.phone.trim(),
            ...(phoneAck ? { repPhoneAck: true } : {}) } : {};
      await this.api.confirmProfile({ course: this.p.course, paralelo: this.p.paralelo, specialty: this.bach() ? this.p.specialty : null, ...rep });
      this.closeSure();
      this.toast.ok('Datos confirmados. Ya puedes enviar tus solicitudes.');
      this.roster.set(null);
      this.loading.set(true);
      await this.load();
      if (this.hasPrimary()) void this.router.navigate(['/estudiante']);
    } catch (e) {
      this.closeSure();
      if ((e as { error?: { code?: string } })?.error?.code === 'PROFILE_EXISTS') {
        // Ya estaban guardados (otra pestaña o un intento anterior): se muestran en lugar de quedarse en el error.
        this.roster.set(null); this.loading.set(true); await this.load(); return;
      }
      if ((e as { error?: { code?: string } })?.error?.code === 'REP_PHONE_DIFFERENT') {
        // El teléfono no es ninguno de los registrados: se avisa y el estudiante decide si continúa con ese número.
        this.busy.set(false);
        const ok = await this.confirm.ask({ title: 'El teléfono no coincide', tone: 'primary', confirmLabel: 'Continuar con este número',
          risk: `El teléfono ${this.rc.phone.trim()} no corresponde con el registrado en la institución. Si es correcto (por ejemplo, un número nuevo de tu representante), puedes continuar; si no, cancela y corrígelo.` });
        if (ok !== null) await this.doConfirm(true);
        return;
      }
      this.cErr.set(apiMessage(e, 'No se pudieron confirmar tus datos.'));
    }
    finally { this.busy.set(false); }
  }
  wrongData() {
    void this.confirm.ask({ title: 'Mis datos no son correctos', confirmLabel: 'Entendido', tone: 'primary',
      risk: 'No confirmes tus datos. Acércate a secretaría con tu documento para que los corrijan en la base de la institución y vuelve a ingresar después.' });
  }

  digits(v: string) { return (v ?? '').replace(/\D/g, '').slice(0, 10); }
  /** Números nacionales o del exterior: dígitos, espacios y un + inicial. */
  phoneChars(v: string) { return (v ?? '').replace(/[^\d+ ]/g, '').replace(/(?!^)\+/g, '').slice(0, 20); }

  setCourse(c: string) {
    this.p.course = c;
    this.courseSig.set(c);
    if (!isBach(c)) { this.p.specialty = ''; this.specialtySig.set(''); }
    if (!this.paralelos().includes(this.p.paralelo)) this.p.paralelo = '';
  }

  setSpecialty(s: string) {
    this.p.specialty = s;
    this.specialtySig.set(s);
    if (!this.paralelos().includes(this.p.paralelo)) this.p.paralelo = '';
  }

  private fillRep(rep: Rep | null) {
    const sp = split(rep?.names);
    this.r = rep
      ? { firstNames: rep.firstNames ?? sp.first, lastNames: rep.lastNames ?? sp.last, cedula: rep.cedula, docType: (rep.docType ?? 'cedula') as DocType,
          email: rep.email ?? '', phone: rep.phone ?? '' }
      : { firstNames: '', lastNames: '', cedula: '', docType: 'cedula' as DocType, email: '', phone: '' };
  }

  async load() {
    try {
      const x = await this.api.profile();
      this.email.set(x.email);
      this.roster.set(x.roster ?? null);
      this.manualAllowed.set(x.manualAllowed !== false);
      this.reps.set(x.representatives);
      this.locks.set(x.locks);
      if (x.profile) {
        const pr = x.profile;
        const sp = split(pr.names);
        this.hasProfile.set(true);
        this.p = { firstNames: pr.firstNames ?? sp.first, lastNames: pr.lastNames ?? sp.last, cedula: pr.cedula ?? '',
          docType: (pr.docType ?? 'cedula') as DocType, course: pr.course ?? '',
          specialty: pr.specialty ?? '', paralelo: pr.paralelo ?? '' };
        this.courseSig.set(this.p.course);
        this.specialtySig.set(this.p.specialty);
        if (!this.paralelos().includes(this.p.paralelo)) this.p.paralelo = '';
      }
      this.fillRep(this.primary());
      if (x.profile && !this.primary()) this.tab.set('representante');
      const reqs = await this.api.requests().catch(() => ({ data: [] }));
      this.locked.set(reqs.data.length > 0);
      this.session.markProfileCompleted(this.hasPrimary());
    } catch (e) { this.toast.error(apiMessage(e, 'No pudimos cargar tus datos.')); }
    finally { this.loading.set(false); }
  }

  async saveProfile() {
    this.pErr.set(null);
    const p = this.p;
    if (!p.firstNames.trim() || p.lastNames.trim().split(/\s+/).length < 2) { this.pErr.set('Escribe tus nombres y tus dos apellidos.'); return; }
    if (!validateIdentity(p.cedula, p.docType)) {
      this.pErr.set(p.docType === 'pasaporte' ? 'Revisa el pasaporte: de 5 a 20 letras o números.' : 'Revisa la cédula: no es válida.'); return;
    }
    if (!p.course) { this.pErr.set('Elige tu curso.'); return; }
    if (this.bach() && !p.specialty) { this.pErr.set('Elige tu especialidad.'); return; }
    if (!p.paralelo) { this.pErr.set(this.bach() ? 'Elige el curso de tu especialidad.' : 'Elige tu paralelo.'); return; }
    if (!(await this.confirmFinal('tus datos'))) return;
    this.busy.set(true);
    try {
      const body: Record<string, unknown> = { firstNames: toTitleCase(p.firstNames.trim()), lastNames: toTitleCase(p.lastNames.trim()),
        cedula: p.cedula, docType: p.docType, course: p.course, paralelo: p.paralelo };
      if (this.bach()) body['specialty'] = p.specialty;
      const x = await this.api.saveProfile(body);
      this.locks.set(x.locks);
      const first = !this.hasProfile();
      this.hasProfile.set(true);
      this.reps.set(x.representatives);
      const u = this.session.user();
      if (u) this.session.user.set({ ...u, name: x.profile.names, profileCompleted: x.profile.completed });
      this.toast.ok('Datos guardados');
      if (first || !this.primary()) this.tab.set('representante');
    } catch (e) { this.pErr.set(apiMessage(e, 'No pudimos guardar tus datos.')); }
    finally { this.busy.set(false); }
  }

  startReplace() { this.replacing.set(true); this.rErr.set(null); this.rNote.set(null); this.fillRep(null); }
  cancelReplace() { this.replacing.set(false); this.rErr.set(null); this.fillRep(this.primary()); }

  async saveRep() {
    this.rErr.set(null);
    this.rNote.set(null);
    const r = this.r;
    if (!r.firstNames.trim() || r.lastNames.trim().split(/\s+/).length < 2) { this.rErr.set('Escribe los nombres y los dos apellidos del representante.'); return; }
    if (!validateIdentity(r.cedula, r.docType)) {
      this.rErr.set(r.docType === 'pasaporte' ? 'Revisa el pasaporte del representante: de 5 a 20 letras o números.' : 'Revisa la cédula del representante.'); return;
    }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(r.email.trim())) { this.rErr.set('Revisa el correo del representante: no es válido.'); return; }
    if (!PHONE.test(r.phone)) { this.rErr.set('El celular debe empezar con 0 y tener 9 o 10 dígitos.'); return; }
    const names = { firstNames: toTitleCase(r.firstNames.trim()), lastNames: toTitleCase(r.lastNames.trim()) };
    if (!(await this.confirmFinal('los datos del representante'))) return;
    this.busy.set(true);
    try {
      const current = this.primary();
      if (current && !this.replacing()) {
        const x = await this.api.updateRep(current.linkId, { ...names, email: r.email.trim(), phone: r.phone });
        this.reps.set(x.representatives);
        this.locks.set(x.locks);
        if (x.note) this.rNote.set(x.note);
        else this.toast.ok('Representante actualizado');
      } else {
        // Primero se quita al anterior (la ventana de edición sigue abierta) y luego se registra al nuevo, que la cierra.
        if (current) await this.api.removeRep(current.linkId);
        const x = await this.api.addRep({ ...names, cedula: r.cedula, docType: r.docType, email: r.email.trim(), phone: r.phone, isPrimary: true });
        this.reps.set(x.representatives);
        this.locks.set(x.locks);
        this.session.markProfileCompleted(x.completed);
        this.replacing.set(false);
        this.toast.ok('Representante guardado');
      }
      this.fillRep(this.primary());
      this.session.markProfileCompleted(this.hasPrimary());
    } catch (e) { this.rErr.set(apiMessage(e, 'No pudimos guardar al representante.')); }
    finally { this.busy.set(false); }
  }

  /** Aviso antes de guardar: después no se podrá corregir sin el Departamento de Sistemas. */
  private async confirmFinal(what: string): Promise<boolean> {
    const extra = what === 'los datos del representante' && this.replacing() && this.primary()
      ? ` ${this.primary()!.names} dejará de aparecer en tus nuevas solicitudes; las ya enviadas no cambian.` : '';
    const ok = await this.confirm.ask({ title: `Revisa ${what}`, confirmLabel: 'Sí, guardar', tone: 'primary',
      risk: `Después de guardar no podrás cambiarlos desde tu cuenta. Si luego necesitas corregirlos, tendrás que acercarte al Departamento de Sistemas.${extra}` });
    return ok !== null;
  }

  go() { void this.router.navigate(['/solicitud']); }
}
