// Staff dashboard (FR-DASH-01), mounted at /api/dashboard.
//
//   GET /   counts for today, any active staff member
//
// Counts only: no names, identifiers or clinical details, so every staff role may see
// all of them. One aggregate query: the database counts, nothing is loaded into
// JavaScript to be counted. "Today" means today in Lagos, not UTC.

import { Router } from 'express';
import { pool } from '../db/pool.js';
import { staffOnly } from '../middleware/auth.js';
import { clinicDayRangeUtc, clinicToday } from '../lib/clinicTime.js';

export const dashboardRouter = Router();

export async function dashboardCounts(date = clinicToday()) {
  const [start, end] = clinicDayRangeUtc(date);
  const [[row]] = await pool.query(
    `SELECT
       (SELECT COUNT(*) FROM visits WHERE checked_in_at >= ? AND checked_in_at < ?)           AS todays_visits,
       (SELECT COUNT(*) FROM visits WHERE status = 'open')                                     AS open_visits,
       (SELECT COUNT(*) FROM visits v WHERE v.status = 'open'
          AND NOT EXISTS (SELECT 1 FROM consultations c WHERE c.visit_id = v.id))             AS pending_consultations,
       (SELECT COUNT(*) FROM prescriptions WHERE status = 'active')                            AS active_treatments,
       (SELECT COUNT(*) FROM medication_doses
          WHERE status = 'scheduled' AND scheduled_at >= ? AND scheduled_at < ?)               AS doses_due_today,
       (SELECT COUNT(*) FROM appointments
          WHERE status = 'scheduled' AND scheduled_at >= ? AND scheduled_at < ?)               AS todays_appointments`,
    [start, end, start, end, start, end]
  );
  return {
    date,
    todaysVisits: Number(row.todays_visits),
    openVisits: Number(row.open_visits),
    pendingConsultations: Number(row.pending_consultations),
    activeTreatments: Number(row.active_treatments),
    dosesDueToday: Number(row.doses_due_today),
    todaysAppointments: Number(row.todays_appointments),
  };
}

dashboardRouter.get('/', ...staffOnly(), async (req, res) => {
  res.json({ data: await dashboardCounts() });
});
