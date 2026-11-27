// Prescription and dose endpoints, mounted at /api.
//
//   POST /visits/:id/prescriptions        prescribe                         doctor
//   GET  /prescriptions?status=active     pharmacy queue with progress      pharmacist, doctor, nurse
//   GET  /prescriptions/:id               one prescription with its doses   pharmacist, doctor, nurse
//   POST /prescriptions/:id/discontinue   stop early, with a reason         doctor
//   POST /prescriptions/:id/complete      course finished                   pharmacist
//   POST /prescriptions/:id/doses         schedule dose times               pharmacist
//   GET  /doses?date=today&status=...     doses for one Lagos day           pharmacist
//   POST /doses/:id/given | /missed       record the outcome                pharmacist
//   PUT  /doses/:id                       move a dose to another time       pharmacist

import { Router } from 'express';
import { z } from 'zod';
import { AppError } from '../errors.js';
import { staffOnly } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { idParam } from '../lib/params.js';
import { clinicToday, isRealDate, parseClinicDateTime } from '../lib/clinicTime.js';
import {
  complete, discontinue, dosesForDay, getPrescription, listPrescriptions, prescribe, rescheduleDose, resolveDose,
  scheduleDoses,
} from './prescriptions.service.js';

export const prescriptionsRouter = Router();

const PRESCRIPTION_READERS = ['pharmacist', 'doctor', 'nurse'];

function parseQuery(schema, query) {
  const parsed = schema.safeParse(query);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Some fields are missing or invalid.',
      parsed.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message })));
  }
  return parsed.data;
}

const shortText = (label, max, required) =>
  z
    .string({ message: `${label} is required.` })
    .transform((v) => v.trim().replace(/\s+/g, ' '))
    .refine((v) => !required || v.length > 0, `${label} is required.`)
    .refine((v) => v.length <= max, `${label} must be ${max} characters or fewer.`)
    .transform((v) => v || null);

// ------------------------------------------------------------------ prescribe

const prescribeSchema = z
  .object({
    drugName: shortText('Drug name', 150, true),
    dose: shortText('Dose', 50, true),
    frequencyType: z.enum(['scheduled', 'as_needed'], { message: 'Frequency must be scheduled or as_needed.' }),
    timesPerDay: z.number().int().min(1, 'Times per day: 1 to 6.').max(6, 'Times per day: 1 to 6.').nullable().optional().default(null),
    durationDays: z.number({ message: 'Duration in days is required.' }).int().min(1, 'Duration: 1 to 90 days.').max(90, 'Duration: 1 to 90 days.'),
    instructions: shortText('Instructions', 255, false).optional().default(null),
  })
  .superRefine((v, ctx) => {
    if (v.frequencyType === 'scheduled' && v.timesPerDay === null) {
      ctx.addIssue({ code: 'custom', path: ['timesPerDay'], message: 'How many times a day?' });
    }
    if (v.frequencyType === 'as_needed' && v.timesPerDay !== null) {
      ctx.addIssue({ code: 'custom', path: ['timesPerDay'], message: 'As-needed drugs have no fixed times per day.' });
    }
  });

prescriptionsRouter.post('/visits/:id/prescriptions', ...staffOnly('doctor'), validateBody(prescribeSchema), async (req, res) => {
  const prescription = await prescribe(idParam(req.params.id, 'Visit'), req.body, req.staff, req.ip);
  res.status(201).json({ data: { prescription } });
});

// ------------------------------------------------------------------ read

prescriptionsRouter.get('/prescriptions', ...staffOnly(...PRESCRIPTION_READERS), async (req, res) => {
  const { status } = parseQuery(
    z.object({ status: z.enum(['active', 'completed', 'discontinued']).optional().default('active') }),
    req.query
  );
  res.json({ data: { prescriptions: await listPrescriptions(status) } });
});

prescriptionsRouter.get('/prescriptions/:id', ...staffOnly(...PRESCRIPTION_READERS), async (req, res) => {
  res.json({ data: await getPrescription(idParam(req.params.id, 'Prescription')) });
});

// ------------------------------------------------------------------ end a course

const reasonSchema = z.object({
  reason: z
    .string({ message: 'Give a reason.' })
    .transform((v) => v.trim())
    .refine((v) => v.length >= 3 && v.length <= 255, 'Reason must be 3 to 255 characters.'),
});

prescriptionsRouter.post('/prescriptions/:id/discontinue', ...staffOnly('doctor'), validateBody(reasonSchema), async (req, res) => {
  res.json({ data: await discontinue(idParam(req.params.id, 'Prescription'), req.body.reason, req.staff, req.ip) });
});

prescriptionsRouter.post('/prescriptions/:id/complete', ...staffOnly('pharmacist'), async (req, res) => {
  res.json({ data: { prescription: await complete(idParam(req.params.id, 'Prescription'), req.staff, req.ip) } });
});

// ------------------------------------------------------------------ doses

const doseTime = z.string().transform((v, ctx) => {
  const d = parseClinicDateTime(v);
  if (!d) {
    ctx.addIssue({ code: 'custom', message: 'Use Lagos time in the form 2026-12-01T08:00, with no timezone or seconds.' });
    return z.NEVER;
  }
  const now = Date.now();
  if (d.getTime() < now - 24 * 3600 * 1000 || d.getTime() > now + 120 * 24 * 3600 * 1000) {
    ctx.addIssue({ code: 'custom', message: 'Dose times must be between yesterday and 120 days from now.' });
    return z.NEVER;
  }
  return d;
});

const scheduleSchema = z.object({
  times: z
    .array(doseTime, { message: 'Send a list of dose times.' })
    .min(1, 'Add at least one dose time.')
    .max(540, 'Too many dose times.')
    .refine((times) => new Set(times.map((t) => t.getTime())).size === times.length, 'The same time appears twice.'),
});

prescriptionsRouter.post('/prescriptions/:id/doses', ...staffOnly('pharmacist'), validateBody(scheduleSchema), async (req, res) => {
  res.status(201).json({ data: await scheduleDoses(idParam(req.params.id, 'Prescription'), req.body.times, req.staff, req.ip) });
});

prescriptionsRouter.get('/doses', ...staffOnly('pharmacist'), async (req, res) => {
  const { date, status } = parseQuery(
    z.object({
      date: z
        .string()
        .optional()
        .default('today')
        .transform((v) => (v === 'today' ? clinicToday() : v))
        .refine(isRealDate, 'Date must be YYYY-MM-DD or "today".'),
      status: z.enum(['scheduled', 'given', 'missed', 'cancelled']).optional().default('scheduled'),
    }),
    req.query
  );
  res.json({ data: { date, doses: await dosesForDay(date, status) } });
});

for (const outcome of ['given', 'missed']) {
  prescriptionsRouter.post(`/doses/:id/${outcome}`, ...staffOnly('pharmacist'), async (req, res) => {
    res.json({ data: { dose: await resolveDose(idParam(req.params.id, 'Dose'), outcome, req.staff, req.ip) } });
  });
}

prescriptionsRouter.put(
  '/doses/:id',
  ...staffOnly('pharmacist'),
  validateBody(z.object({ scheduledAt: doseTime })),
  async (req, res) => {
    res.json({ data: { dose: await rescheduleDose(idParam(req.params.id, 'Dose'), req.body.scheduledAt, req.staff, req.ip) } });
  }
);
