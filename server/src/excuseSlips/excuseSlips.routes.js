// Excuse slip endpoints, mounted at /api. All doctor-only.
//
//   POST /visits/:id/excuse-slips          issue { startsOn, endsOn }
//   POST /excuse-slips/:id/end-early       shorten { endsOn }
//   POST /excuse-slips/:id/revoke          withdraw { reason }

import { Router } from 'express';
import { z } from 'zod';
import { staffOnly } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { idParam } from '../lib/params.js';
import { isRealDate } from '../lib/clinicTime.js';
import { endSlipEarly, issueSlip, revokeSlip } from './excuseSlips.service.js';

export const excuseSlipsRouter = Router();

const date = (label) => z.string({ message: `${label} is required.` }).refine(isRealDate, `${label} must be a real date as YYYY-MM-DD.`);

const issueSchema = z
  .object({ startsOn: date('Start date'), endsOn: date('End date') })
  .refine((v) => v.endsOn >= v.startsOn, { path: ['endsOn'], message: 'The end date cannot be before the start date.' });

excuseSlipsRouter.post('/visits/:id/excuse-slips', ...staffOnly('doctor'), validateBody(issueSchema), async (req, res) => {
  res.status(201).json({ data: { slip: await issueSlip(idParam(req.params.id, 'Visit'), req.body, req.staff, req.ip) } });
});

excuseSlipsRouter.post(
  '/excuse-slips/:id/end-early',
  ...staffOnly('doctor'),
  validateBody(z.object({ endsOn: date('End date') })),
  async (req, res) => {
    res.json({ data: { slip: await endSlipEarly(idParam(req.params.id, 'Excuse slip'), req.body.endsOn, req.staff, req.ip) } });
  }
);

excuseSlipsRouter.post(
  '/excuse-slips/:id/revoke',
  ...staffOnly('doctor'),
  validateBody(
    z.object({
      reason: z
        .string({ message: 'Give a reason.' })
        .transform((v) => v.trim())
        .refine((v) => v.length >= 3 && v.length <= 255, 'Reason must be 3 to 255 characters.'),
    })
  ),
  async (req, res) => {
    res.json({ data: { slip: await revokeSlip(idParam(req.params.id, 'Excuse slip'), req.body.reason, req.staff, req.ip) } });
  }
);
