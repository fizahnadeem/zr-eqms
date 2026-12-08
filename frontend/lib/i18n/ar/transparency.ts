import type { enTransparency } from '../en/transparency'

export const arTransparency: typeof enTransparency = {
  eyebrow: 'الشفافية في ضمان الجودة',
  title: 'كيف تُبقي {university} جودتها تحت المراجعة',
  description: 'السياسات السارية واللجان التي تشرف على الجودة، تنشرها الجامعة للطلبة والعاملين والشركاء.',
  policies: {
    title: 'السياسات المعتمدة',
    description: 'النسخة السارية من كل سياسة.',
    none: 'لم تُنشر أي سياسة بعد.',
    version: 'النسخة {version}',
    approvedOn: 'اعتُمدت في {date}',
  },
  committees: {
    title: 'لجان الإشراف',
    description: 'من يراجع شؤون الجودة وكم مرة يجتمع.',
    none: 'لم تُنشر أي لجنة بعد.',
    chair: 'يرأسها {title}',
    cadence: 'تجتمع {cadence}',
    cadenceLabels: { monthly: 'شهريًا', quarterly: 'فصليًا', annual: 'سنويًا' },
  },
  contact: {
    title: 'الأسئلة',
    description: 'للأسئلة عن هذه السياسات أو اللجان أو الموردين الذين تعتمد عليهم الجامعة، راسل الجامعة.',
    label: 'راسل {email}',
  },
  footer: 'تنشر الجامعة هذه الصفحة عبر zircomium EQMS. لا يظهر هنا إلا ما اعتمدته الجامعة ونشرته.',
}
