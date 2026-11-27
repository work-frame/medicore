// Patient portal, mounted at /api/patient/me. Read-only: only GET routes exist, so
// any attempt to change data here gets 404.
//
//   GET /                        identity
//   GET /medications             drugs, dose times, progress (FR-MED-04)
//   GET /excuse-slips            approved slip fields only (FR-EXC-02)
//   GET /appointments            upcoming and past (FR-APT-01, Priority 2)
//   GET /registration-progress   steps done and pending (FR-REG-02, Priority 2)
//
// There is no patient id anywhere in these routes. Every query is filtered by
// req.patient.id, which requirePatient takes from the session.
// Never returned here: diagnoses, findings, treatment plans, vitals, discontinuation
// reasons (they can name symptoms), or anything about another patient.

import { Router } from 'express';
import { pool } from '../db/pool.js';
import { patientOnly } from '../middleware/auth.js';
import { clinicToday, toIso } from '../lib/clinicTime.js';
import { doseView, progressOf } from '../prescriptions/prescriptions.service.js';

export const portalRouter = Router();
portalRouter.use(...patientOnly());

const dateText = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v);

portalRouter.get('/', (req, res) => {
  const p = req.patient;
  res.json({
    data: {
      patient: {
        clinicNumber: p.clinicNumber,
        matricNumber: p.matricNumber,
        surname: p.surname,
        firstName: p.firstName,
        otherNames: p.otherNames,
        hasPhoto: p.hasPhoto,
      },
    },
  });
});

portalRouter.get('/medications', async (req, res) => {
  const [rows] = await pool.query(
    `SELECT pr.id, pr.drug_name, pr.dose, pr.frequency_type, pr.times_per_day, pr.duration_days,
            pr.instructions, pr.status, pr.ended_at, pr.created_at
     FROM prescriptions pr
     JOIN consultations c ON c.id = pr.consultation_id
     JOIN visits v ON v.id = c.visit_id
     WHERE v.patient_id = ?
     ORDER BY (pr.status = 'active') DESC, pr.created_at DESC, pr.id DESC
     LIMIT 100`,
    [req.patient.id]
  );
  const medications = [];
  for (const r of rows) {
    const [doseRows] = await pool.query(
      'SELECT * FROM medication_doses WHERE prescription_id = ? ORDER BY scheduled_at, id',
      [r.id]
    );
    const doses = doseRows.map(doseView).map(({ scheduledAt, status }) => ({ scheduledAt, status }));
    medications.push({
      drugName: r.drug_name,
      dose: r.dose,
      frequencyType: r.frequency_type,
      timesPerDay: r.times_per_day,
      durationDays: r.duration_days,
      instructions: r.instructions,
      status: r.status,
      prescribedAt: toIso(r.created_at),
      endedAt: toIso(r.ended_at),
      doses,
      progress: progressOf(doses),
    });
  }
  res.json({ data: { medications } });
});

// Only the fields FR-EXC-02 approves. Revoked slips are never shown to the patient.
portalRouter.get('/excuse-slips', async (req, res) => {
  const [rows] = await pool.query(
    `SELECT s.reference_code, s.starts_on, s.ends_on, s.created_at, d.surname AS doctor_surname,
            d.first_name AS doctor_first_name
     FROM excuse_slips s
     JOIN consultations c ON c.id = s.consultation_id
     JOIN visits v ON v.id = c.visit_id
     JOIN staff_users d ON d.id = s.issued_by
     WHERE v.patient_id = ? AND s.revoked_at IS NULL
     ORDER BY s.starts_on DESC, s.id DESC
     LIMIT 100`,
    [req.patient.id]
  );
  const today = clinicToday();
  const p = req.patient;
  res.json({
    data: {
      slips: rows.map((r) => {
        const startsOn = dateText(r.starts_on);
        const endsOn = dateText(r.ends_on);
        return {
          referenceCode: r.reference_code,
          patientName: [p.firstName, p.otherNames, p.surname].filter(Boolean).join(' '),
          matricNumber: p.matricNumber,
          clinicNumber: p.clinicNumber,
          hasPhoto: p.hasPhoto,
          startsOn,
          endsOn,
          status: today < startsOn ? 'upcoming' : today > endsOn ? 'ended' : 'current',
          issuedBy: `Dr. ${r.doctor_first_name} ${r.doctor_surname}`,
          issuedAt: toIso(r.created_at),
        };
      }),
    },
  });
});

portalRouter.get('/appointments', async (req, res) => {
  const [rows] = await pool.query(
    `SELECT a.scheduled_at, a.purpose, a.status, d.surname AS doctor_surname, d.first_name AS doctor_first_name
     FROM appointments a JOIN staff_users d ON d.id = a.doctor_id
     WHERE a.patient_id = ?
     ORDER BY a.scheduled_at DESC LIMIT 100`,
    [req.patient.id]
  );
  res.json({
    data: {
      appointments: rows.map((r) => ({
        scheduledAt: toIso(r.scheduled_at),
        purpose: r.purpose,
        status: r.status,
        doctor: `Dr. ${r.doctor_first_name} ${r.doctor_surname}`,
      })),
    },
  });
});

// Progress counts only active steps, so a step the admin deactivated never blocks completion.
portalRouter.get('/registration-progress', async (req, res) => {
  const [steps] = await pool.query(
    `SELECT s.name, s.description, s.sort_order, pr.completed_at
     FROM registration_steps s
     LEFT JOIN patient_registration_progress pr ON pr.step_id = s.id AND pr.patient_id = ?
     WHERE s.is_active = TRUE
     ORDER BY s.sort_order, s.id`,
    [req.patient.id]
  );
  const done = steps.filter((s) => s.completed_at).length;
  res.json({
    data: {
      completed: done,
      total: steps.length,
      steps: steps.map((s) => ({
        name: s.name,
        description: s.description,
        done: Boolean(s.completed_at),
        completedAt: toIso(s.completed_at),
      })),
    },
  });
});
