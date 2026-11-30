# MediCore API Specification

**Status:** Frozen for the MVP demo (27 November 2026, final backend freeze). Changing a path, field name or response shape after this date requires updating this document, the frontend and the tests in the same commit.
**Base URL:** `/api` (development: `http://127.0.0.1:4000/api`)
**Tests:** 138 integration tests against a separate MySQL test database, `medicore_test`, rebuilt from the migrations before every run (`npm test`)

---

## 1. Conventions

### Requests

- JSON bodies, `Content-Type: application/json`, max 100 KB.
- **Every request that changes data** (`POST`, `PUT`) must carry an `Origin` header listed in `APP_ORIGINS`. Browsers do this automatically. Anything else gets `403 ORIGIN_REJECTED`.
- Authentication is a session cookie (`medicore.sid`, or `__Host-medicore.sid` over HTTPS). It is `httpOnly`, so the frontend never reads it. Send requests with `credentials: 'include'`.
- Unknown body fields are ignored. Text fields are trimmed.
- Identifiers (clinic, matric, staff numbers) are stored upper-case; any case is accepted.
- Dates are `YYYY-MM-DD`. Dose times sent by staff are **Lagos local time** `YYYY-MM-DDTHH:mm`, nothing else. Times returned by the API are UTC ISO strings (`2026-12-01T07:00:00.000Z`); the frontend displays them in Lagos time.

### Responses

Success:

```json
{ "data": { ... } }
```

Error:

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Some fields are missing or invalid.", "details": [ { "field": "dateOfBirth", "message": "Date of birth must be in the past." } ] } }
```

`message` is written for the person using the screen and can be shown as-is. `code` is for program logic. `details` appears on validation errors and on `409` duplicates.

### Status codes

| Code | Meaning | Frontend action |
|---|---|---|
| 200 / 201 | Success / created | |
| 400 | Invalid input (`VALIDATION_ERROR`, `WRONG_PASSWORD`, `SAME_PASSWORD`, `WEAK_PASSWORD`) | Show field messages |
| 401 | Not logged in, or session ended (`NOT_AUTHENTICATED`, `SESSION_ENDED`, `INVALID_CREDENTIALS`, `TEMP_PASSWORD_EXPIRED`) | Go to login |
| 403 | Logged in but not allowed (`FORBIDDEN`, `PASSWORD_CHANGE_REQUIRED`, `ORIGIN_REJECTED`) | `PASSWORD_CHANGE_REQUIRED` → change-password screen; otherwise show message |
| 404 | Not found, including malformed ids | Show "not found" |
| 409 | Conflicts with current state (duplicates, closed visits, used-up doses) | Show message; for duplicates, offer `details.existing…` record |
| 429 | Too many failed logins (`TOO_MANY_ATTEMPTS`) | Show message |
| 500 | Unexpected (`INTERNAL_ERROR`); details only in server logs | Show generic error |

### Roles

`admin`, `receptionist`, `nurse`, `doctor`, `pharmacist` (staff) and patients. Every staff route also refuses a user who still has a temporary password (`403 PASSWORD_CHANGE_REQUIRED`), except change-password, me and logout.

---

## 2. Health

| Method | Path | Who | Response `data` |
|---|---|---|---|
| GET | `/health` | Anyone | `{ status: "ok" }` or `503 { status: "unavailable" }` |

## 3. Staff authentication `/auth/staff`

| Method | Path | Body | Response `data` |
|---|---|---|---|
| POST | `/login` | `{ staffNumber, password }` | `{ staff, mustChangePassword }` |
| POST | `/change-password` | `{ currentPassword, newPassword }` (min 8, must not contain staff number) | `{ message }` |
| GET | `/me` | | `{ staff, mustChangePassword }` |
| POST | `/logout` | | `{ message }` |

`staff` = `{ id, staffNumber, surname, firstName, role }`. Wrong password, unknown staff number and deactivated account all return the same `401 INVALID_CREDENTIALS`.

## 3a. Staff account management `/staff` (admin only, FR-AUTH-04)

| Method | Path | Body | Response `data` |
|---|---|---|---|
| GET | `/` | | `{ staff: [...] }` active first, then by name |
| POST | `/` | `{ staffNumber, surname, firstName, role }` | `201 { staff, temporaryPassword, expiresAt }`; `409 STAFF_NUMBER_EXISTS` |
| PUT | `/:id/role` | `{ role }` | `{ staff }` |
| POST | `/:id/deactivate` | `{ reason }` | `{ staff }`; their sessions end on their next request; `409 ALREADY_INACTIVE` |
| POST | `/:id/reissue-password` | | `{ staff, temporaryPassword, expiresAt }`; old password and sessions stop working; `409 ACCOUNT_INACTIVE` |

List item = `{ id, staffNumber, surname, firstName, role, isActive, mustChangePassword, temporaryPasswordExpiresAt, createdAt }`. The temporary password appears only in the create and reissue responses (`Cache-Control: no-store`).

Refused with `409 SELF_CHANGE`: deactivating, changing the role of, or reissuing a password for your own account. Refused with `409 LAST_ADMIN`: removing the last active administrator (only reachable when two admins act on each other at the same moment).

Not included: reactivating an account, editing names or staff numbers.

## 4. Dashboard

| Method | Path | Who | Response `data` |
|---|---|---|---|
| GET | `/dashboard` | Any staff | `{ date, todaysVisits, openVisits, pendingConsultations, activeTreatments, dosesDueToday, todaysAppointments }` |

## 5. Patients `/patients`

| Method | Path | Who | Body / query | Response `data` |
|---|---|---|---|---|
| POST | `/` | Receptionist, admin | see below | `201 { patient, portalAccount }` |
| GET | `/search` | Any staff | `?q=` (2–100 chars) `&page=1&pageSize=20` (max 50) | `{ matchType, results, page, pageSize, total, totalPages }`; each student result has `registration: { completed, total }` (clinic registration steps), staff patients `null` |
| GET | `/:id` | Any staff | | `{ patient, portalAccount, visits }` |
| PUT | `/:id/digitization` | Nurse, doctor | `{ status: "not_digitized" \| "partial" \| "complete" }` | `{ patient }` |
| POST | `/:id/reissue-password` | Receptionist, admin | | `201` account created / `200` reissued `{ created, portalAccount }`; `409 NO_PORTAL_ACCOUNT` (staff patient) `\| ACCOUNT_INACTIVE` |
| GET | `/:id/registration-progress` | Any staff | | `{ completed, total, steps: [{ id, name, description, done, completedAt, completedBy }] }`; `409 NOT_A_STUDENT` |
| POST | `/:id/registration-progress/:stepId` | Receptionist, nurse, doctor, admin | | Marks the step done (a second tick changes nothing); returns the progress; `404 STEP_NOT_FOUND`, `409 NOT_A_STUDENT` |
| POST | `/:id/registration-progress/:stepId/undo` | Receptionist, nurse, doctor, admin | `{ reason }` (3 to 255 chars) | Removes the tick, audited with the reason; `409 STEP_NOT_DONE` |

**Register body:**

```json
{
  "registrationPath": "new | existing_card",
  "clinicNumber": "required for existing_card, forbidden for new",
  "patientType": "student | staff",
  "matricNumber": "students, optional (freshers)",
  "staffNumber": "staff patients, required",
  "surname": "", "firstName": "", "otherNames": "optional",
  "sex": "male | female",
  "dateOfBirth": "YYYY-MM-DD",
  "phone": "optional"
}
```

`portalAccount` (students only, `null` for staff) = `{ loginWith: [clinicNumber, matricNumber?], temporaryPassword, expiresAt }`. **The temporary password appears in this response only** (`Cache-Control: no-store`). Show it once; never store it.

**Reissue** gives a student a new temporary password (72 hours, must be changed at login) and ends their existing sessions. A student with no portal account, such as a seeded demo student, gets one created. Staff patients never have portal accounts.

Duplicates return `409 CLINIC_NUMBER_EXISTS | MATRIC_NUMBER_EXISTS | STAFF_NUMBER_EXISTS` with `details.existingPatient`.

`patient` summary = `{ id, clinicNumber, patientType, matricNumber, staffNumber, surname, firstName, otherNames, sex, dateOfBirth, hasPhoto, digitizationStatus }`. The record view adds `phone`.

Search: `matchType` is `identifier` (exact clinic, matric or staff number; `MCU/2026/2027/17` finds `.../0017`) or `name` (one word: surname or first name prefix; two words: either order).

Record `visits[]` = `{ id, status, checkedInAt, closedAt, closeReason }`, plus `diagnosis` for nurses and doctors only.

## 6. Visits `/visits`

| Method | Path | Who | Body / query | Response `data` |
|---|---|---|---|---|
| POST | `/` | Receptionist, admin | `{ patientId }` | `201 { visit }`; `409 OPEN_VISIT_EXISTS` with `details.openVisit` |
| GET | `/` | Any staff | `?status=open\|completed\|cancelled &date=YYYY-MM-DD\|today &patientId=` (none given: all open) | `{ visits, total, truncated }` (max 200) |
| GET | `/:id` | Any staff | | see below |
| POST | `/:id/vitals` | Nurse, doctor | `{ temperatureC?, systolicBp?, diastolicBp?, pulseBpm?, weightKg? }` | `201 { vitals }` |
| PUT | `/:id/consultation` | Doctor | `{ presentingComplaint, findings?, diagnosis?, treatmentPlan? }` | `201` created / `200` updated `{ consultation }` |
| POST | `/:id/complete` | Doctor | | `{ visit }`; `409 CONSULTATION_REQUIRED` |
| POST | `/:id/cancel` | Receptionist, nurse, doctor | `{ reason }` | `{ visit }`; `409 CONSULTATION_EXISTS` |

`visit` = `{ id, patientId, status, checkedInAt, checkedInBy, closedAt, closedBy, closeReason }`. List items add `patient`, `vitalsCount`, `hasConsultation`.

`GET /:id` returns `{ visit, patient, excuseSlips }` for everyone, plus `prescriptions` for nurses, doctors and pharmacists, plus `vitals` and `consultation` for nurses and doctors.

Vitals limits (typing-error guards, not clinical ranges): temperature 30–45 °C, systolic 50–260, diastolic 30–160 (systolic must be higher; send both or neither), pulse 20–250, weight 1–300 kg. At least one reading.

A closed visit refuses vitals and consultation changes with `409 VISIT_CLOSED`.

## 7. Prescriptions and doses

| Method | Path | Who | Body / query | Response `data` |
|---|---|---|---|---|
| POST | `/visits/:id/prescriptions` | Doctor | `{ drugName, dose, frequencyType: "scheduled"\|"as_needed", timesPerDay (1–6, scheduled only), durationDays (1–90), instructions? }` | `201 { prescription }` |
| GET | `/prescriptions` | Pharmacist, doctor, nurse | `?status=active` (default) `\|completed\|discontinued` | `{ prescriptions }` with `patient`, `visitId`, `progress` |
| GET | `/prescriptions/:id` | Pharmacist, doctor, nurse | | `{ prescription, patient, doses, progress }` |
| POST | `/prescriptions/:id/doses` | Pharmacist | `{ times: ["YYYY-MM-DDTHH:mm", ...] }` (Lagos time) | `201 { doses, progress }` |
| POST | `/prescriptions/:id/complete` | Pharmacist | | `{ prescription }`; `409 DOSES_OUTSTANDING` |
| POST | `/prescriptions/:id/discontinue` | Doctor | `{ reason }` | `{ prescription, dosesCancelled }` |
| GET | `/doses` | Pharmacist | `?date=today\|YYYY-MM-DD &status=scheduled` (default) | `{ date, doses }` with `drugName`, `dose`, `instructions`, `patient` |
| POST | `/doses/:id/given` | Pharmacist | | `{ dose }` |
| POST | `/doses/:id/missed` | Pharmacist | | `{ dose }` |
| PUT | `/doses/:id` | Pharmacist | `{ scheduledAt: "YYYY-MM-DDTHH:mm" }` | `{ dose }` |

`progress` = `{ given, missed, remaining, total }`; cancelled doses are never counted.

Conflicts: `TOO_MANY_DOSES` (more than timesPerDay × durationDays), `DOSE_TIME_TAKEN`, `AS_NEEDED_NO_SCHEDULE`, `DOSE_ALREADY_RECORDED`, `PRESCRIPTION_ENDED`.

## 8. Excuse slips (doctor only)

| Method | Path | Body | Response `data` |
|---|---|---|---|
| POST | `/visits/:id/excuse-slips` | `{ startsOn, endsOn }` | `201 { slip }`; `409 CONSULTATION_REQUIRED \| VISIT_CANCELLED` |
| POST | `/excuse-slips/:id/end-early` | `{ endsOn }` (earlier than current, not before start) | `{ slip }`; `409 NOT_EARLIER \| BEFORE_START \| SLIP_REVOKED` |
| POST | `/excuse-slips/:id/revoke` | `{ reason }` | `{ slip }` |

`slip` = `{ id, referenceCode, startsOn, endsOn, issuedBy, issuedAt, revoked, revokedAt, revokeReason }`.

## 9. Patient authentication `/auth/patient`

| Method | Path | Body | Response `data` |
|---|---|---|---|
| POST | `/login` | `{ identifier, password }` (matric or clinic number) | `{ patient, mustChangePassword }` |
| POST | `/change-password` | `{ currentPassword, newPassword }` (min 8, must not contain matric or clinic number) | `{ message }` |
| GET | `/me` | | `{ patient, mustChangePassword }` |
| POST | `/logout` | | `{ message }` |

## 10. Patient portal `/patient/me` (read-only)

No patient id is ever sent: everything comes from the session. All routes return `403 PASSWORD_CHANGE_REQUIRED` until the temporary password is changed. A staff session gets `403`.

| Method | Path | Response `data` |
|---|---|---|
| GET | `/` | `{ patient: { clinicNumber, matricNumber, surname, firstName, otherNames, hasPhoto } }` |
| GET | `/medications` | `{ medications: [{ drugName, dose, frequencyType, timesPerDay, durationDays, instructions, status, prescribedAt, endedAt, doses: [{ scheduledAt, status }], progress }] }` |
| GET | `/excuse-slips` | `{ slips: [{ referenceCode, patientName, matricNumber, clinicNumber, hasPhoto, startsOn, endsOn, status: "upcoming"\|"current"\|"ended", issuedBy, issuedAt }] }` (revoked slips hidden) |
| GET | `/appointments` | `{ appointments: [{ scheduledAt, purpose, status, doctor }] }` |
| GET | `/registration-progress` | `{ completed, total, steps: [{ name, description, done, completedAt }] }` |

Never returned to patients: diagnoses, findings, treatment plans, vitals, discontinuation reasons.

---

## 11. Not in the MVP API

| Feature | Status |
|---|---|
| Staff endpoints to create appointments | Priority 2 |
| Correcting a closed visit's consultation (with reason) | After the demo |
| Photo upload | v2 |
| Reactivating a staff account; editing staff names | After the demo |
