import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { SessionService } from '../../../core/auth/session.service';
import { apiMessage } from '../../../core/utils/errors';
import { ConfirmService } from '../../../shared/ui/confirm.service';
import { fmtDateTime } from '../../../shared/ui/format';
import { SkeletonRows } from '../../../shared/ui/states';
import { ToastService } from '../../../shared/ui/toast.service';
import { MailStatus, SaApi } from '../sa-api.service';

@Component({
  selector: 'app-sa-settings',
  imports: [FormsModule, RouterLink, SkeletonRows],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page-head"><div><h1>Configuración</h1><p class="lede">Cada cambio queda registrado en la auditoría con tu nombre.</p></div></div>
    @if (s(); as x) {
      <div class="split">
        <section class="section" [class.on]="x.maintenance.enabled">
          <header><h2>Modo mantenimiento</h2>
            <span class="end">@if (x.maintenance.enabled) { <span class="tag warn">Activo</span> } @else { <span class="tag ok">Sistema abierto</span> }</span></header>
          <div class="body stack">
            <p>Mientras esté activo, los estudiantes no pueden ingresar ni registrarse y ven el mensaje de abajo. Administradores y super administradores siguen trabajando.</p>
            @if (x.maintenance.enabled) {
              <p class="muted">Activado el {{ dt(x.maintenance.enabledAt) }}@if (x.maintenance.enabledByName) { por {{ x.maintenance.enabledByName }} }.</p>
            }
            <label class="field"><span class="field-label">Mensaje para los estudiantes</span>
              <textarea class="textarea" rows="2" maxlength="300" [(ngModel)]="msg" placeholder="Ej.: Estamos actualizando el sistema. Volvemos a las 18:00."></textarea></label>
            <div class="form-actions">
              @if (x.maintenance.enabled) {
                <button type="button" class="btn btn-success" (click)="setMaint(false)" [disabled]="busy()">Desactivar mantenimiento</button>
              } @else {
                <button type="button" class="btn btn-danger" (click)="setMaint(true)" [disabled]="busy()">Activar mantenimiento</button>
              }
            </div>
          </div>
        </section>
        <section class="section"><header><h2>Parámetros generales</h2></header>
          <form class="body stack" (submit)="$event.preventDefault(); saveParams()">
            <dl class="kv">
              <dt>Periodo de envío</dt><dd>@if (x.activePeriod; as p) { {{ p.trimestre }} · {{ p.aporte }} } @else { Sin fechas definidas }
                <a routerLink="/superadmin/plazos" class="small">Cambiar fechas</a></dd>
              <dt>Correo institucional</dt><dd>&#64;{{ x.emailDomain }}</dd>
              <dt>Zona horaria</dt><dd>{{ x.timezone }}</dd>
              <dt>Límites</dt><dd><a routerLink="/superadmin/plazos">Plazos y límites</a></dd>
            </dl>
            <label class="field"><span class="field-label">Plazo de atención por defecto (días)</span>
              <input class="input" type="number" min="1" max="90" name="due" [(ngModel)]="p.dueDaysDefault" placeholder="Sin plazo automático" />
              <span class="field-hint">Se asigna a cada solicitud nueva. Vacío: sin plazo.</span></label>
            <h3>Retención automática</h3>
            <div class="row">
              <label class="field"><span class="field-label">Auditoría de cuentas (días)</span><input class="input" type="number" min="180" max="3650" name="ua" [(ngModel)]="p.userAuditRetentionDays" /></label>
              <label class="field"><span class="field-label">Errores (días)</span><input class="input" type="number" min="30" max="730" name="er" [(ngModel)]="p.errorRetentionDays" /></label>
            </div>
            <p class="field-hint">Intentos de ingreso: {{ x.retention.rateLimitRetentionHours }} h. Los eventos de solicitudes no se borran nunca.</p>
            <div class="form-actions"><button type="submit" class="btn btn-primary" [disabled]="busy()">Guardar parámetros</button></div>
          </form>
        </section>
      </div>

      <section class="section mail" aria-labelledby="h-mail">
        <header><span class="material-symbols-outlined hicon" aria-hidden="true">mail</span><h2 id="h-mail">Correo saliente</h2>
          @if (mail(); as m) { <span class="end"><span class="tag" [class]="'tag ' + (m.config.enabled ? 'ok' : 'warn')">{{ m.config.enabled ? 'Configurado' : 'Sin configurar' }}</span></span> }</header>
        <div class="body stack">
          @if (mail(); as m) {
            <dl class="kv">
              <dt>Servidor</dt><dd>{{ m.config.host || '—' }}@if (m.config.host) { : {{ m.config.port }} ({{ m.config.mode }}) }</dd>
              <dt>Cuenta</dt><dd>{{ m.config.user || '—' }} · clave {{ m.config.passwordSet ? 'cargada' : 'no cargada' }}</dd>
              <dt>Remitente</dt><dd>@if (m.config.from) { {{ m.config.fromName }} &lt;{{ m.config.from }}&gt; } @else { — }</dd>
              @if (m.config.replyTo) { <dt>Responder a</dt><dd>{{ m.config.replyTo }}</dd> }
              <dt>Correos</dt><dd>{{ m.counts['enviado'] ?? 0 }} enviados · {{ m.counts['fallido'] ?? 0 }} fallidos · {{ m.counts['sin_configurar'] ?? 0 }} sin enviar (antes de configurar)@if (m.counts['descartado']) { · {{ m.counts['descartado'] }} descartados }</dd>
            </dl>
            @if (m.queue; as q) {
              <div class="queue">
                <h3>Cola de envío</h3>
                <div class="meter" role="img" [attr.aria-label]="q.sentToday + ' de ' + q.dailyLimit + ' correos enviados hoy'">
                  <span [style.width.%]="q.dailyLimit ? (100 * q.sentToday / q.dailyLimit) : 0"></span></div>
                <p class="tnum"><b>{{ q.sentToday }}</b> de {{ q.dailyLimit }} enviados hoy · <b>{{ q.pending }}</b> en cola
                  @if (q.pending) { · se envía uno cada {{ q.interval }} s@if (q.daysToFinish > 1) {; con el tope diario terminará en unos {{ q.daysToFinish }} días } }</p>
                @if (q.pausedUntil) {
                  <p class="alert alert-info"><span class="material-symbols-outlined" aria-hidden="true">schedule</span>
                    <span>{{ q.pauseReason }} Reanuda: {{ dt(q.pausedUntil) }}.</span></p>
                }
                @if (q.byKind.length) {
                  <table class="dtable"><thead><tr><th>Tipo</th><th class="num">En cola</th><th class="num">Fallidos</th></tr></thead><tbody>
                    @for (k of kinds(q.byKind); track k.kind) { <tr><td>{{ k.label }}</td><td class="num tnum">{{ k.pend }}</td><td class="num tnum">{{ k.fail }}</td></tr> }
                  </tbody></table>
                }
                @if (q.errors.length) {
                  <details><summary>Causas de los fallidos</summary><ul class="errs">
                    @for (e of q.errors; track $index) { <li><b class="tnum">{{ e.n }}</b> · {{ e.hint || e.error || 'Sin detalle' }}@if (e.code) { <small class="muted"> (código {{ e.code }})</small> }</li> }
                  </ul></details>
                }
              </div>
            }
            <p class="field-hint">Estos datos salen del archivo .env del backend (MAIL_SMTP_*). Para cambiarlos, edita ese archivo y reinicia el backend.</p>
            <form class="test" (submit)="$event.preventDefault(); sendTest()">
              <label class="field grow"><span class="field-label">Enviar un correo de prueba a</span>
                <input class="input" type="email" name="to" [(ngModel)]="testTo" placeholder="tu.correo@uets.edu.ec" /></label>
              <button type="submit" class="btn btn-primary" [disabled]="busy() || !testTo">{{ busy() ? 'Enviando…' : 'Enviar prueba' }}</button>
            </form>
            @if (testResult(); as t) {
              @if (t.ok) { <p class="alert alert-success"><span class="material-symbols-outlined" aria-hidden="true">check_circle</span>Correo enviado. Revisa la bandeja de entrada (y spam) de {{ testTo }}.</p> }
              @else { <p class="alert alert-error" role="alert"><span class="material-symbols-outlined" aria-hidden="true">error</span><span><strong>No se pudo enviar.</strong> {{ t.hint }} <small class="muted">({{ t.error }})</small></span></p> }
            }
            @if ((m.counts['fallido'] ?? 0) + (m.counts['sin_configurar'] ?? 0) > 0 && m.config.enabled) {
              <div><button type="button" class="btn btn-outline btn-sm" [disabled]="busy()" (click)="retry()">
                <span class="material-symbols-outlined" aria-hidden="true">refresh</span>Volver a poner en cola los {{ (m.counts['fallido'] ?? 0) + (m.counts['sin_configurar'] ?? 0) }} correos no enviados</button></div>
              <p class="field-hint">Se envían de a uno y respetando el tope diario de Google; primero los de estudiantes y representantes, al final los avisos a docentes.</p>
            }
            @if (teacherBacklog(m) > 0) {
              <div><button type="button" class="btn btn-text btn-sm" [disabled]="busy()" (click)="discardTeachers()">
                <span class="material-symbols-outlined" aria-hidden="true">block</span>Descartar avisos a docentes de hace más de 2 días</button></div>
            }
          } @else { <app-skeleton-rows [rows]="3" [cols]="2" /> }
        </div>
      </section>
    } @else { <app-skeleton-rows [rows]="6" [cols]="2" /> }
  `,
  styles: `
    .stack { display: grid; gap: 12px; } .row { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
    .section.on { border-color: #e0a100; box-shadow: 0 0 0 1px #e0a100 inset; }
    .mail { margin-top: 16px; } .hicon { color: var(--on-surface-variant); font-size: 20px; }
    .section header .end { margin-left: auto; }
    .test { display: flex; gap: 10px; align-items: flex-end; flex-wrap: wrap; } .test .grow { flex: 1 1 260px; }
    .queue { display: grid; gap: 8px; } .queue p { margin: 0; }
    .meter { height: 8px; border-radius: 4px; background: var(--surface-container-high, #e7e7ec); overflow: hidden; }
    .meter span { display: block; height: 100%; background: var(--primary); max-width: 100%; }
    .errs { margin: 6px 0 0; padding-left: 18px; display: grid; gap: 4px; }
    h3 { font: var(--title-md); margin-top: 4px; } .small { margin-left: 8px; font: var(--label-md); }
  `,
})
export class SettingsPage {
  private readonly api = inject(SaApi);
  private readonly confirm = inject(ConfirmService);
  private readonly toast = inject(ToastService);
  private readonly session = inject(SessionService);
  readonly s = signal<any>(null);
  readonly busy = signal(false);
  readonly dt = fmtDateTime;
  msg = '';
  p: { dueDaysDefault: number | null; userAuditRetentionDays: number; errorRetentionDays: number } = { dueDaysDefault: null, userAuditRetentionDays: 730, errorRetentionDays: 180 };

  readonly mail = signal<MailStatus | null>(null);
  readonly testResult = signal<{ ok: boolean; error?: string; hint?: string } | null>(null);
  testTo = '';

  constructor() { void this.load(); void this.loadMail(); }
  async loadMail() { try { this.mail.set(await this.api.mailStatus()); } catch { /* sin permiso o sin red: la sección queda vacía */ } }
  async sendTest() {
    this.busy.set(true); this.testResult.set(null);
    try { this.testResult.set(await this.api.mailTest(this.testTo.trim())); void this.loadMail(); }
    catch (e) { this.toast.error(apiMessage(e)); } finally { this.busy.set(false); }
  }
  async retry() {
    this.busy.set(true);
    try {
      const r = await this.api.mailRetry();
      this.toast.ok(`${r.retried} correos enviados de nuevo a la cola`);
      setTimeout(() => void this.loadMail(), 4000);
    } catch (e) { this.toast.error(apiMessage(e)); } finally { this.busy.set(false); }
  }
  kinds(rows: { kind: string; label: string; status: string; n: number }[]) {
    const m = new Map<string, { kind: string; label: string; pend: number; fail: number }>();
    for (const r of rows) {
      const k = m.get(r.kind) ?? { kind: r.kind, label: r.label, pend: 0, fail: 0 };
      if (r.status === 'fallido') k.fail += r.n; else k.pend += r.n;
      m.set(r.kind, k);
    }
    return [...m.values()];
  }
  teacherBacklog(m: MailStatus) { return (m.queue?.byKind ?? []).filter((k) => k.kind === 'nueva').reduce((a, k) => a + k.n, 0); }
  async discardTeachers() {
    const ok = await this.confirm.ask({ title: 'Descartar avisos antiguos a docentes', confirmLabel: 'Descartar', tone: 'primary',
      risk: 'Los avisos de "nueva solicitud" a docentes con más de 2 días sin salir no se enviarán (no se borran; quedan como descartados). Los docentes ya ven esas solicitudes en su panel. Los correos a estudiantes y representantes no se tocan.' });
    if (ok === null) return;
    this.busy.set(true);
    try { const r = await this.api.mailDiscardTeacherNotices(2); this.toast.ok(`${r.discarded} avisos a docentes descartados`); await this.loadMail(); }
    catch (e) { this.toast.error(apiMessage(e)); } finally { this.busy.set(false); }
  }
  private apply(x: any) {
    this.s.set(x);
    this.msg = x.maintenance.message ?? '';
    this.p = { dueDaysDefault: x.dueDaysDefault ?? null, userAuditRetentionDays: x.retention.userAuditRetentionDays, errorRetentionDays: x.retention.errorRetentionDays };
    this.session.maintenance.set({ enabled: x.maintenance.enabled, message: x.maintenance.message });
  }
  async load() { try { this.apply(await this.api.settings()); } catch (e) { this.toast.error(apiMessage(e)); } }

  async setMaint(on: boolean) {
    if (on) {
      const r = await this.confirm.ask({ title: 'Activar mantenimiento', confirmLabel: 'Activar',
        risk: 'Los estudiantes con sesión abierta pierden el acceso de inmediato y nadie podrá registrarse ni enviar solicitudes hasta que lo desactives.' });
      if (r === null) return;
    }
    this.busy.set(true);
    try { this.apply(await this.api.maintenance(on, this.msg.trim() || null)); this.toast.ok(on ? 'Mantenimiento activado' : 'Sistema abierto otra vez'); }
    catch (e) { this.toast.error(apiMessage(e)); } finally { this.busy.set(false); }
  }

  async saveParams() {
    this.busy.set(true);
    try {
      const due = this.p.dueDaysDefault ? Number(this.p.dueDaysDefault) : null;
      this.apply(await this.api.params({ dueDaysDefault: due, userAuditRetentionDays: Number(this.p.userAuditRetentionDays), errorRetentionDays: Number(this.p.errorRetentionDays) }));
      this.toast.ok('Parámetros guardados');
    } catch (e) { this.toast.error(apiMessage(e)); } finally { this.busy.set(false); }
  }
}
