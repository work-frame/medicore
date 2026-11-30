// Patient endpoints, mounted at /api/patients.
//
//   POST /         register a patient            receptionist, admin
//   GET  /search   search by identifier or name  any active staff member
//   GET  /:id      the patient's record          any staff (diagnoses: nurse, doctor)
//   PUT  /:id/digitization   set digitization status   nurse, doctor
//   POST /:id/reissue-password   new portal password (creates the account if missing)   receptionist, admin
//   GET  /:id/registration-progress                 fresher steps, done or pending   any staff
//   POST /:id/registration-progress/:stepId         mark a step done                  receptionist, nurse, doctor, admin
//   POST /:id/registration-progress/:stepId/undo    unmark it, with a reason          receptionist, nurse, doctor, admin
//
// Identifiers are stored upper-case and trimmed, so "mcu/23/csc/1043 " and
// "MCU/23/CSC/1043" are the same student.

import { Router } from 'express';
import { z } from 'zod';
import { AppError } from '../errors.js';
import { CLINICAL_ROLES, staffOnly } from '../middleware/auth.js';
import { idParam } from '../lib/params.js';
import { validateBody } from '../middleware/validate.js';
import {
  getPatientRecord, issuePortalPassword, registerPatient, searchPatients, setDigitizationStatus,
} from './patients.service.js';
import { completeStep, getRegistrationProgress, undoStep } from '../registration/registration.service.js';

export const patientsRouter = Router();

const IDENTIFIER = /^[A-Z0-9/-]{3,30}$/;
const NAME = /^\p{L}[\p{L}' .-]*$/u;

const identifier = (label) =>
  z
    .string()
    .transform((v) => v.trim().replace(/\s+/g, '').toUpperCase())
    .refine((v) => v === '' || IDENTIFIER.test(v), `${label}: 3 to 30 letters, digits, / or -.`)
    .transform((v) => v || null);

const name = (label, required) => {
  const base = z.string().transform((v) => v.trim().replace(/\s+/g, ' '));
  return base
    .refine((v) => (required ? v.length > 0 : true), `${label} is required.`)
    .refine((v) => v.length <= 100, `${label} must be 100 characters or fewer.`)
    .refine((v) => v === '' || NAME.test(v), `${label} may contain letters, spaces, hyphens and apostrophes only.`)
    .transform((v) => v || null);
};

const dateOfBirth = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date of birth must be YYYY-MM-DD.')
  .refine((v) => {
    const d = new Date(`${v}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
  }, 'Date of birth is not a real date.')
  .refine((v) => v >= '1900-01-01' && v <= new Date().toISOString().slice(0, 10), 'Date of birth must be in the past.');

const registerSchema = z
  .object({
    // Explicit on purpose: staff must choose, so a card holder never silently gets a new number.
    registrationPath: z.enum(['existing_card', 'new'], { message: 'Choose "existing_card" or "new".' }),
    clinicNumber: identifier('Clinic number').optional().default(''),
    patientType: z.enum(['student', 'staff'], { message: 'Patient type must be student or staff.' }),
    matricNumber: identifier('Matric number').optional().default(''),
    staffNumber: identifier('Staff number').optional().default(''),
    surname: name('Surname', true),
    firstName: name('First name', true),
    otherNames: name('Other names', false).optional().default(''),
    sex: z.enum(['male', 'female'], { message: 'Sex must be male or female.' }),
    dateOfBirth,
    phone: z
      .string()
      .transform((v) => v.replace(/[\s-]/g, ''))
      .refine((v) => v === '' || /^\+?\d{7,15}$/.test(v), 'Phone must be 7 to 15 digits, optionally starting with +.')
      .transform((v) => v || null)
      .optional()
      .default(''),
  })
  .superRefine((v, ctx) => {
    const issue = (path, message) => ctx.addIssue({ code: 'custom', path: [path], message });
    if (v.registrationPath === 'existing_card' && !v.clinicNumber) {
      issue('clinicNumber', 'Enter the clinic number printed on the card.');
    }
    if (v.registrationPath === 'new' && v.clinicNumber) {
      issue('clinicNumber', 'Leave the clinic number empty for a new patient. MediCore generates it.');
    }
    if (v.patientType === 'student' && v.staffNumber) issue('staffNumber', 'Students do not have a staff number.');
    if (v.patientType === 'staff' && !v.staffNumber) issue('staffNumber', 'Staff patients need a staff number.');
    if (v.patientType === 'staff' && v.matricNumber) issue('matricNumber', 'Staff patients do not have a matric number.');
  })
  // optional().default('') leaves '' when a field was omitted; store those as NULL.
  .transform((v) => ({
    ...v,
    clinicNumber: v.clinicNumber || null,
    matricNumber: v.matricNumber || null,
    staffNumber: v.staffNumber || null,
    otherNames: v.otherNames || null,
    phone: v.phone || null,
  }));

patientsRouter.post('/', ...staffOnly('receptionist', 'admin'), validateBody(registerSchema), async (req, res) => {
  const result = await registerPatient(req.body, req.staff, req.ip);
  // The temporary password is in this response only. Tell browsers and proxies not to keep it.
  res.set('Cache-Control', 'no-store');
  res.status(201).json({ data: result });
});

const searchSchema = z.object({
  q: z
    .string({ message: 'Enter something to search for.' })
    .transform((v) => v.trim().replace(/\s+/g, ' '))
    .refine((v) => v.length >= 2 && v.length <= 100, 'Search must be 2 to 100 characters.'),
  page: z.coerce.number().int().min(1).max(1000).optional().default(1),
  pageSize: z.coerce.number().int().min(1).max(50).optional().default(20),
});

patientsRouter.get('/search', ...staffOnly(), async (req, res) => {
  const parsed = searchSchema.safeParse(req.query);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message }));
    throw new AppError(400, 'VALIDATION_ERROR', 'Some fields are missing or invalid.', details);
  }
  const { q, page, pageSize } = parsed.data;
  res.json({ data: await searchPatients(q, page, pageSize, req.staff, req.ip) });
});

// Registered after /search, so "search" is never mistaken for an id.
patientsRouter.get('/:id', ...staffOnly(), async (req, res) => {
  res.json({ data: await getPatientRecord(idParam(req.params.id, 'Patient'), req.staff, req.ip, CLINICAL_ROLES) });
});

const digitizationSchema = z.object({
  status: z.enum(['not_digitized', 'partial', 'complete'], {
    message: 'Status must be not_digitized, partial or complete.',
  }),
});

patientsRouter.put(
  '/:id/digitization',
  ...staffOnly(...CLINICAL_ROLES),
  validateBody(digitizationSchema),
  async (req, res) => {
    const patient = await setDigitizationStatus(idParam(req.params.id, 'Patient'), req.body.status, req.staff, req.ip);
    res.json({ data: { patient } });
  }
);

patientsRouter.post('/:id/reissue-password', ...staffOnly('receptionist', 'admin'), async (req, res) => {
  const result = await issuePortalPassword(idParam(req.params.id, 'Patient'), req.staff, req.ip);
  res.set('Cache-Control', 'no-store'); // the temporary password is in this response only
  res.status(result.created ? 201 : 200).json({ data: result });
});

// ------------------------------------------------------------------ fresher registration steps

// Pharmacists have no part in clinic registration.
const REGISTRATION_ROLES = ['receptionist', 'nurse', 'doctor', 'admin'];

patientsRouter.get('/:id/registration-progress', ...staffOnly(), async (req, res) => {
  res.json({ data: await getRegistrationProgress(idParam(req.params.id, 'Patient')) });
});

patientsRouter.post('/:id/registration-progress/:stepId', ...staffOnly(...REGISTRATION_ROLES), async (req, res) => {
  const data = await completeStep(idParam(req.params.id, 'Patient'), idParam(req.params.stepId, 'Registration step'), req.staff, req.ip);
  res.json({ data });
});

const undoSchema = z.object({
  reason: z
    .string()
    .transform((v) => v.trim())
    .pipe(z.string().min(3, 'Give a reason of at least 3 characters.').max(255, 'Reason: at most 255 characters.')),
});

patientsRouter.post(
  '/:id/registration-progress/:stepId/undo',
  ...staffOnly(...REGISTRATION_ROLES),
  validateBody(undoSchema),
  async (req, res) => {
    const data = await undoStep(
      idParam(req.params.id, 'Patient'),
      idParam(req.params.stepId, 'Registration step'),
      req.body.reason,
      req.staff,
      req.ip
    );
    res.json({ data });
  }
);
