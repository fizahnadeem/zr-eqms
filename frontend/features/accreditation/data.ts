// Framework and standard titles are sample data for demonstration only.
import type { CriterionStatus, Criterion, Framework } from './types'

function criterion(
  id: string,
  standard: string,
  title: string,
  status: CriterionStatus,
  weight: number,
  evidenceIds: string[],
  gap: string | null = null,
): Criterion {
  return { id, standard, title, status, weight, evidenceIds, gap }
}

export const FRAMEWORKS: Framework[] = [
  {
    id: 'hec-psg-2023',
    name: 'HEC PSG-2023',
    body: 'Higher Education Commission, Pakistan',
    version: '2023.1',
    importedOn: '2026-09-01',
    criteria: [
      criterion('HEC-1.1', 'Governance', 'Vision, mission and strategic plan approved and communicated', 'met', 2, ['EV-001']),
      criterion('HEC-1.2', 'Governance', 'Quality committee meets and records decisions', 'partial', 2, ['EV-002'], 'Q2 council minutes not yet uploaded'),
      criterion('HEC-2.1', 'Curriculum', 'Program learning outcomes mapped to the curriculum', 'partial', 3, ['EV-004', 'EV-005'], 'Mapping matrix not signed off for two courses'),
      criterion('HEC-2.2', 'Assessment', 'Outcome attainment measured per CLO each term', 'partial', 3, ['EV-006'], 'Attainment report missing for Spring term'),
      criterion('HEC-3.1', 'Faculty', 'Faculty qualifications and workload documented', 'met', 2, ['EV-007']),
      criterion('HEC-4.1', 'Quality', 'Annual program review with tracked action follow-up', 'missing', 3, [], 'No evidence of overdue action tracking'),
    ],
  },
  {
    id: 'ncaaa',
    name: 'NCAAA',
    body: 'National Center for Academic Accreditation and Evaluation, KSA',
    version: '2022.2',
    importedOn: '2026-09-15',
    criteria: [
      criterion('NCAAA-1.1', 'Mission', 'Program mission aligned with institutional mission', 'met', 2, ['EV-001']),
      criterion('NCAAA-2.1', 'Management', 'Council decisions recorded and implemented', 'partial', 2, ['EV-002'], 'Council minutes for Q2 are missing'),
      criterion('NCAAA-3.1', 'Learning outcomes', 'Learning outcomes are measurable and published', 'met', 3, ['EV-004', 'EV-006']),
      criterion('NCAAA-4.1', 'Students', 'Admission and progression policies applied consistently', 'unclear', 2, []),
      criterion('NCAAA-5.1', 'Assessment', 'Rubrics are linked to course learning outcomes', 'partial', 3, ['EV-008'], 'Rubrics not linked to 4 CLOs'),
    ],
  },
  {
    id: 'uae-caa',
    name: 'UAE CAA',
    body: 'Commission for Academic Accreditation, UAE',
    version: '2019.1',
    importedOn: '2026-10-02',
    criteria: [
      criterion('CAA-1.1', 'Strategy', 'Strategic planning with measurable targets', 'met', 2, ['EV-001']),
      criterion('CAA-2.1', 'Outcomes', 'Graduate outcomes evaluated against targets', 'partial', 3, ['EV-004'], 'Graduate follow-up data incomplete'),
      criterion('CAA-3.1', 'Staff', 'Faculty development plans in place', 'met', 2, ['EV-007']),
      criterion('CAA-4.1', 'Resources', 'Laboratory safety certification current', 'missing', 2, ['EV-003'], 'Lab safety certificate expired'),
    ],
  },
  {
    id: 'abet',
    name: 'ABET',
    body: 'Accreditation Board for Engineering and Technology, USA',
    version: '2025-26',
    importedOn: '2026-10-10',
    criteria: [
      criterion('ABET-1', 'Students', 'Student admission and advising records', 'met', 2, ['EV-009']),
      criterion('ABET-2', 'Objectives', 'Program educational objectives reviewed every cycle', 'met', 2, ['EV-002']),
      criterion('ABET-3', 'Outcomes', 'Student outcomes assessed with direct measures', 'partial', 3, ['EV-005'], 'Direct measures cover only two of seven outcomes'),
      criterion('ABET-4', 'Improvement', 'Continuous improvement cycle documented', 'missing', 3, [], 'No closed improvement loop recorded'),
    ],
  },
  {
    id: 'aacsb',
    name: 'AACSB',
    body: 'Association to Advance Collegiate Schools of Business, USA',
    version: '2020.3',
    importedOn: '2026-10-18',
    criteria: [
      criterion('AACSB-1', 'Strategy', 'Strategic management process aligned with mission', 'partial', 2, ['EV-001']),
      criterion('AACSB-2', 'Assurance of learning', 'Direct and indirect measures of learning', 'missing', 3, ['EV-006'], 'Direct measures incomplete for MBA'),
      criterion('AACSB-3', 'Faculty', 'Intellectual contributions by faculty documented', 'met', 2, ['EV-007']),
    ],
  },
]
