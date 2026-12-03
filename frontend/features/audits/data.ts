import type { AuditEvent, Checklist, Finding, Risk } from '@/features/audits/types'

export const AUDITS: AuditEvent[] = [
  {
    id: 'aud-1',
    title: 'Internal audit: CS program assessment',
    auditor: 'Dr. Noura Al Harthy',
    date: '2026-12-14',
    status: 'scheduled',
    scope: 'CS 210 and CS 320 assessment rubrics',
  },
  {
    id: 'aud-2',
    title: 'Lab safety compliance walk-through',
    auditor: 'Health and Safety Office',
    date: '2026-11-20',
    status: 'in-progress',
    scope: 'Engineering labs, block B',
  },
  {
    id: 'aud-3',
    title: 'Council minutes and action tracking',
    auditor: 'Quality Office',
    date: '2026-10-08',
    status: 'closed',
    scope: 'Governance committees, Q2',
  },
  {
    id: 'aud-4',
    title: 'Evidence library completeness check',
    auditor: 'Dr. Sara Ahmed',
    date: '2027-01-18',
    status: 'scheduled',
    scope: 'HEC PSG-2023 standards 2 and 4',
  },
]

export const CHECKLISTS: Checklist[] = [
  {
    id: 'chk-1',
    title: 'Assessment rubric review',
    owner: 'Dr. Sara Ahmed',
    items: [
      { id: 'chk-1-a', label: 'Rubrics mapped to course learning outcomes', done: true },
      { id: 'chk-1-b', label: 'Moderation sample selected for each course', done: true },
      { id: 'chk-1-c', label: 'Second marker signed off on borderline scripts', done: false },
    ],
  },
  {
    id: 'chk-2',
    title: 'Lab safety readiness',
    owner: 'Health and Safety Office',
    items: [
      { id: 'chk-2-a', label: 'Fire extinguisher inspection certificates current', done: true },
      { id: 'chk-2-b', label: 'Chemical storage inventory updated', done: false },
      { id: 'chk-2-c', label: 'Induction records filed for new students', done: false },
    ],
  },
]

export const FINDINGS: Finding[] = [
  {
    id: 'fnd-1',
    title: 'Rubric gap in CS 210 practical assessments',
    severity: 'major',
    status: 'in-progress',
    owner: 'Dr. Sara Ahmed',
    dueDate: '2026-12-20',
    aiRootCause:
      'Practical criteria were added mid-term without updating the published rubric, so markers applied different weightings.',
    timeline: [
      { id: 't-1-1', date: '2026-10-02', label: 'Finding raised by internal audit' },
      { id: 't-1-2', date: '2026-10-09', label: 'Root cause analysis drafted' },
      { id: 't-1-3', date: '2026-11-03', label: 'Rubric revision submitted for approval' },
    ],
  },
  {
    id: 'fnd-2',
    title: 'Overdue actions without an owner update',
    severity: 'minor',
    status: 'open',
    owner: 'Omar Siddiqui',
    dueDate: '2026-12-10',
    aiRootCause: 'Action owners were not reminded before due dates, so updates were recorded late.',
    timeline: [{ id: 't-2-1', date: '2026-11-12', label: 'Finding raised by quality office' }],
  },
  {
    id: 'fnd-3',
    title: 'Missing fire safety certificate in lab block B',
    severity: 'critical',
    status: 'open',
    owner: 'Health and Safety Office',
    dueDate: '2026-12-05',
    aiRootCause: 'Certificate renewal was tracked in a separate spreadsheet that was not reviewed.',
    timeline: [{ id: 't-3-1', date: '2026-11-25', label: 'Finding raised during walk-through' }],
  },
  {
    id: 'fnd-4',
    title: 'Council minutes filed without action owners',
    severity: 'minor',
    status: 'verified',
    owner: 'Quality Office',
    dueDate: '2026-09-30',
    aiRootCause: 'The minutes template did not include an action owner field.',
    timeline: [
      { id: 't-4-1', date: '2026-08-14', label: 'Finding raised' },
      { id: 't-4-2', date: '2026-09-02', label: 'Template updated' },
      { id: 't-4-3', date: '2026-09-28', label: 'Sample of minutes re-checked and verified' },
    ],
  },
]

export const RISKS: Risk[] = [
  {
    id: 'risk-1',
    title: 'Accreditation evidence not ready for site visit',
    likelihood: 4,
    impact: 5,
    owner: 'QA Director',
    mitigation: 'Weekly evidence review with program coordinators until the visit.',
  },
  {
    id: 'risk-2',
    title: 'Faculty workload exceeds policy limit',
    likelihood: 3,
    impact: 3,
    owner: 'Dean',
    mitigation: 'Rebalance teaching load for next term and review overload approvals.',
  },
  {
    id: 'risk-3',
    title: 'Student survey response rate falls below target',
    likelihood: 3,
    impact: 2,
    owner: 'Program Coordinator',
    mitigation: 'Send reminders by email and WhatsApp and extend the response window.',
  },
  {
    id: 'risk-4',
    title: 'Lab incident without documented follow-up',
    likelihood: 2,
    impact: 5,
    owner: 'Health and Safety Office',
    mitigation: 'Review the incident log monthly and require closure within 14 days.',
  },
]
