// Users and audit entries are sample data for demonstration only.
import type { AdminUser, AuditEntry } from '@/features/admin/types'
import type { RoleId } from '@/lib/permissions'

export const ADMIN_USERS: AdminUser[] = [
  {
    id: 'usr-dana',
    name: 'Dana Rahman',
    email: 'dana.rahman@zircomium.edu',
    role: 'qaDirector',
    program: 'Quality Office',
    status: 'active',
    lastActive: '2026-12-02T14:20:00Z',
  },
  {
    id: 'usr-nadia',
    name: 'Prof. Nadia Haddad',
    email: 'nadia.haddad@zircomium.edu',
    role: 'dean',
    program: 'College of Engineering',
    status: 'active',
    lastActive: '2026-12-01T16:41:00Z',
  },
  {
    id: 'usr-yusuf',
    name: 'Dr. Yusuf Karim',
    email: 'yusuf.karim@zircomium.edu',
    role: 'programCoordinator',
    program: 'Computer Science',
    status: 'active',
    lastActive: '2026-11-30T09:12:00Z',
  },
  {
    id: 'usr-sara',
    name: 'Dr. Sara Ahmed',
    email: 'sara.ahmed@zircomium.edu',
    role: 'faculty',
    program: 'Computer Science',
    status: 'active',
    lastActive: '2026-12-02T10:05:00Z',
  },
  {
    id: 'usr-lina',
    name: 'Dr. Lina Haddad',
    email: 'lina.haddad@zircomium.edu',
    role: 'faculty',
    program: 'Electrical Engineering',
    status: 'invited',
    lastActive: '2026-11-18T11:00:00Z',
  },
  {
    id: 'usr-omar',
    name: 'Dr. Omar Nasser',
    email: 'omar.nasser@zircomium.edu',
    role: 'faculty',
    program: 'Business Administration',
    status: 'suspended',
    lastActive: '2026-11-20T08:00:00Z',
  },
  {
    id: 'usr-samir',
    name: 'Samir Qasim',
    email: 'samir.qasim@external.example',
    role: 'externalReviewer',
    program: 'External review panel',
    status: 'active',
    lastActive: '2026-10-12T12:00:00Z',
  },
  {
    id: 'usr-hamza',
    name: 'Hamza Iqbal',
    email: 'hamza.iqbal@zircomium.edu',
    role: 'universityAdmin',
    program: 'IT Services',
    status: 'active',
    lastActive: '2026-12-02T08:30:00Z',
  },
]

/** The sample person each demo role acts as, used as the actor on audit entries. */
export const DEMO_ACTOR_BY_ROLE: Record<RoleId, string> = {
  qaDirector: 'Dana Rahman',
  dean: 'Prof. Nadia Haddad',
  programCoordinator: 'Dr. Yusuf Karim',
  faculty: 'Dr. Sara Ahmed',
  externalReviewer: 'Samir Qasim',
  universityAdmin: 'Hamza Iqbal',
}

export const AUDIT_ENTRIES: AuditEntry[] = [
  {
    id: 'aud-6',
    at: '2026-12-02T14:20:00Z',
    actor: 'Dana Rahman',
    action: 'roleChanged',
    target: 'Samir Qasim: External reviewer',
  },
  {
    id: 'aud-5',
    at: '2026-12-02T10:05:00Z',
    actor: 'Dr. Sara Ahmed',
    action: 'sectionSaved',
    target: 'HEC-2.1 Program learning outcomes mapped',
  },
  {
    id: 'aud-4',
    at: '2026-12-01T16:41:00Z',
    actor: 'Prof. Nadia Haddad',
    action: 'sectionApproved',
    target: 'HEC-1.1 Vision, mission and strategic plan',
  },
  {
    id: 'aud-3',
    at: '2026-11-30T09:12:00Z',
    actor: 'Dr. Yusuf Karim',
    action: 'evidenceUploaded',
    target: 'EV-004 CLO to PLO mapping matrix',
  },
  {
    id: 'aud-2',
    at: '2026-11-28T13:30:00Z',
    actor: 'Dana Rahman',
    action: 'recordsExported',
    target: 'Audit log (CSV)',
  },
  {
    id: 'aud-1',
    at: '2026-11-20T08:00:00Z',
    actor: 'Dana Rahman',
    action: 'accountSuspended',
    target: 'Dr. Omar Nasser',
  },
]
