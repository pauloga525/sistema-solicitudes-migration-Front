import { AbstractControl, ValidationErrors, ValidatorFn } from '@angular/forms';

/** Filtra todo excepto letras (incluye acentos/ñ) y espacios. */
export function onlyLetters(value: string): string {
  return value.replace(/[^a-zA-ZáéíóúüñÁÉÍÓÚÜÑ\s]/g, '');
}

/** Normaliza a "Cada Palabra Con Mayúscula Inicial". */
export function toTitleCase(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .split(' ')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

/** Exige al menos un nombre y dos apellidos (≥3 palabras de ≥2 caracteres). */
export function validateFullName(value: string): boolean {
  return value.trim().split(/\s+/).filter((w) => w.length >= 2).length >= 3;
}

/** Algoritmo módulo 10 del Registro Civil ecuatoriano. */
export function validateEcuadorianDni(dni: string): boolean {
  if (!/^\d{10}$/.test(dni)) return false;
  const province = parseInt(dni.substring(0, 2), 10);
  // 01–24: provincias; 30: ecuatorianos registrados en el exterior (Registro Civil).
  if (!((province >= 1 && province <= 24) || province === 30)) return false;
  if (parseInt(dni[2], 10) >= 6) return false;
  const coefficients = [2, 1, 2, 1, 2, 1, 2, 1, 2];
  let sum = 0;
  for (let i = 0; i < 9; i++) {
    let val = parseInt(dni[i], 10) * coefficients[i];
    if (val >= 10) val -= 9;
    sum += val;
  }
  const check = sum % 10 === 0 ? 0 : 10 - (sum % 10);
  return check === parseInt(dni[9], 10);
}

export const fullNameValidator: ValidatorFn = (c: AbstractControl): ValidationErrors | null =>
  validateFullName(String(c.value ?? '')) ? null : { fullName: true };

export const ecuadorianDniValidator: ValidatorFn = (c: AbstractControl): ValidationErrors | null =>
  validateEcuadorianDni(String(c.value ?? '')) ? null : { dni: true };

export const nonEmptyArrayValidator: ValidatorFn = (c: AbstractControl): ValidationErrors | null =>
  Array.isArray(c.value) && c.value.length > 0 ? null : { required: true };

/** Tipo de documento de estudiantes y representantes. */
export type DocType = 'cedula' | 'pasaporte';
export const DOC_LABELS: Record<DocType, string> = { cedula: 'Cédula', pasaporte: 'Pasaporte' };

/** Pasaporte: mayúsculas, sin espacios ni guiones. */
export function normalizePassport(v: string): string { return (v ?? '').replace(/[\s-]/g, '').toUpperCase(); }

/** 5 a 20 letras y números; exactamente 10 dígitos se trata como cédula (igual que el servidor). */
export function validatePassport(v: string): boolean {
  const n = normalizePassport(v);
  return /^[A-Z0-9]{5,20}$/.test(n) && !/^\d{10}$/.test(n);
}

export function validateIdentity(v: string, type: DocType): boolean {
  return type === 'pasaporte' ? validatePassport(v) : validateEcuadorianDni(v);
}

/** Cédula válida o pasaporte (datos que vienen del perfil del estudiante). */
export function validateAnyIdentity(v: string): boolean { return validateEcuadorianDni(v) || validatePassport(v); }
export const anyIdentityValidator: ValidatorFn = (c: AbstractControl): ValidationErrors | null =>
  validateAnyIdentity(String(c.value ?? '')) ? null : { dni: true };
