// Staff account management, mounted at /api/staff. Admin only (FR-AUTH-04).
//
//   GET  /                          list all staff accounts
//   POST /                          create { staffNumber, surname, firstName, role }
//   PUT  /:id/role                  change role { role }
//   POST /:id/deactivate            deactivate { reason }   ends their sessions at once
//   POST /:id/reissue-password      new temporary password, shown once

import { Router } from 'express';
import { z } from 'zod';
import { staffOnly } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { idParam } from '../lib/params.js';
import { changeRole, createStaff, deactivate, listStaff, reissuePassword } from './staff.service.js';

export const staffRouter = Router();
staffRouter.use(...staffOnly('admin'));

const ROLES = ['admin', 'receptionist', 'nurse', 'doctor', 'pharmacist'];
const role = z.enum(ROLES, { message: `Role must be one of: ${ROLES.join(', ')}.` });
const NAME = /^\p{L}[\p{L}' .-]*$/u;
const name = (label) =>
  z
    .string({ message: `${label} is required.` })
    .transform((v) => v.trim().replace(/\s+/g, ' '))
    .refine((v) => v.length > 0 && v.length <= 100, `${label} is required (max 100 characters).`)
    .refine((v) => NAME.test(v), `${label} may contain letters, spaces, hyphens and apostrophes only.`);

const createSchema = z.object({
  staffNumber: z
    .string({ message: 'Staff number is required.' })
    .transform((v) => v.trim().toUpperCase())
    .refine((v) => /^[A-Z0-9/-]{2,30}$/.test(v), 'Staff number: 2 to 30 letters, digits, / or -.'),
  surname: name('Surname'),
  firstName: name('First name'),
  role,
});

staffRouter.get('/', async (req, res) => {
  res.json({ data: { staff: await listStaff() } });
});

staffRouter.post('/', validateBody(createSchema), async (req, res) => {
  res.set('Cache-Control', 'no-store'); // the temporary password is in this response
  res.status(201).json({ data: await createStaff(req.body, req.staff, req.ip) });
});

staffRouter.put('/:id/role', validateBody(z.object({ role })), async (req, res) => {
  res.json({ data: { staff: await changeRole(idParam(req.params.id, 'Staff member'), req.body.role, req.staff, req.ip) } });
});

staffRouter.post(
  '/:id/deactivate',
  validateBody(
    z.object({
      reason: z
        .string({ message: 'Give a reason.' })
        .transform((v) => v.trim())
        .refine((v) => v.length >= 3 && v.length <= 255, 'Reason must be 3 to 255 characters.'),
    })
  ),
  async (req, res) => {
    res.json({ data: { staff: await deactivate(idParam(req.params.id, 'Staff member'), req.body.reason, req.staff, req.ip) } });
  }
);

staffRouter.post('/:id/reissue-password', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ data: await reissuePassword(idParam(req.params.id, 'Staff member'), req.staff, req.ip) });
});
