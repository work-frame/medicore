# MediCore Database Design

**Status:** ER diagram approved. Identity tables approved. Clinical tables (all six) approved. Portal and system tables not yet designed.
**Database:** MySQL 8.4 (8.4.13 confirmed locally in Docker)
**Last updated:** 27 November 2026

No migrations are written until every table group in this document is approved.

---

## 1. Conventions

These apply to every table unless a table section says otherwise.

| Rule | Choice | Reason |
|---|---|---|
| Primary key | `id BIGINT UNSIGNED AUTO_INCREMENT` | One key type everywhere, so foreign keys always match |
| Timestamps | `created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP`, `updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP`, stored in UTC | MySQL manages both, so the app can never forget them. `TIMESTAMP` overflows in 2038. The app runs `SET time_zone = '+00:00'` on every connection |
| Character set | `utf8mb4`, collation `utf8mb4_0900_ai_ci` | Supports Yoruba and Igbo accents; searching "Adebayo" matches "Adébáyọ̀" |
| Engine | InnoDB | Required for foreign keys and transactions |
| Naming | snake_case, plural table names | |
| Foreign keys | `ON DELETE RESTRICT` | The database refuses to delete a row other records depend on. People are deactivated, never deleted |
| Booleans | `BOOLEAN` (stored as `TINYINT(1)`) | |
| Enumerated values | `VARCHAR` + `CHECK` constraint | MySQL enforces `CHECK` from 8.0.16. Adding a value later changes one constraint, not the column type |

---

## 2. Entities

15 application tables. The session store table is created by `express-mysql-session` and is not part of this design.

| Group | Table | Requirement it serves |
|---|---|---|
| Identity | `staff_users` | Staff identity, login and role (FR-AUTH-01, FR-AUTH-04) |
| Identity | `patients` | Clinic identity for students and staff patients (FR-PAT-01 to 04) |
| Identity | `patient_accounts` | Patient portal login, separate because a patient can exist without one (FR-AUTH-02, 03) |
| Clinical | `visits` | One row per clinic visit; vitals attach here before a consultation exists (FR-VIS-01, FR-DASH-01) |
| Clinical | `vital_signs` | One row per measurement set; a re-measurement adds a row (FR-CON-01) |
| Clinical | `consultations` | Doctor's record, kept apart from `visits` so receptionists never see diagnoses (FR-CON-02) |
| Clinical | `prescriptions` | One row per drug, with treatment status (FR-CON-03, FR-MED-03) |
| Clinical | `medication_doses` | One row per scheduled dose (FR-MED-01, 02, 04) |
| Clinical | `excuse_slips` | Slip dates, reference code, issuing doctor (FR-EXC-01, 02) |
| Portal | `appointments` | Date, time, assigned doctor (FR-APT-01) |
| Portal | `registration_steps` | Admin-editable list of registration steps (FR-REG-03) |
| Portal | `patient_registration_progress` | Which patient completed which step (FR-REG-01, 02) |
| System | `audit_logs` | One table, `event_type` column (FR-AUD-01) |
| System | `system_settings` | Clinic number prefix and other admin settings |
| System | `clinic_number_sequences` | Last serial issued per academic session; row-locked to prevent duplicate numbers |

### Tables deliberately left out

| Table | Decision |
|---|---|
| `roles`, `permissions` | Out. One `role` column with a `CHECK`; permission matrix lives in code |
| `diagnoses` | Out. Diagnosis is a text field on `consultations`; a table only pays off with ICD-10 coding |
| `medical_documents` | v2 (scanned uploads) |
| `import_batches`, `import_errors` | v2 (bulk import) |
| `staff` | Out. Merged into `staff_users`; every staff member in MediCore logs in |

---

## 3. Relationships

| Relationship | Cardinality | Reason |
|---|---|---|
| patient → patient_account | 1 → 0..1 | Staff patients and some freshers have no login |
| patient → visits | 1 → many | |
| visit → vital_signs | 1 → many | Re-measurements |
| visit → consultation | 1 → 0..1 | A patient may leave before seeing the doctor. One consultation per visit is an MVP assumption |
| consultation → prescriptions | 1 → many | One row per drug |
| prescription → medication_doses | 1 → many | One row per dose |
| consultation → excuse_slips | 1 → many | Every slip traces to a consultation; a doctor may end one early and issue another |
| patient → appointments | 1 → many | |
| patient ↔ registration_steps | many ↔ many via `patient_registration_progress` | |
| staff_user → most clinical and portal rows | 1 → many | Records who did each action |

**No copied `patient_id`.** `prescriptions`, `medication_doses` and `excuse_slips` reach the patient through `consultation → visit → patient`. Copies could disagree; three joins over 4,000 patients cost milliseconds.

**Standalone tables.** `audit_logs` stores `actor_type` + `actor_id` with no foreign key, because actors can be staff or patients, and deleting a user must never affect the audit trail. `system_settings` and `clinic_number_sequences` have no relationships.

### ER diagram

```mermaid
erDiagram
    staff_users ||--o{ patients : "registers"
    patients ||--o| patient_accounts : "logs in with"
    patients ||--o{ visits : "makes"
    staff_users ||--o{ visits : "checks in"
    visits ||--o{ vital_signs : "has"
    staff_users ||--o{ vital_signs : "records"
    visits ||--o| consultations : "leads to"
    staff_users ||--o{ consultations : "conducts"
    consultations ||--o{ prescriptions : "orders"
    prescriptions ||--o{ medication_doses : "scheduled as"
    staff_users ||--o{ medication_doses : "schedules and resolves"
    consultations ||--o{ excuse_slips : "justifies"
    staff_users ||--o{ excuse_slips : "issues"
    patients ||--o{ appointments : "has"
    staff_users ||--o{ appointments : "is assigned"
    patients ||--o{ patient_registration_progress : "completes"
    registration_steps ||--o{ patient_registration_progress : "tracked in"
    staff_users ||--o{ patient_registration_progress : "marks done"

    staff_users { bigint id PK }
    patients { bigint id PK
               bigint registered_by FK }
    patient_accounts { bigint id PK
                       bigint patient_id FK "unique" }
    visits { bigint id PK
             bigint patient_id FK
             bigint checked_in_by FK }
    vital_signs { bigint id PK
                  bigint visit_id FK
                  bigint recorded_by FK }
    consultations { bigint id PK
                    bigint visit_id FK "unique"
                    bigint doctor_id FK }
    prescriptions { bigint id PK
                    bigint consultation_id FK
                    bigint ended_by FK "nullable" }
    medication_doses { bigint id PK
                       bigint prescription_id FK
                       bigint scheduled_by FK
                       bigint resolved_by FK "nullable" }
    excuse_slips { bigint id PK
                   bigint consultation_id FK
                   bigint issued_by FK }
    appointments { bigint id PK
                   bigint patient_id FK
                   bigint doctor_id FK }
    registration_steps { bigint id PK }
    patient_registration_progress { bigint id PK
                                    bigint patient_id FK
                                    bigint step_id FK
                                    bigint completed_by FK }
    audit_logs { bigint id PK }
    system_settings { varchar setting_key PK }
    clinic_number_sequences { varchar session PK }
```

---

## 4. Identity tables

### 4.1 `staff_users`

| Column | Type | Null | Rules |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | No | PK, auto increment |
| `staff_number` | VARCHAR(30) | No | Unique. Login identifier |
| `surname` | VARCHAR(100) | No | |
| `first_name` | VARCHAR(100) | No | |
| `role` | VARCHAR(20) | No | `CHECK (role IN ('admin','receptionist','nurse','doctor','pharmacist'))` |
| `password_hash` | VARCHAR(255) | No | bcrypt or argon2 hash; never plaintext |
| `must_change_password` | BOOLEAN | No | Default TRUE |
| `temporary_password_expires_at` | DATETIME | Yes | |
| `is_active` | BOOLEAN | No | Default TRUE |
| `created_at` | DATETIME | No | Default current time |
| `updated_at` | DATETIME | No | Updated on every change |

**Constraint `chk_staff_temp_password`:**

```sql
CHECK (
  (must_change_password = TRUE  AND temporary_password_expires_at IS NOT NULL)
  OR
  (must_change_password = FALSE AND temporary_password_expires_at IS NULL)
)
```

Lifecycle: a new account is TRUE plus an expiry. An expired temporary password stays TRUE plus the old expiry, and login is rejected until an admin reissues it. After the user sets their own password, the row becomes FALSE plus NULL.

**Reissuing a temporary password** (staff or patient) replaces `password_hash` and `temporary_password_expires_at`, sets `must_change_password = TRUE`, ends every active session for that user, and writes a `password_issued` audit event, all in one transaction. The existing password is never shown or recoverable.

**First administrator.** Created by a command-line script (`npm run create-admin`) run on the server, never through a web page. It asks for staff number and name, generates a temporary password with Node's `crypto` module, prints it once, and writes an audit event. It refuses to run if an active admin already exists. No default admin account and no password exist in migrations or seed files.

### 4.2 `patients`

| Column | Type | Null | Rules |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | No | PK, auto increment |
| `patient_type` | VARCHAR(10) | No | `CHECK (patient_type IN ('student','staff'))` |
| `clinic_number` | VARCHAR(30) | No | Unique. Stored in standard form, e.g. `ST/2025/2026/0412` |
| `matric_number` | VARCHAR(30) | Yes | Unique. NULL for freshers awaiting one |
| `staff_number` | VARCHAR(30) | Yes | Unique. Staff patients only |
| `surname` | VARCHAR(100) | No | Matches clinic card wording |
| `first_name` | VARCHAR(100) | No | |
| `other_names` | VARCHAR(100) | Yes | |
| `sex` | VARCHAR(10) | No | `CHECK (sex IN ('male','female'))` (demo assumption, see section 6) |
| `date_of_birth` | DATE | No | |
| `phone` | VARCHAR(20) | Yes | Demo assumption, see section 6 |
| `photo_path` | VARCHAR(255) | Yes | Path to a file outside the public web folder. NULL until the photo step is done |
| `digitization_status` | VARCHAR(20) | No | Default `not_digitized`. `CHECK (digitization_status IN ('not_digitized','partial','complete'))` |
| `digitization_updated_by` | BIGINT UNSIGNED | Yes | FK → `staff_users.id` |
| `digitization_updated_at` | DATETIME | Yes | |
| `registered_by` | BIGINT UNSIGNED | No | FK → `staff_users.id` |
| `created_at` | DATETIME | No | |
| `updated_at` | DATETIME | No | |

**Constraint `chk_patient_identifiers`:**

```sql
CHECK (
  (patient_type = 'student' AND staff_number IS NULL)
  OR
  (patient_type = 'staff' AND staff_number IS NOT NULL AND matric_number IS NULL)
)
```

**Constraint `chk_patient_digitization_actor`:**

```sql
CHECK (
  (digitization_updated_by IS NULL     AND digitization_updated_at IS NULL
     AND digitization_status = 'not_digitized')
  OR
  (digitization_updated_by IS NOT NULL AND digitization_updated_at IS NOT NULL)
)
```

Both actor fields are filled together, and any status other than `not_digitized` must name who set it.

**Staff numbers are not linked.** `patients.staff_number` has no foreign key to `staff_users`. A staff patient may be a lecturer or guard who never uses MediCore. Matching staff numbers in the two tables do not prove they are the same person, and the application must not assume they are.

### 4.3 `patient_accounts`

| Column | Type | Null | Rules |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | No | PK, auto increment |
| `patient_id` | BIGINT UNSIGNED | No | FK → `patients.id`, unique (at most one login per patient) |
| `password_hash` | VARCHAR(255) | No | |
| `must_change_password` | BOOLEAN | No | Default TRUE |
| `temporary_password_expires_at` | DATETIME | Yes | |
| `is_active` | BOOLEAN | No | Default TRUE |
| `created_by` | BIGINT UNSIGNED | No | FK → `staff_users.id` (receptionist who created it) |
| `created_at` | DATETIME | No | |
| `updated_at` | DATETIME | No | |

**Constraint `chk_patient_temp_password`:** same rule as `chk_staff_temp_password`.

**No login column.** Patients log in with `patients.matric_number` or `patients.clinic_number`. Copying them here would create two versions that could disagree.

**Enforced in the backend, not the database:** only `student` patients get accounts. A `CHECK` cannot read another table. Covered by an automated test.

---

## 5. Clinical tables, part 1 (approved)

### 5.1 `visits`

| Column | Type | Null | Rules |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | No | PK |
| `patient_id` | BIGINT UNSIGNED | No | FK → `patients.id` |
| `checked_in_by` | BIGINT UNSIGNED | No | FK → `staff_users.id` |
| `checked_in_at` | DATETIME | No | Default current time |
| `status` | VARCHAR(20) | No | Default `open`. `CHECK (status IN ('open','completed','cancelled'))` |
| `closed_at` | DATETIME | Yes | |
| `closed_by` | BIGINT UNSIGNED | Yes | FK → `staff_users.id` |
| `close_reason` | VARCHAR(255) | Yes | Required and non-empty when `cancelled` |
| `open_patient_id` | BIGINT UNSIGNED | Yes | Generated: `IF(status = 'open', patient_id, NULL)` STORED, unique |
| `created_at`, `updated_at` | DATETIME | No | |

**Status meanings:**
- `completed`: the doctor finished the consultation. Requires a consultation row.
- `cancelled`: the visit ended without being completed, for example opened by mistake or the patient left before seeing the doctor. `close_reason` says which. No fourth status.

**Constraint `chk_visit_closure`:**

```sql
CHECK (
  (status = 'open' AND closed_at IS NULL AND closed_by IS NULL AND close_reason IS NULL)
  OR
  (status = 'completed' AND closed_at IS NOT NULL AND closed_by IS NOT NULL)
  OR
  (status = 'cancelled' AND closed_at IS NOT NULL AND closed_by IS NOT NULL
     AND close_reason IS NOT NULL AND CHAR_LENGTH(TRIM(close_reason)) > 0)
)
```

**One open visit per patient.** The unique index on generated column `open_patient_id` blocks a second open visit (for example from a double-clicked "Check in"). Closed visits produce NULL, and unique indexes allow many NULLs.

**Enforced in the backend:**
- Allowed transitions: `open → completed`, `open → cancelled`. A closed visit is never reopened.
- `closed_by` always comes from the logged-in user's session, never from the request body.

"Pending consultations" on the dashboard = open visits with no consultation row.

### 5.2 `vital_signs`

One row per measurement set. A re-measurement adds a new row.

| Column | Type | Null | Plausibility range |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | No | PK |
| `visit_id` | BIGINT UNSIGNED | No | FK → `visits.id` |
| `recorded_by` | BIGINT UNSIGNED | No | FK → `staff_users.id` |
| `recorded_at` | DATETIME | No | Default current time |
| `temperature_c` | DECIMAL(4,1) | Yes | 30.0 to 45.0 |
| `systolic_bp` | SMALLINT UNSIGNED | Yes | 50 to 260 |
| `diastolic_bp` | SMALLINT UNSIGNED | Yes | 30 to 160 |
| `pulse_bpm` | SMALLINT UNSIGNED | Yes | 20 to 250 |
| `weight_kg` | DECIMAL(5,1) | Yes | 1.0 to 300.0 |
| `created_at`, `updated_at` | DATETIME | No | |

**Constraints:**
- `chk_vitals_not_empty`: at least one of the five readings is NOT NULL.
- `chk_vitals_bp_pair`: `systolic_bp` and `diastolic_bp` are both NULL or both NOT NULL, and when present `systolic_bp > diastolic_bp`.
- One range `CHECK` per reading, as listed.

The ranges catch typing errors (375 entered for 37.5). They are not clinical reference ranges and say nothing about whether a reading is normal. They are demo assumptions (A5) for clinic staff to confirm.

No nursing notes column in the MVP. FR-CON-01 asks for vitals only.

### 5.3 `consultations`

Field names follow FR-CON-02.

| Column | Type | Null | Rules |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | No | PK |
| `visit_id` | BIGINT UNSIGNED | No | FK → `visits.id`, unique |
| `doctor_id` | BIGINT UNSIGNED | No | FK → `staff_users.id` |
| `presenting_complaint` | TEXT | No | |
| `findings` | TEXT | Yes | |
| `diagnosis` | TEXT | Yes | May stay empty, for example while awaiting test results |
| `treatment_plan` | TEXT | Yes | |
| `created_at`, `updated_at` | DATETIME | No | |

**A consultation is complete when its visit is `completed`.** A non-empty diagnosis is not required to complete it.

**Enforced in the backend:** `doctor_id` belongs to an active staff user with role `doctor`, and comes from the session. Covered by a test.

### 5.4 Indexes (part 1)

| Table | Index | Serves |
|---|---|---|
| `visits` | (`checked_in_at`) | Today's visits |
| `visits` | (`patient_id`, `checked_in_at`) | A patient's visit history, newest first |
| `visits` | unique (`open_patient_id`) | One open visit per patient |
| `visits` | (`status`) | Open visit queue |
| `vital_signs` | (`visit_id`, `recorded_at`) | Vitals for a visit in order |
| `consultations` | unique (`visit_id`) | One consultation per visit |
| `consultations` | (`doctor_id`, `created_at`) | A doctor's recent consultations |

Remaining foreign key columns (`checked_in_by`, `closed_by`, `recorded_by`) get the index MySQL creates automatically.

### 5.5 Clinical corrections

One mechanism for every clinical table, with no per-table history tables:

1. **While the visit is `open`,** staff edit their own entries normally. Notes in progress are not corrections. Each save is still audited.
2. **After the visit is `completed` or `cancelled`,** ordinary update endpoints reject changes. Changes go through a dedicated correction operation that requires a reason.
3. **Every clinical change** writes an `audit_logs` row with the actor, time, old values, new values and (for corrections) the reason.
4. **The record update and its audit row run in the same database transaction.** If the audit insert fails, the clinical change rolls back.
5. **No clinical row is ever deleted** through the application.

**Database-level protection.** The application connects as a limited MySQL user that has `INSERT` and `SELECT` on `audit_logs` but no `UPDATE` or `DELETE`. Even a bug or an injection in the application cannot alter the audit trail. A separate migration user owns the schema. This requires `audit_logs` to have `old_values` (JSON), `new_values` (JSON) and `reason` columns.

---

## 6. Clinical tables, part 2 (approved)

### 6.1 `prescriptions`

One row per drug. The patient is reached through `consultation → visit → patient`, and the prescribing doctor is the consultation's doctor; neither is copied here.

| Column | Type | Null | Rules |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | No | PK |
| `consultation_id` | BIGINT UNSIGNED | No | FK → `consultations.id` |
| `drug_name` | VARCHAR(150) | No | Free text, exactly as prescribed. No drug catalogue in the MVP |
| `dose` | VARCHAR(50) | No | Free text, e.g. "500 mg", "2 tablets" |
| `frequency_type` | VARCHAR(20) | No | `CHECK (frequency_type IN ('scheduled','as_needed'))` |
| `times_per_day` | TINYINT UNSIGNED | Yes | 1 to 6 when `scheduled`; NULL when `as_needed` |
| `duration_days` | SMALLINT UNSIGNED | No | `CHECK (duration_days BETWEEN 1 AND 90)` |
| `instructions` | VARCHAR(255) | Yes | e.g. "After meals" |
| `status` | VARCHAR(20) | No | Default `active`. `CHECK (status IN ('active','completed','discontinued'))` |
| `ended_at` | DATETIME | Yes | |
| `ended_by` | BIGINT UNSIGNED | Yes | FK → `staff_users.id` |
| `end_reason` | VARCHAR(255) | Yes | Required when `discontinued` |
| `created_at`, `updated_at` | DATETIME | No | |

**Constraint `chk_prescription_frequency`:**

```sql
CHECK (
  (frequency_type = 'scheduled' AND times_per_day BETWEEN 1 AND 6)
  OR
  (frequency_type = 'as_needed' AND times_per_day IS NULL)
)
```

**Constraint `chk_prescription_end`:**

```sql
CHECK (
  (status = 'active' AND ended_at IS NULL AND ended_by IS NULL AND end_reason IS NULL)
  OR
  (status = 'completed' AND ended_at IS NOT NULL AND ended_by IS NOT NULL)
  OR
  (status = 'discontinued' AND ended_at IS NOT NULL AND ended_by IS NOT NULL
     AND end_reason IS NOT NULL AND CHAR_LENGTH(TRIM(end_reason)) > 0)
)
```

**Status meanings:**
- `active`: the course is in progress.
- `completed`: the course finished. Marked by a **pharmacist**.
- `discontinued`: a **doctor** stopped the drug before the course finished. Allowed at any point, including after some doses were given.

**Enforced in the backend (all audited):**
- Only a pharmacist marks `completed`, and only when the prescription has no doses left in `scheduled`.
- Only a doctor marks `discontinued`. In the same transaction, every remaining `scheduled` dose becomes `cancelled`.
- `as_needed` prescriptions never get dose rows. The patient sees the drug and instructions with no schedule.
- `ended_by` comes from the session.

### 6.2 `medication_doses`

| Column | Type | Null | Rules |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | No | PK |
| `prescription_id` | BIGINT UNSIGNED | No | FK → `prescriptions.id` |
| `scheduled_at` | DATETIME | No | When the dose is due. Staff and patient screens use this same meaning |
| `scheduled_by` | BIGINT UNSIGNED | No | FK → `staff_users.id` (pharmacist who set it) |
| `status` | VARCHAR(20) | No | Default `scheduled`. `CHECK (status IN ('scheduled','given','missed','cancelled'))` |
| `resolved_by` | BIGINT UNSIGNED | Yes | FK → `staff_users.id` |
| `resolved_at` | DATETIME | Yes | |
| `created_at`, `updated_at` | DATETIME | No | |

**Constraint `chk_dose_resolution`:**

```sql
CHECK (
  (status = 'scheduled' AND resolved_by IS NULL AND resolved_at IS NULL)
  OR
  (status IN ('given','missed','cancelled') AND resolved_by IS NOT NULL AND resolved_at IS NOT NULL)
)
```

**Unique** (`prescription_id`, `scheduled_at`): one dose per prescription per time.

**Status meanings:**
- `given`, `missed`: recorded by the pharmacist.
- `cancelled`: the patient was no longer expected to take it, because the prescription was discontinued. Never counted as missed.

**Enforced in the backend:**
- A dose time changes only while `scheduled`; the change is audited.
- No new doses on a `completed` or `discontinued` prescription.
- Patient progress ("6 of 10 doses") = `given` doses out of all doses that are not `cancelled`. Counted from rows, never computed from `times_per_day × duration_days`.

### 6.3 `excuse_slips`

| Column | Type | Null | Rules |
|---|---|---|---|
| `id` | BIGINT UNSIGNED | No | PK |
| `consultation_id` | BIGINT UNSIGNED | No | FK → `consultations.id` |
| `issued_by` | BIGINT UNSIGNED | No | FK → `staff_users.id` (doctor) |
| `reference_code` | CHAR(9) | No | Unique, e.g. `EX-7K3P9Q` |
| `starts_on` | DATE | No | |
| `ends_on` | DATE | No | `CHECK (ends_on >= starts_on)` |
| `revoked_at` | DATETIME | Yes | |
| `revoked_by` | BIGINT UNSIGNED | Yes | FK → `staff_users.id` |
| `revoke_reason` | VARCHAR(255) | Yes | |
| `created_at`, `updated_at` | DATETIME | No | |

**Constraint `chk_slip_revocation`:**

```sql
CHECK (
  (revoked_at IS NULL AND revoked_by IS NULL AND revoke_reason IS NULL)
  OR
  (revoked_at IS NOT NULL AND revoked_by IS NOT NULL
     AND revoke_reason IS NOT NULL AND CHAR_LENGTH(TRIM(revoke_reason)) > 0)
)
```

**Two separate actions, both doctor-only and audited:**
- **End early:** the slip was valid; the doctor moves `ends_on` earlier. Never later, and never before `starts_on`.
- **Revoke:** the slip should never have existed (for example, issued to the wrong patient). The patient portal stops showing it; staff still see it with the reason.

**Other rules:**
- Dates, not datetimes: students are excused for whole days.
- `reference_code` is generated with Node's `crypto` from an alphabet without look-alike characters (no 0, O, 1, I, L).
- No maximum slip length. That is clinic policy, which we do not know.

### 6.4 Indexes (part 2)

| Table | Index | Serves |
|---|---|---|
| `prescriptions` | (`consultation_id`) | Drugs for a consultation; also the foreign key |
| `prescriptions` | (`status`) | Active treatments on the dashboard. Low selectivity: confirm with `EXPLAIN` after seeding |
| `medication_doses` | unique (`prescription_id`, `scheduled_at`) | No duplicate doses; a prescription's schedule in order |
| `medication_doses` | (`status`, `scheduled_at`) | Pharmacist's "doses due today": equality on status first, then the date range |
| `excuse_slips` | unique (`reference_code`) | Future lecturer lookup (v2) |
| `excuse_slips` | (`consultation_id`) | Slips for a consultation |

---

## 7. Not yet designed

- Portal: `appointments`, `registration_steps`, `patient_registration_progress`
- System: `audit_logs`, `system_settings`, `clinic_number_sequences`
- Migration strategy

Decided ahead of design:
- `registration_steps` gets `is_active` and `sort_order`; steps with progress are deactivated, never deleted
- `patient_registration_progress` is unique on (`patient_id`, `step_id`)
- `audit_logs` needs `old_values` (JSON), `new_values` (JSON) and `reason`

---

## 8. Decisions log and open questions

| # | Item | Status |
|---|---|---|
| D1 | Separate tables for staff and patient logins | Decided |
| D2 | No separate `staff` table | Decided |
| D3 | Role stored as a column with `CHECK` | Decided (MySQL 8.4.13 enforces it) |
| D4 | One `audit_logs` table with `event_type` | Decided |
| D5 | No copied `patient_id` downstream | Decided |
| D6 | Name split into `surname`, `first_name`, `other_names` | Decided |
| D7 | Sequential IDs acceptable; every request checks authorization | Decided |
| D8 | `updated_at` managed by MySQL `ON UPDATE CURRENT_TIMESTAMP` | Decided |
| D9 | First admin created by command-line script only | Decided |
| D10 | Clinical corrections via audit log in the same transaction; reason required after visit closes | Decided |
| D11 | App database user cannot update or delete audit rows | Decided |
| D12 | No nursing notes in MVP | Decided |
| D13 | Free-text drug names; no drug catalogue in MVP | Decided |
| D14 | `frequency_type` (`scheduled`, `as_needed`) with nullable `times_per_day` | Decided |
| D15 | Prescription statuses: `active`, `completed`, `discontinued` | Decided |
| D16 | Doctor may discontinue at any point; remaining doses become `cancelled` | Decided |
| D17 | Excuse slips: separate end-early and revoke actions | Decided |
| D18 | Visit statuses stay at three; `cancelled` requires `close_reason` | Decided |
| A1 | Phone is optional at registration | Demo assumption; confirm with clinic |
| A2 | Sex values are `male` and `female` | Demo assumption; confirm against clinic form |
| A3 | One consultation per visit | Demo assumption |
| A4 | Receptionist opens visits | Demo assumption (FR-VIS-01) |
| A5 | Vital sign plausibility ranges | Demo assumption; confirm with clinic |
| A6 | `cancelled` covers visits opened in error and patients who left | Demo assumption |
| A7 | Prescription duration capped at 90 days, frequency at 6 per day | Demo assumption |
| Q1 | Meaning of the clinic number prefix | Open; stored in `system_settings` |
| Q2 | Does the serial restart each session? | Open; unique full string works either way |
