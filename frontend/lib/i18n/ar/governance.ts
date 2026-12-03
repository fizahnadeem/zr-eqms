import type { enGovernance } from '../en/governance'

export const arGovernance: typeof enGovernance = {
  title: 'الحوكمة',
  description: 'اللجان ومحاضر الاجتماعات وسجل السياسات والقرارات التي تشكل نظام الجودة.',
  sampleNotice:
    'اللجان والمحاضر والسياسات والقرارات بيانات تجريبية. تبقى التعديلات في هذه الجلسة حتى يتم ربط الخادم الخلفي.',
  tabs: {
    committees: 'اللجان',
    minutes: 'المحاضر',
    policies: 'سجل السياسات',
    decisions: 'القرارات',
  },
  committees: {
    description: 'لكل لجنة رئيس وإيقاع انعقاد ثابت وعضوية دائمة.',
    chair: 'الرئيس',
    cadence: 'الإيقاع',
    nextMeeting: 'الاجتماع القادم',
    members: 'الأعضاء',
    cadenceLabels: {
      monthly: 'شهرياً',
      quarterly: 'ربع سنوي',
      annual: 'سنوياً',
    },
    status: {
      active: 'نشطة',
      dormant: 'خاملة',
    },
  },
  minutes: {
    description: 'تُعتمد المحاضر قبل متابعة بنود الإجراءات حتى إغلاقها.',
    attendees: 'الحضور',
    actions: 'بنود الإجراءات',
    due: 'الاستحقاق',
    noActions: 'لم تُسجل بنود إجراءات لهذا الاجتماع.',
    actionStatus: {
      done: 'منجز',
      open: 'مفتوح',
    },
    status: {
      draft: 'مسودة',
      approved: 'معتمد',
    },
  },
  policies: {
    description: 'لكل سياسة مالك واحد وتاريخ مراجعة. تُوضع علامة على السياسات المستحقة للمراجعة.',
    columns: {
      policy: 'السياسة',
      owner: 'المالك',
      version: 'الإصدار',
      reviewDue: 'موعد المراجعة',
      approvedOn: 'تاريخ الاعتماد',
      state: 'حالة المراجعة',
    },
    state: {
      current: 'سارية',
      reviewDue: 'تستحق المراجعة قريباً',
      overdue: 'متأخرة',
    },
  },
  decisions: {
    description: 'تسجل القرارات ما تم الاتفاق عليه واللجنة التي اعتمدته والمبررات.',
    committee: 'اللجنة',
    rationale: 'المبررات',
  },
}
