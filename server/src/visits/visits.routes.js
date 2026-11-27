// Visit endpoints, mounted at /api/visits.
//
//   POST /                          check a patient in              receptionist, admin
//   GET  /?status=&date=&patientId= visit queue / day list          any staff
//   GET  /:id                       one visit (clinical parts for nurse, doctor only)
//   POST /:id/vitals                record a measurement set        nurse, doctor
//   PUT  /:id/consultation          create or update consultation   doctor
//   POST /:id/complete              finish the visit                doctor
//   POST /:id/cancel                end it without a consultation   receptionist, nurse, doctor

import { Router } from 'express';
import { z } from 'zod';
import { AppError } from '../errors.js';
import { staffOnly } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { idParam } from '../lib/params.js';
import { clinicToday } from '../lib/clinicTime.js';
import {
  cancelVisit, completeVisit, getVisit, listVisits, openVisit, recordVitals, saveConsultation,
} from './visits.service.js';

export const visitsRouter = Router();

// ------------------------------------------------------------------ check in, queue

visitsRouter.post(
  '/',
  ...staffOnly('receptionist', 'admin'),
  validateBody(z.object({ patientId: z.coerce.number().int().positive('Choose a patient.') })),
  async (req, res) => {
    res.status(201).json({ data: { visit: await openVisit(req.body.patientId, req.staff, req.ip) } });
  }
);

const listSchema = z.object({
  status: z.enum(['open', 'completed', 'cancelled']).optional(),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD.')
    .or(z.literal('today').transform(() => clinicToday()))
    .optional(),
  patientId: z.coerce.number().int().positive().optional(),
});

visitsRouter.get('/', ...staffOnly(), async (req, res) => {
  const parsed = listSchema.safeParse(req.query);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Some fields are missing or invalid.',
      parsed.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message })));
  }
  // Neither status nor date given: the waiting list, i.e. every open visit.
  const { status, date, patientId } = parsed.data;
  const filters = status || date ? { status, date, patientId } : { status: 'open', patientId };
  res.json({ data: await listVisits(filters) });
});

visitsRouter.get('/:id', ...staffOnly(), async (req, res) => {
  res.json({ data: await getVisit(idParam(req.params.id, 'Visit'), req.staff, req.ip) });
});

// ------------------------------------------------------------------ vitals

// Same limits as the database CHECK constraints (migration 005), so staff get a clear
// message instead of a database error. They catch typing slips; they are not clinical ranges.
const reading = (min, max, label, integer) => {
  let n = z.number({ message: `${label} must be a number.` }).min(min, `${label}: ${min} to ${max}.`).max(max, `${label}: ${min} to ${max}.`);
  if (integer) n = n.int(`${label} must be a whole number.`);
  return n.nullable().optional().default(null);
};

const vitalsSchema = z
  .object({
    temperatureC: reading(30, 45, 'Temperature (°C)', false),
    systolicBp: reading(50, 260, 'Systolic BP', true),
    diastolicBp: reading(30, 160, 'Diastolic BP', true),
    pulseBpm: reading(20, 250, 'Pulse', true),
    weightKg: reading(1, 300, 'Weight (kg)', false),
  })
  .superRefine((v, ctx) => {
    if (Object.values(v).every((x) => x === null)) {
      ctx.addIssue({ code: 'custom', path: [], message: 'Enter at least one reading.' });
    }
    if ((v.systolicBp === null) !== (v.diastolicBp === null)) {
      ctx.addIssue({ code: 'custom', path: ['diastolicBp'], message: 'Enter both blood pressure numbers, or neither.' });
    } else if (v.systolicBp !== null && v.systolicBp <= v.diastolicBp) {
      ctx.addIssue({ code: 'custom', path: ['systolicBp'], message: 'Systolic must be higher than diastolic.' });
    }
  })
  .transform((v) => ({
    ...v,
    temperatureC: v.temperatureC === null ? null : Math.round(v.temperatureC * 10) / 10,
    weightKg: v.weightKg === null ? null : Math.round(v.weightKg * 10) / 10,
  }));

visitsRouter.post('/:id/vitals', ...staffOnly('nurse', 'doctor'), validateBody(vitalsSchema), async (req, res) => {
  const vitals = await recordVitals(idParam(req.params.id, 'Visit'), req.body, req.staff, req.ip);
  res.status(201).json({ data: { vitals } });
});

// ------------------------------------------------------------------ consultation

const text = (label, max, required) =>
  z
    .string()
    .transform((v) => v.trim())
    .refine((v) => !required || v.length > 0, `${label} is required.`)
    .refine((v) => v.length <= max, `${label} must be ${max} characters or fewer.`)
    .transform((v) => v || null);

const consultationSchema = z.object({
  presentingComplaint: text('Presenting complaint', 2000, true),
  findings: text('Findings', 5000, false).optional().default(null),
  diagnosis: text('Diagnosis', 2000, false).optional().default(null),
  treatmentPlan: text('Treatment plan', 5000, false).optional().default(null),
});

visitsRouter.put('/:id/consultation', ...staffOnly('doctor'), validateBody(consultationSchema), async (req, res) => {
  const result = await saveConsultation(idParam(req.params.id, 'Visit'), req.body, req.staff, req.ip);
  res.status(result.created ? 201 : 200).json({ data: { consultation: result.consultation } });
});

// ------------------------------------------------------------------ close

visitsRouter.post('/:id/complete', ...staffOnly('doctor'), async (req, res) => {
  res.json({ data: { visit: await completeVisit(idParam(req.params.id, 'Visit'), req.staff, req.ip) } });
});

const cancelSchema = z.object({
  reason: z
    .string({ message: 'Give a reason for cancelling.' })
    .transform((v) => v.trim())
    .refine((v) => v.length >= 3 && v.length <= 255, 'Reason must be 3 to 255 characters.'),
});

visitsRouter.post(
  '/:id/cancel',
  ...staffOnly('receptionist', 'nurse', 'doctor'),
  validateBody(cancelSchema),
  async (req, res) => {
    res.json({ data: { visit: await cancelVisit(idParam(req.params.id, 'Visit'), req.body.reason, req.staff, req.ip) } });
  }
);
