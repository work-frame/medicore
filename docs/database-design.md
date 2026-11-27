# MediCore Database Design

**Status:** ER diagram approved. Identity tables in final review. Clinical, portal and system tables not yet designed.
**Database:** MySQL 8.4 (8.4.13 confirmed locally in Docker)
**Last updated:** 27 November 2026

No migrations are written until every table group in this document is approved.

---

## 1. Conventions

These apply to every table unless a table section says otherwise.

| Rule | Choice | Reason |
|---|---|---|
| Primary key | `id BIGINT UNSIGNED AUTO_INCREMENT` | One key type everywhere, so foreign keys always match |
| Timestamps | `created_at`, `updated_at` as `DATETIME`, stored in UTC | `TIMESTAMP` overflows in 2038; UTC avoids server timezone surprises |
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
    staff_users ||--o{ medication_doses : "records"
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
                    bigint completed_by FK "nullable" }
    medication_doses { bigint id PK
                       bigint prescription_id FK
                       bigint recorded_by FK "nullable" }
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

## 5. Not yet designed

- Clinical: `visits`, `vital_signs`, `consultations`, `prescriptions`, `medication_doses`, `excuse_slips`
- Portal: `appointments`, `registration_steps`, `patient_registration_progress`
- System: `audit_logs`, `system_settings`, `clinic_number_sequences`
- Indexes for all tables
- Migration strategy

Decided ahead of design:
- `medication_doses` and `vital_signs` use `recorded_by`, not `administered_by`
- `registration_steps` gets `is_active` and `sort_order`; steps with progress are deactivated, never deleted
- `patient_registration_progress` is unique on (`patient_id`, `step_id`)

---

## 6. Decisions log and open questions

| # | Item | Status |
|---|---|---|
| D1 | Separate tables for staff and patient logins | Decided |
| D2 | No separate `staff` table | Decided |
| D3 | Role stored as a column with `CHECK` | Decided (MySQL 8.4.13 enforces it) |
| D4 | One `audit_logs` table with `event_type` | Decided |
| D5 | No copied `patient_id` downstream | Decided |
| D6 | Name split into `surname`, `first_name`, `other_names` | Decided |
| D7 | Sequential IDs acceptable; every request checks authorization | Decided |
| A1 | Phone is optional at registration | Demo assumption; confirm with clinic |
| A2 | Sex values are `male` and `female` | Demo assumption; confirm against clinic form |
| A3 | One consultation per visit | Demo assumption |
| A4 | Receptionist opens visits | Demo assumption (FR-VIS-01) |
| Q1 | Meaning of the clinic number prefix | Open; stored in `system_settings` |
| Q2 | Does the serial restart each session? | Open; unique full string works either way |
