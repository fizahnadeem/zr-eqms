import type { enRegulator } from '../en/regulator'

export const arRegulator: typeof enRegulator = {
  title: 'الجهات التنظيمية',
  description: 'الجهات التنظيمية التي تتبعها جامعتك ووثائق قواعدها وإصدارات الأطر التي تستخدمها. تتولى zircomium إدارة هذه القائمة.',
  signedOut: {
    title: 'سجّل الدخول لعرض جهاتك التنظيمية',
    description: 'تظهر الجهات التنظيمية لجامعتك ووثائق قواعدها بعد تسجيل الدخول.',
  },
  primary: 'الجهة التنظيمية الرئيسية',
  extra: 'تتبع أيضاً',
  scope: 'النطاق',
  website: 'الموقع الرسمي',
  documents: 'وثائق القواعد',
  noDocuments: 'لا توجد وثائق قواعد بعد.',
  frameworks: 'إصدارات الأطر',
  noFrameworks: 'لا توجد إصدارات أطر بعد.',
  edition: 'الإصدار: {edition}',
  superseded: 'استُبدلت بإصدار أحدث',
  download: 'تنزيل',
  downloadLabel: 'تنزيل {title}',
  languages: { en: 'الإنجليزية', ar: 'العربية', both: 'الإنجليزية والعربية' },
  criteriaCount: '{count} معياراً',
  none: 'لم تُخصَّص أي جهة تنظيمية لجامعتك بعد.',
  contact: 'للإبلاغ عن مشكلة أو طلب تغيير، راسل {email}.',
}
