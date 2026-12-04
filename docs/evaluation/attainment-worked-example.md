# Attainment calculation: worked example for QA review

**Phase 7 exit test:** a QA expert confirms the calculations.

This page sets out how EQMS calculates outcome attainment, then works one small example by hand. The data is invented: no real students. The software must give exactly the numbers in the tables below. Automated tests check this on the server (`api/tests/test_attainment.py`), in the browser preview (`frontend/tests/unit/outcomes.spec.ts`) and on a running system (`frontend/scripts/stack-outcomes-check.mjs`).

**What we ask the reviewer:**
1. Read each rule in section 1. Mark it agreed, or say what your accreditation body expects instead.
2. Check the arithmetic in section 3. Recompute any line you like.
3. Answer the questions in section 4, then sign section 5.

## 1. The rules

| # | Rule | Setting |
|---|---|---|
| R1 | **Student CLO score** = the simple average of the student's marks (in percent) on the assessments mapped to that CLO. A student with two marks on a CLO counts once, with their average. Assessments are not weighted. | none |
| R2 | A student **achieves** a CLO when their CLO score is **at or above the pass threshold**. Exactly 50 achieves; 49.5 does not. | Pass threshold, per programme: 50% |
| R3 | **CLO attainment** = students who achieved the CLO ÷ students with at least one mark on it × 100. Students with no mark on that CLO are not counted. | none |
| R4 | A CLO is **attained** when its attainment is at or above its target. | CLO target: 70% |
| R5 | **Course PLO attainment** = the average of that course's CLO attainments for CLOs mapped to the PLO, **weighted by mapping level**: low 1, medium 2, high 3. A CLO with no marks yet is left out; it is not counted as 0%. | none |
| R6 | **Programme PLO attainment** = the same weighted average over **every mapped CLO with marks, in every course** of the programme. It pools CLOs. It is *not* the average of the course PLO figures. | none |
| R7 | A PLO is **attained** when programme PLO attainment is at or above the PLO's target. | PLO target, per PLO |
| R8 | **Term trend** = R6 using only the course offerings of that term. | none |
| R9 | Nothing is rounded until a number is shown: then half up, to one decimal (66.666… shows as 66.7, 62.25 as 62.3). Targets are compared with the exact value. | none |

## 2. The example data

**Programme:** BS Computer Science (sample). Pass threshold 50%. The file is `samples/outcomes/program.json`.

| PLO | Target |
|---|---|
| PLO1 Apply computing and mathematics | 70% |
| PLO2 Design and evaluate software | 70% |
| PLO3 Communicate and work in teams | 60% |

**Mapping (CLO to PLO, with level):**

| Course (term) | CLO | PLO1 | PLO2 | PLO3 |
|---|---|---|---|---|
| CS101 (2025-26 Fall) | CLO1 | high (3) | | |
| CS101 (2025-26 Fall) | CLO2 | low (1) | medium (2) | |
| CS201 (2025-26 Spring) | CLO1 | | high (3) | |
| CS201 (2025-26 Spring) | CLO2 | | | medium (2) |
| CS201 (2025-26 Spring) | CLO3 | | | low (1) |

The marks are in `samples/outcomes/marks-cs101.csv` and `samples/outcomes/marks-cs201.csv`.

## 3. Worked by hand

### CS101, CLO1 (Quiz 1 and Midterm)
| Student | Marks | Score (R1) | Achieved? (R2) |
|---|---|---|---|
| S01 | 80, 60 | 70 | yes |
| S02 | 40, 50 | 45 | no |
| S03 | 55, 45 | 50 | yes: exactly the threshold |
| S04 | 90 (no midterm mark) | 90 | yes: the average of the marks that exist |
| S05 | 30, 20 | 25 | no |

CLO attainment = 3 ÷ 5 = **60.0%**. The target is 70%, so the CLO is **not attained**.

### CS101, CLO2 (Final)
| Student | Score | Achieved? |
|---|---|---|
| S01 | 65 | yes |
| S02 | 49.5 | no: just below the threshold |
| S03 | 70 | yes |
| S04 | 50 | yes |
| S05 | 80 | yes |

CLO attainment = 4 ÷ 5 = **80.0%**: **attained**.

### CS201, CLO1 (Assignment 1 and Final)
| Student | Marks | Score | Achieved? |
|---|---|---|---|
| S01 | 100, 60 | 80 | yes |
| S02 | 45, 54 | 49.5 | no |
| S03 | 50, 50 | 50 | yes |
| S06 | 70, 20 | 45 | no |

CLO attainment = 2 ÷ 4 = **50.0%**: **not attained**.

### CS201, CLO2 (Project)
| Student | Score | Achieved? |
|---|---|---|
| S01 | 90 | yes |
| S02 | 60 | yes |
| S03 | 30 | no |
| S06 | no mark | not counted (R3) |

CLO attainment = 2 ÷ 3 = 66.666…, shown as **66.7%**: **not attained**.

### CS201, CLO3
CS201 CLO3 has no marks. It has no attainment, and it is left out of PLO3 (R5).

### Course PLO attainment (R5)
| Course | PLO | Calculation | Result |
|---|---|---|---|
| CS101 | PLO1 | (60 × 3 + 80 × 1) ÷ (3 + 1) = 260 ÷ 4 | **65.0%** |
| CS101 | PLO2 | (80 × 2) ÷ 2 | **80.0%** |
| CS201 | PLO2 | (50 × 3) ÷ 3 | **50.0%** |
| CS201 | PLO3 | (66.666… × 2) ÷ 2. CLO3 has no marks, so it is left out | **66.7%** |

### Programme PLO attainment (R6, R7)
| PLO | Calculation | Result | Target | Attained? |
|---|---|---|---|---|
| PLO1 | (60 × 3 + 80 × 1) ÷ 4 | **65.0%** | 70% | no |
| PLO2 | (80 × 2 + 50 × 3) ÷ (2 + 3) = 310 ÷ 5 | **62.0%** | 70% | no |
| PLO3 | (66.666… × 2) ÷ 2 | **66.7%** | 60% | yes |

The pooling in R6 matters for PLO2. The average of the two course figures would be (80 + 50) ÷ 2 = 65.0%. EQMS gives 62.0%, because CS201 CLO1 is mapped at a higher level (3) than CS101 CLO2 (2).

### Term trend (R8)
| Term | PLO1 | PLO2 | PLO3 | Average of PLOs with data |
|---|---|---|---|---|
| 2025-26 Fall | 65.0% | 80.0% | none | (65 + 80) ÷ 2 = **72.5%** |
| 2025-26 Spring | none | 50.0% | 66.7% | (50 + 66.666…) ÷ 2 = 58.333…, shown as **58.3%** |

## 4. Questions for the reviewer
1. **R1:** should assessments carry weights (for example, final 50%, midterm 30%, quizzes 20%) when the CLO score is calculated? Today all marks count equally.
2. **R2:** is 50% the right default pass threshold for HEC and NCAAA programmes? It can be set per programme.
3. **R3:** should a student with no mark on a CLO count as not achieving it, instead of being left out?
4. **R5 and R6:** do your accreditation bodies expect pooled, level-weighted PLO attainment, or the plain average of course figures?
5. **Targets:** are 70% for CLOs and 70% or 60% for PLOs sensible defaults?

## 5. Sign-off
| | |
|---|---|
| Reviewer name and role | |
| Rules agreed (R1 to R9), or changes requested | |
| Arithmetic checked | |
| Date | |
