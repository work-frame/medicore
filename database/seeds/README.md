# Demo patient data: instructions

You are writing the **45 fictional patients** MediCore will show in the Wednesday demo. File: `database/seeds/demo-patients.csv`. The header row is already there; add one row per patient under it.

## The one rule that matters most

**Everyone in this file is invented.** No real students, no classmates, no real matric numbers, no real phone numbers. Nigerian names are good, because the demo should feel real, but make up the combinations.

## What to write

- **40 students:**
  - **35 returning students** with a matric number
  - **5 new freshers** with the matric number left **empty**, because they register at the clinic before getting one
- **5 staff patients** (lecturers, librarians, security) with a staff number and **no** matric number

Mix male and female, and mix Yoruba, Igbo, Hausa and other names.

## Columns

| Column | Rules | Example |
|---|---|---|
| `patient_type` | `student` or `staff`, lowercase | `student` |
| `matric_number` | Students: unique, or empty for freshers. Staff: always empty | `MCU/23/CSC/1043` |
| `staff_number` | Staff: unique, required. Students: always empty | `MCU-STF-0217` |
| `surname` | Required | `Okafor` |
| `first_name` | Required | `Adaeze` |
| `other_names` | Optional, may be empty | `Chiamaka` |
| `sex` | `male` or `female`, lowercase | `female` |
| `date_of_birth` | `YYYY-MM-DD` | `2006-04-12` |
| `phone` | Optional. Use **fake** numbers starting `0800000` | `08000001234` |

Do **not** add a clinic number. MediCore generates those.

## Example rows

These show the format only. Do not copy them into the file.

```csv
student,MCU/23/CSC/1043,,Okafor,Adaeze,Chiamaka,female,2006-04-12,08000001234
student,,,Bello,Ibrahim,,male,2008-01-30,
staff,,MCU-STF-0217,Adeyemi,Folake,Titilayo,female,1984-09-05,08000005678
```

Row 2 is a fresher: two commas in a row mean "empty".

## Format rules

- **No commas inside any value.** A comma always means "next column".
- **No quotation marks.**
- Ages: students 16 to 30, staff 25 to 65.
- Save as plain CSV (UTF-8). In Excel or Google Sheets: File → Download → CSV.

## Check your file before committing

Every row needs exactly **8 commas**. From the project folder:

```bash
awk -F, 'NF != 9 { print "Line " NR " has " NF-1 " commas" }' database/seeds/demo-patients.csv
```

No output means every row is fine. The seed script also checks every row and names any line it rejects.
