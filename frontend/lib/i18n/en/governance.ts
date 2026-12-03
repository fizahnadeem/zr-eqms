export const enGovernance = {
  title: 'Governance',
  description: 'Committees, meeting minutes, the policy register and the decisions that shape the quality system.',
  sampleNotice:
    'Committees, minutes, policies and decisions are sample data. Edits stay in this session until the backend is connected.',
  tabs: {
    committees: 'Committees',
    minutes: 'Minutes',
    policies: 'Policy register',
    decisions: 'Decisions',
  },
  committees: {
    description: 'Each committee has a chair, a fixed cadence and a standing membership.',
    chair: 'Chair',
    cadence: 'Cadence',
    nextMeeting: 'Next meeting',
    members: 'Members',
    cadenceLabels: {
      monthly: 'Monthly',
      quarterly: 'Quarterly',
      annual: 'Annual',
    },
    status: {
      active: 'Active',
      dormant: 'Dormant',
    },
  },
  minutes: {
    description: 'Minutes are approved before their action items are tracked to closure.',
    attendees: 'Attendees',
    actions: 'Action items',
    due: 'Due',
    noActions: 'No action items were recorded for this meeting.',
    actionStatus: {
      done: 'Done',
      open: 'Open',
    },
    status: {
      draft: 'Draft',
      approved: 'Approved',
    },
  },
  policies: {
    description: 'Each policy has one owner and a review date. Policies due for review are flagged.',
    columns: {
      policy: 'Policy',
      owner: 'Owner',
      version: 'Version',
      reviewDue: 'Review due',
      approvedOn: 'Approved on',
      state: 'Review status',
    },
    state: {
      current: 'Current',
      reviewDue: 'Review due soon',
      overdue: 'Overdue',
    },
  },
  decisions: {
    description: 'Decisions record what was agreed, which committee agreed it and the reasoning.',
    committee: 'Committee',
    rationale: 'Rationale',
  },
}
