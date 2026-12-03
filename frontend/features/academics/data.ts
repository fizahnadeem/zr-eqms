import type {
  BankQuestion,
  CurriculumVersion,
  EarlyWarning,
  FacultyProfile,
  Rubric,
} from '@/features/academics/types'

export const CURRICULUM_VERSIONS: CurriculumVersion[] = [
  {
    id: 'cur-1',
    program: 'BSc Computer Science',
    version: 'v3.2',
    status: 'approved',
    effectiveFrom: '2026-09-01',
    changes: 'Added a data ethics course and reduced CS 210 to 3 credits.',
    approvals: [
      { id: 'cur-1-a', step: 'Department council', approver: 'Dr. Sara Ahmed', date: '2026-03-10', done: true },
      { id: 'cur-1-b', step: 'College curriculum committee', approver: 'Dean', date: '2026-04-05', done: true },
      { id: 'cur-1-c', step: 'Academic senate', approver: 'Senate office', date: '2026-05-02', done: true },
    ],
  },
  {
    id: 'cur-2',
    program: 'BSc Computer Science',
    version: 'v3.3',
    status: 'submitted',
    effectiveFrom: '2027-09-01',
    changes: 'Introduces a two-term capstone and updates the ABET outcomes map.',
    approvals: [
      { id: 'cur-2-a', step: 'Department council', approver: 'Dr. Sara Ahmed', date: '2026-11-18', done: true },
      { id: 'cur-2-b', step: 'College curriculum committee', approver: 'Dean', done: false },
      { id: 'cur-2-c', step: 'Academic senate', approver: 'Senate office', done: false },
    ],
  },
  {
    id: 'cur-3',
    program: 'BEng Electrical Engineering',
    version: 'v2.1',
    status: 'draft',
    effectiveFrom: '2027-09-01',
    changes: 'Rebalances laboratory hours across years two and three.',
    approvals: [
      { id: 'cur-3-a', step: 'Department council', approver: 'Program coordinator', done: false },
      { id: 'cur-3-b', step: 'College curriculum committee', approver: 'Dean', done: false },
    ],
  },
]

export const BANK_QUESTIONS: BankQuestion[] = [
  { id: 'q-1', course: 'CS 210', text: 'Define a hash table and state its average lookup cost.', bloom: 'remember', status: 'approved', author: 'Dr. Sara Ahmed' },
  { id: 'q-2', course: 'CS 210', text: 'Explain why binary search requires sorted input.', bloom: 'understand', status: 'approved', author: 'Dr. Sara Ahmed' },
  { id: 'q-3', course: 'CS 210', text: 'Apply Dijkstra to a weighted graph with five nodes.', bloom: 'apply', status: 'reviewed', author: 'Dr. Sara Ahmed' },
  { id: 'q-4', course: 'CS 320', text: 'Compare two indexing strategies for a read-heavy workload.', bloom: 'analyze', status: 'approved', author: 'Dr. Yusuf Karim' },
  { id: 'q-5', course: 'CS 320', text: 'Assess the trade-offs of eventual consistency in a payment system.', bloom: 'evaluate', status: 'draft', author: 'Dr. Yusuf Karim' },
  { id: 'q-6', course: 'CS 320', text: 'Design a caching layer for a course registration system.', bloom: 'create', status: 'draft', author: 'Dr. Yusuf Karim' },
  { id: 'q-7', course: 'EE 201', text: 'List the components of a three-phase supply.', bloom: 'remember', status: 'approved', author: 'Eng. Tariq Mansour' },
  { id: 'q-8', course: 'EE 201', text: 'Apply Kirchhoff laws to a two-loop circuit.', bloom: 'apply', status: 'reviewed', author: 'Eng. Tariq Mansour' },
  { id: 'q-9', course: 'EE 305', text: 'Evaluate a control design against stability margins.', bloom: 'evaluate', status: 'reviewed', author: 'Dr. Lina Haddad' },
]

export const RUBRICS: Rubric[] = [
  {
    id: 'rub-1',
    course: 'CS 210',
    title: 'Practical assessment rubric',
    criteria: [
      { id: 'rub-1-a', name: 'Correct implementation', weight: 40 },
      { id: 'rub-1-b', name: 'Test coverage', weight: 25 },
      { id: 'rub-1-c', name: 'Code clarity', weight: 20 },
      { id: 'rub-1-d', name: 'Written report', weight: 15 },
    ],
  },
  {
    id: 'rub-2',
    course: 'EE 201',
    title: 'Laboratory report rubric',
    criteria: [
      { id: 'rub-2-a', name: 'Method', weight: 30 },
      { id: 'rub-2-b', name: 'Results and analysis', weight: 40 },
      { id: 'rub-2-c', name: 'Safety and conduct', weight: 10 },
      { id: 'rub-2-d', name: 'Presentation', weight: 20 },
    ],
  },
]

export const FACULTY_PROFILES: FacultyProfile[] = [
  { id: 'fac-1', name: 'Dr. Sara Ahmed', rank: 'Associate Professor', researchOutputs: 6, teachingHours: 18, policyHours: 18, advisees: 24 },
  { id: 'fac-2', name: 'Dr. Yusuf Karim', rank: 'Assistant Professor', researchOutputs: 3, teachingHours: 14, policyHours: 18, advisees: 12 },
  { id: 'fac-3', name: 'Dr. Lina Haddad', rank: 'Professor', researchOutputs: 9, teachingHours: 20, policyHours: 18, advisees: 8 },
  { id: 'fac-4', name: 'Eng. Tariq Mansour', rank: 'Lecturer', researchOutputs: 1, teachingHours: 16, policyHours: 18, advisees: 30 },
]

export const EARLY_WARNINGS: EarlyWarning[] = [
  {
    id: 'w-1',
    studentCode: 'S-1042',
    program: 'BSc Computer Science',
    flags: ['low-attendance', 'missed-assessment'],
    gpaTrend: 'down',
    attendance: 68,
    advisor: 'Dr. Sara Ahmed',
  },
  {
    id: 'w-2',
    studentCode: 'S-1177',
    program: 'BEng Electrical Engineering',
    flags: ['lms-inactive', 'failed-course', 'low-attendance'],
    gpaTrend: 'down',
    attendance: 61,
    advisor: 'Eng. Tariq Mansour',
  },
  {
    id: 'w-3',
    studentCode: 'S-1210',
    program: 'BSc Computer Science',
    flags: ['missed-assessment'],
    gpaTrend: 'flat',
    attendance: 84,
    advisor: 'Dr. Yusuf Karim',
  },
  {
    id: 'w-4',
    studentCode: 'S-1305',
    program: 'BEng Electrical Engineering',
    flags: ['lms-inactive'],
    gpaTrend: 'up',
    attendance: 90,
    advisor: 'Dr. Lina Haddad',
  },
]
