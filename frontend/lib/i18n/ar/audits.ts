import type { Dictionary } from '../en'

export const arAudits: Dictionary['audits'] = {
  title: 'التدقيق والإجراءات',
  description: 'خطط للتدقيقات، ونفّذ قوائم المراجعة، وأغلق الملاحظات بسجل واضح، وحدّث سجل المخاطر.',
  sampleNotice:
    'تواريخ التدقيق والملاحظات ودرجات المخاطر بيانات تجريبية. تبقى التعديلات في هذه الجلسة حتى يتم ربط الخادم.',
  tabs: {
    calendar: 'التقويم',
    checklists: 'قوائم المراجعة',
    findings: 'الملاحظات',
    kanban: 'لوحة الإجراءات',
    risks: 'سجل المخاطر',
  },
  auditStatus: {
    scheduled: 'مجدول',
    'in-progress': 'قيد التنفيذ',
    closed: 'مغلق',
  },
  auditor: 'المدقق',
  scope: 'النطاق',
  noAudits: 'لا توجد تدقيقات مجدولة.',
  checklistsDescription: 'حدد البنود عند التحقق منها. يتحدث التقدم أثناء العمل.',
  checklistProgress: 'مكتمل',
  owner: 'المسؤول',
  findings: {
    selectFinding: 'اختر ملاحظة',
    noFindings: 'لا توجد ملاحظات مسجلة.',
    severity: {
      minor: 'طفيفة',
      major: 'جسيمة',
      critical: 'حرجة',
    },
    status: {
      open: 'مفتوحة',
      'in-progress': 'قيد المعالجة',
      verified: 'تم التحقق',
      closed: 'مغلقة',
    },
    dueDate: 'تاريخ الاستحقاق',
    aiRootCause: 'السبب الجذري المقترح بالذكاء الاصطناعي',
    aiRootCauseNote: 'أُنشئ من الأدلة المرتبطة (بيانات تجريبية). أكد مع المسؤول قبل إغلاق الملاحظة.',
    timeline: 'إغلاق الحلقة',
  },
  board: {
    description: 'تابع كل ملاحظة من المفتوحة حتى المغلقة. استخدم القائمة على البطاقة لنقلها.',
    empty: 'لا توجد ملاحظات في هذا العمود.',
    moveLabel: 'نقل الملاحظة إلى الحالة',
    move: 'نقل إلى',
  },
  risks: {
    caption: 'سجل المخاطر مُقيَّم بضرب الاحتمال في الأثر، من 1 إلى 25',
    risk: 'الخطر',
    likelihood: 'الاحتمال',
    impact: 'الأثر',
    score: 'الدرجة',
    level: 'المستوى',
    mitigation: 'خطة التخفيف',
    levels: {
      low: 'منخفض',
      medium: 'متوسط',
      high: 'مرتفع',
    },
  },
}
