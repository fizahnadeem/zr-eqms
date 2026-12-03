import type { enTransparency } from '../en/transparency'

export const arTransparency: typeof enTransparency = {
  eyebrow: 'الشفافية في ضمان الجودة',
  title: 'كيف يحافظ البرنامج على جودته تحت المراجعة المستمرة',
  description: 'حالة الاعتماد والسياسات المعتمدة واللجان المشرفة عليها، منشورة للطلاب والموظفين والشركاء.',
  sampleNotice: 'الأرقام والتواريخ المعروضة في هذه الصفحة بيانات تجريبية.',
  accreditation: {
    title: 'حالة الاعتماد',
    description: 'عدد المعايير المستوفاة والمستوفاة جزئياً والمفقودة وغير الواضحة لكل إطار.',
    statuses: {
      met: 'مستوفى',
      partial: 'مستوفى جزئياً',
      missing: 'مفقود',
      unclear: 'غير واضح',
    },
  },
  policies: {
    title: 'السياسات المعتمدة',
    description: 'النسخ السارية من السياسات المعمول بها.',
    version: 'الإصدار',
    approvedOn: 'تاريخ الاعتماد',
  },
  committees: {
    title: 'لجان الإشراف',
    description: 'من يراجع شؤون الجودة وعدد مرات اجتماعه.',
    chair: 'الرئيس',
    cadence: 'يجتمع',
    cadenceLabels: {
      monthly: 'شهرياً',
      quarterly: 'ربع سنوياً',
      annual: 'سنوياً',
    },
  },
  vendors: {
    title: 'الموردون والمزودون',
    description:
      'يخضع المزودون الذين يقدمون خدمات مؤثرة في الجودة لتقييم قبل التعاقد ومراجعة على دورة ثابتة. للحصول على ملخص التقييم الحالي تواصل مع مكتب الجودة.',
    contactLabel: 'راسل مكتب الجودة',
    email: 'quality@zircomium.example',
  },
}
