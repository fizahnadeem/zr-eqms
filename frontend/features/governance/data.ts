import type { Committee, Decision, Meeting, Policy } from '@/features/governance/types'

export const COMMITTEES: Committee[] = [
  {
    id: 'qa-council',
    name: 'Quality Assurance Council',
    purpose: 'Sets quality priorities and reviews the quality system each quarter.',
    chair: 'Dr. Sara Ahmed',
    cadence: 'quarterly',
    nextMeeting: '2026-12-16',
    status: 'active',
    members: [
      { name: 'Dr. Sara Ahmed', role: 'Chair' },
      { name: 'Dana Rahman', role: 'QA Director' },
      { name: 'Dr. Yusuf Karim', role: 'Program Coordinator' },
    ],
  },
  {
    id: 'program-committee',
    name: 'Program Committee',
    purpose: 'Reviews curriculum changes before they go to the Academic Board.',
    chair: 'Dr. Lina Haddad',
    cadence: 'monthly',
    nextMeeting: '2026-12-08',
    status: 'active',
    members: [
      { name: 'Dr. Lina Haddad', role: 'Chair' },
      { name: 'Dr. Sara Ahmed', role: 'Department Head, Computer Science' },
      { name: 'Dr. Yusuf Karim', role: 'Program Coordinator' },
    ],
  },
  {
    id: 'academic-board',
    name: 'Academic Board',
    purpose: 'Gives final approval to programs, major policies and accreditation submissions.',
    chair: 'Dean of the College',
    cadence: 'annual',
    nextMeeting: '2027-01-18',
    status: 'active',
    members: [
      { name: 'Dean of the College', role: 'Chair' },
      { name: 'Dr. Lina Haddad', role: 'Department Head, Electrical Engineering' },
      { name: 'Dana Rahman', role: 'QA Director' },
    ],
  },
  {
    id: 'ethics-committee',
    name: 'Research Ethics Committee',
    purpose: 'Reviews research that involves human participants.',
    chair: 'Dr. Omar Nasser',
    cadence: 'annual',
    nextMeeting: '2027-02-01',
    status: 'dormant',
    members: [{ name: 'Dr. Omar Nasser', role: 'Chair' }],
  },
]

export const MEETINGS: Meeting[] = [
  {
    id: 'mtg-2026-11-12',
    committeeId: 'qa-council',
    date: '2026-11-12',
    attendees: 9,
    minutesStatus: 'approved',
    actions: [
      {
        id: 'act-101',
        description: 'Publish the revised evidence retention schedule',
        owner: 'Dana Rahman',
        due: '2026-12-10',
        done: false,
      },
      {
        id: 'act-102',
        description: 'Close the laboratory safety audit finding',
        owner: 'Dr. Yusuf Karim',
        due: '2026-11-30',
        done: true,
      },
    ],
  },
  {
    id: 'mtg-2026-11-26',
    committeeId: 'program-committee',
    date: '2026-11-26',
    attendees: 6,
    minutesStatus: 'draft',
    actions: [
      {
        id: 'act-103',
        description: 'Confirm CS 210 assessment weights with faculty',
        owner: 'Dr. Sara Ahmed',
        due: '2026-12-05',
        done: false,
      },
    ],
  },
  {
    id: 'mtg-2026-10-02',
    committeeId: 'academic-board',
    date: '2026-10-02',
    attendees: 14,
    minutesStatus: 'approved',
    actions: [],
  },
  {
    id: 'mtg-2026-08-20',
    committeeId: 'program-committee',
    date: '2026-08-20',
    attendees: 7,
    minutesStatus: 'approved',
    actions: [
      {
        id: 'act-104',
        description: 'Add a data ethics course to the BSc Computer Science curriculum',
        owner: 'Dr. Lina Haddad',
        due: '2026-09-15',
        done: true,
      },
    ],
  },
]

export const POLICIES: Policy[] = [
  {
    id: 'pol-assessment',
    title: 'Assessment and grading policy',
    owner: 'Dr. Sara Ahmed',
    version: '4.1',
    reviewDue: '2026-11-15',
    approvedOn: '2024-11-15',
  },
  {
    id: 'pol-evidence',
    title: 'Evidence retention policy',
    owner: 'Dana Rahman',
    version: '2.0',
    reviewDue: '2027-01-20',
    approvedOn: '2025-01-20',
  },
  {
    id: 'pol-integrity',
    title: 'Academic integrity policy',
    owner: 'Dr. Omar Nasser',
    version: '3.2',
    reviewDue: '2027-09-01',
    approvedOn: '2025-09-01',
  },
  {
    id: 'pol-lab-safety',
    title: 'Laboratory safety policy',
    owner: 'Health and Safety Office',
    version: '1.5',
    reviewDue: '2027-03-31',
    approvedOn: '2025-03-31',
  },
]

export const DECISIONS: Decision[] = [
  {
    id: 'dec-2026-10-02',
    committeeId: 'academic-board',
    date: '2026-10-02',
    summary: 'Approved BSc Computer Science curriculum v3.2.',
    rationale: 'Adds a data ethics course and reduces CS 210 to 3 credits after the employer panel review.',
  },
  {
    id: 'dec-2026-11-12',
    committeeId: 'qa-council',
    date: '2026-11-12',
    summary: 'Extended evidence retention from five to seven years.',
    rationale: 'Matches the evidence expectations of the accreditation body for the next cycle.',
  },
  {
    id: 'dec-2026-08-20',
    committeeId: 'program-committee',
    date: '2026-08-20',
    summary: 'Agreed to review the assessment policy after the grading rubric pilot.',
    rationale: 'The pilot results are needed before the grading rules can be revised.',
  },
]
