// Loads fictional development data. DEVELOPMENT ONLY.
//
//   npm run db:seed
//
// 1. Four DEV- staff accounts (receptionist, nurse, doctor, pharmacist), all using
//    DEV_SEED_PASSWORD from your .env. No admin: use npm run create-admin.
// 2. The curated demo patients from demo-patients.csv.
// 3. 10,000 synthetic students with matric numbers starting SYN/, for search testing.
//    They stand for students from 5 past intakes (2021/2022 to 2025/2026, 2,000 each)
//    who already hold paper clinic cards, so they keep "card" numbers instead of
//    going through the generator. Only curated patients use the generator.
// 4. A timed name search, to check NFR-PERF-01 (under 1 second).
//
// Safe to run again: anything already present is skipped, never duplicated.
// Clinic numbers are issued by the same code the app uses (issueClinicNumber).

import { readFileSync } from 'node:fs';
import path from 'node:path';
import mysql from 'mysql2/promise';
import { ROOT_DIR, connectionSettings, requireEnv, requireIdentifier } from '../lib/env.js';
import { requireLocalDevelopment } from '../lib/dev-guard.js';
import { hashPassword } from '../../server/src/lib/passwords.js';
import { formatClinicNumber, issueClinicNumber, readClinicNumberSettings } from '../../server/src/patients/clinicNumber.js';
import { ActorType, AuditEvent } from '../../server/src/audit/events.js';

requireLocalDevelopment('db:seed');

const SYNTHETIC_SESSIONS = ['2021/2022', '2022/2023', '2023/2024', '2024/2025', '2025/2026'];
const PER_SESSION = 2000;
const SYNTHETIC_TARGET = SYNTHETIC_SESSIONS.length * PER_SESSION; // 10,000: 2x the clinic's expected size
const SYNTHETIC_BATCH = 200;
const CSV_PATH = path.join(ROOT_DIR, 'database', 'seeds', 'demo-patients.csv');
const CSV_HEADER = 'patient_type,matric_number,staff_number,surname,first_name,other_names,sex,date_of_birth,phone';

const DEV_STAFF = [
  { staff_number: 'DEV-REC01', surname: 'Afolabi', first_name: 'Bisi', role: 'receptionist' },
  { staff_number: 'DEV-NUR01', surname: 'Nwosu', first_name: 'Ngozi', role: 'nurse' },
  { staff_number: 'DEV-DOC01', surname: 'Bello', first_name: 'Tunde', role: 'doctor' },
  { staff_number: 'DEV-PHA01', surname: 'Garba', first_name: 'Hauwa', role: 'pharmacist' },
];

// ---------------------------------------------------------------- audit helper

async function auditSystem(conn, eventType, entityType, entityId, newValues) {
  await conn.query(
    `INSERT INTO audit_logs (actor_type, actor_id, event_type, entity_type, entity_id, new_values, reason)
     VALUES (?, NULL, ?, ?, ?, ?, 'Development seed')`,
    [ActorType.SYSTEM, eventType, entityType, entityId, JSON.stringify(newValues)]
  );
}

// ---------------------------------------------------------------- 1. staff

async function seedStaff(conn) {
  const passwordHash = await hashPassword(requireEnv('DEV_SEED_PASSWORD'));
  let created = 0;
  for (const s of DEV_STAFF) {
    const [[existing]] = await conn.query('SELECT id FROM staff_users WHERE staff_number = ?', [s.staff_number]);
    if (existing) continue;
    await conn.beginTransaction();
    try {
      // Seeded accounts are ready to use: no temporary password, so the
      // temporary-password CHECK requires FALSE + NULL.
      const [r] = await conn.query(
        `INSERT INTO staff_users (staff_number, surname, first_name, role, password_hash,
                                  must_change_password, temporary_password_expires_at)
         VALUES (?, ?, ?, ?, ?, FALSE, NULL)`,
        [s.staff_number, s.surname, s.first_name, s.role, passwordHash]
      );
      await auditSystem(conn, AuditEvent.STAFF_ACCOUNT_CREATED, 'staff_user', r.insertId, s);
      await conn.commit();
      created += 1;
    } catch (err) {
      await conn.rollback();
      throw err;
    }
  }
  console.log(`Staff: ${created} created, ${DEV_STAFF.length - created} already present.`);
  const [[rec]] = await conn.query("SELECT id FROM staff_users WHERE staff_number = 'DEV-REC01'");
  return rec.id; // the receptionist "registers" every seeded patient
}

// ---------------------------------------------------------------- 2. CSV

function validDate(text) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const d = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === text;
}

// Returns { rows, errors }. Every problem is reported with its line number,
// and nothing is inserted unless the whole file is valid.
function readCuratedCsv() {
  const lines = readFileSync(CSV_PATH, 'utf8').split(/\r?\n/);
  const errors = [];
  if (lines[0].trim() !== CSV_HEADER) {
    return { rows: [], errors: [`Line 1: header must be exactly: ${CSV_HEADER}`] };
  }
  const rows = [];
  const seen = new Set();
  lines.slice(1).forEach((raw, i) => {
    const line = i + 2;
    if (raw.trim() === '') return;
    const f = raw.split(',').map((v) => v.trim());
    if (f.length !== 9) {
      errors.push(`Line ${line}: expected 9 values, found ${f.length}.`);
      return;
    }
    const [type, matric, staffNo, surname, firstName, otherNames, sex, dob, phone] = f;
    const problems = [];
    if (!['student', 'staff'].includes(type)) problems.push('patient_type must be student or staff');
    if (type === 'student' && staffNo) problems.push('students must not have a staff_number');
    if (type === 'staff' && !staffNo) problems.push('staff need a staff_number');
    if (type === 'staff' && matric) problems.push('staff must not have a matric_number');
    if (!surname || surname.length > 100) problems.push('surname is required (max 100)');
    if (!firstName || firstName.length > 100) problems.push('first_name is required (max 100)');
    if (!['male', 'female'].includes(sex)) problems.push('sex must be male or female');
    if (!validDate(dob)) problems.push('date_of_birth must be a real date as YYYY-MM-DD');
    if (phone && !/^0800000\d{4}$/.test(phone)) problems.push('phone must be a fake number like 08000001234');
    for (const id of [matric, staffNo].filter(Boolean)) {
      if (seen.has(id.toUpperCase())) problems.push(`${id} appears twice in the file`);
      seen.add(id.toUpperCase());
    }
    if (problems.length) {
      errors.push(`Line ${line}: ${problems.join('; ')}.`);
      return;
    }
    rows.push({
      patient_type: type,
      matric_number: matric || null,
      staff_number: staffNo || null,
      surname,
      first_name: firstName,
      other_names: otherNames || null,
      sex,
      date_of_birth: dob,
      phone: phone || null,
    });
  });
  return { rows, errors };
}

async function patientExists(conn, p) {
  let sql;
  let params;
  if (p.staff_number) {
    [sql, params] = ['SELECT id FROM patients WHERE staff_number = ?', [p.staff_number]];
  } else if (p.matric_number) {
    [sql, params] = ['SELECT id FROM patients WHERE matric_number = ?', [p.matric_number]];
  } else {
    // A fresher has no matric yet: same name and birth date counts as the same person.
    [sql, params] = [
      `SELECT id FROM patients WHERE patient_type = 'student' AND matric_number IS NULL
         AND surname = ? AND first_name = ? AND date_of_birth = ?`,
      [p.surname, p.first_name, p.date_of_birth],
    ];
  }
  const [[row]] = await conn.query(sql, params);
  return Boolean(row);
}

// Inserts one patient on an open transaction. Uses the clinic number from their
// card when given, otherwise issues a new one. Returns the clinic number.
async function insertPatient(conn, p, registeredBy, existingCardNumber = null) {
  const clinicNumber = existingCardNumber ?? (await issueClinicNumber(conn));
  const [r] = await conn.query(
    `INSERT INTO patients (patient_type, clinic_number, matric_number, staff_number, surname,
                           first_name, other_names, sex, date_of_birth, phone, registered_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [p.patient_type, clinicNumber, p.matric_number, p.staff_number, p.surname,
     p.first_name, p.other_names, p.sex, p.date_of_birth, p.phone, registeredBy]
  );
  await auditSystem(conn, AuditEvent.PATIENT_CREATED, 'patient', r.insertId, { ...p, clinic_number: clinicNumber });
  return clinicNumber;
}

async function seedCurated(conn, registeredBy) {
  const { rows, errors } = readCuratedCsv();
  if (errors.length) {
    throw new Error(`demo-patients.csv has problems. Nothing was inserted.\n  ${errors.join('\n  ')}`);
  }
  let created = 0;
  for (const p of rows) {
    if (await patientExists(conn, p)) continue;
    await conn.beginTransaction();
    try {
      const clinicNumber = await insertPatient(conn, p, registeredBy);
      await conn.commit();
      created += 1;
      console.log(`  ${clinicNumber}  ${p.surname}, ${p.first_name} (${p.patient_type})`);
    } catch (err) {
      await conn.rollback();
      throw err;
    }
  }
  console.log(`Curated patients: ${created} created, ${rows.length - created} already present.`);
}

// ---------------------------------------------------------------- 3. synthetic

const SURNAMES = [
  'Adeyemi', 'Okonkwo', 'Bello', 'Eze', 'Ibrahim', 'Okeke', 'Adewale', 'Nwachukwu', 'Abubakar',
  'Olawale', 'Chukwu', 'Danjuma', 'Ogunleye', 'Obi', 'Yusuf', 'Akinola', 'Nnamdi', 'Lawal',
  'Ogundipe', 'Onyeka', 'Suleiman', 'Fashola', 'Uche', 'Aliyu', 'Bakare', 'Ezeh', 'Mohammed',
  'Olatunji', 'Igwe', 'Usman', 'Adebisi', 'Anozie', 'Salami', 'Oyelaran', 'Nwankwo', 'Shehu',
  'Ajayi', 'Okoro', 'Balogun', 'Umar', 'Oladipo', 'Ekwueme', 'Sanni', 'Afolayan', 'Ugwu',
  'Babatunde', 'Odili', 'Kolawole', 'Orji', 'Tijani',
];
const MALE_NAMES = [
  'Tunde', 'Chinedu', 'Ibrahim', 'Emeka', 'Segun', 'Abdullahi', 'Kelechi', 'Femi', 'Musa', 'Obinna',
  'Kayode', 'Uche', 'Yakubu', 'Dayo', 'Ikenna', 'Sani', 'Gbenga', 'Chidi', 'Aminu', 'Tobi',
  'Nnaemeka', 'Bayo', 'Habib', 'Damilare', 'Ebuka', 'Lanre', 'Usman', 'Ifeanyi', 'Kunle', 'Ahmed',
];
const FEMALE_NAMES = [
  'Ngozi', 'Folake', 'Aisha', 'Chiamaka', 'Funmilayo', 'Hauwa', 'Adaeze', 'Bisola', 'Zainab', 'Nneka',
  'Temitope', 'Amina', 'Ifeoma', 'Yetunde', 'Fatima', 'Chioma', 'Damilola', 'Halima', 'Kemi', 'Ebere',
  'Morenike', 'Rukayat', 'Amaka', 'Ronke', 'Hadiza', 'Oluchi', 'Simisola', 'Maryam', 'Ijeoma', 'Titi',
];

// Small seeded random generator, so every reset produces the same synthetic people.
function seededRandom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function syntheticStudent(n) {
  const rand = seededRandom(n * 7919);
  const pick = (list) => list[Math.floor(rand() * list.length)];
  const sex = rand() < 0.5 ? 'male' : 'female';
  const year = 2000 + Math.floor(rand() * 10);
  const month = 1 + Math.floor(rand() * 12);
  const day = 1 + Math.floor(rand() * 28);
  return {
    patient_type: 'student',
    matric_number: `SYN/${String(n).padStart(4, '0')}`,
    staff_number: null,
    surname: pick(SURNAMES),
    first_name: pick(sex === 'male' ? MALE_NAMES : FEMALE_NAMES),
    other_names: null,
    sex,
    date_of_birth: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    phone: null,
  };
}

// Student n's "card" number: block of 2,000 per past session, serials 0001 to 2000.
function syntheticCardNumber(prefix, n) {
  const session = SYNTHETIC_SESSIONS[Math.floor((n - 1) / PER_SESSION)];
  return formatClinicNumber(prefix, session, ((n - 1) % PER_SESSION) + 1);
}

async function seedSynthetic(conn, registeredBy) {
  const { prefix } = await readClinicNumberSettings(conn);
  const [[{ existing }]] = await conn.query(
    "SELECT COUNT(*) AS existing FROM patients WHERE matric_number LIKE 'SYN/%'"
  );
  if (existing >= SYNTHETIC_TARGET) {
    console.log(`Synthetic students: ${existing} already present.`);
    return;
  }
  const started = Date.now();
  for (let n = existing + 1; n <= SYNTHETIC_TARGET; n += SYNTHETIC_BATCH) {
    const last = Math.min(n + SYNTHETIC_BATCH - 1, SYNTHETIC_TARGET);
    await conn.beginTransaction();
    try {
      for (let i = n; i <= last; i += 1) {
        await insertPatient(conn, syntheticStudent(i), registeredBy, syntheticCardNumber(prefix, i));
      }
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    }
    process.stdout.write(`\rSynthetic students: ${last}/${SYNTHETIC_TARGET}`);
  }
  console.log(`\nSynthetic students: ${SYNTHETIC_TARGET - existing} created in ${((Date.now() - started) / 1000).toFixed(1)}s.`);
}

// ---------------------------------------------------------------- 4. search timing

async function timeNameSearch(conn) {
  const sql = `SELECT id, clinic_number, surname, first_name FROM patients
               WHERE surname LIKE ? ORDER BY surname, first_name LIMIT 20`;
  const [[plan]] = await conn.query(`EXPLAIN ${sql}`, ['Okafor%']);
  const started = process.hrtime.bigint();
  const [rows] = await conn.query(sql, ['Okafor%']);
  const ms = Number(process.hrtime.bigint() - started) / 1e6;
  const [[{ total }]] = await conn.query('SELECT COUNT(*) AS total FROM patients');
  console.log(
    `Search "Okafor%" over ${total} patients: ${rows.length} matches in ${ms.toFixed(1)} ms ` +
      `(index used: ${plan.key ?? 'none'}). Target: under 1000 ms.`
  );
}

// ---------------------------------------------------------------- main

async function main() {
  const { host, port, database } = connectionSettings();
  const conn = await mysql.createConnection({
    host,
    port,
    database,
    user: requireIdentifier('DB_APP_USER'),
    password: requireEnv('DB_APP_PASSWORD'),
    timezone: 'Z',
  });
  try {
    await conn.query("SET time_zone = '+00:00'");
    const registeredBy = await seedStaff(conn);
    await seedCurated(conn, registeredBy);
    await seedSynthetic(conn, registeredBy);
    await timeNameSearch(conn);
    console.log('Seed complete. DEV- staff log in with DEV_SEED_PASSWORD from your .env.');
  } finally {
    await conn.end();
  }
}

main().catch((err) => {
  console.error(`\ndb:seed failed: ${err.message}`);
  process.exit(1);
});
