import type { Dictionary } from '../en'

export const arKpis: Dictionary['kpis'] = {
  title: 'مؤشرات الأداء',
  description: 'تابع المؤشرات مقابل الأهداف والمعايير المرجعية، وراجع الاتجاهات، واطرح أسئلة على بياناتك.',
  sampleNotice:
    'قيم المؤشرات والاتجاهات والإجابات بيانات تجريبية. تبقى التعديلات في هذه الجلسة حتى يتم ربط الخادم.',
  tabs: {
    library: 'المكتبة',
    trends: 'الأهداف والاتجاهات',
    benchmarks: 'المعايير المرجعية',
    ask: 'اسأل بياناتك',
  },
  categoryLabel: 'تصفية حسب الفئة',
  categories: {
    all: 'الكل',
    teaching: 'التدريس',
    research: 'البحث',
    students: 'الطلاب',
    governance: 'الحوكمة',
  },
  noKpis: 'لا توجد مؤشرات في هذه الفئة.',
  frequencyLabel: 'التكرار',
  frequency: {
    monthly: 'شهري',
    termly: 'فصلي',
    annual: 'سنوي',
  },
  status: {
    onTarget: 'ضمن الهدف',
    belowTarget: 'دون الهدف',
  },
  owner: 'المسؤول',
  columns: {
    name: 'المؤشر',
    latest: 'الأحدث',
    target: 'الهدف',
    benchmark: 'المعيار المرجعي',
    gap: 'الفارق عن الهدف',
    status: 'الحالة',
  },
  previous: 'السابق',
  selectKpi: 'اختر مؤشرا',
  trendTitle: 'الاتجاه حسب الفترة',
  trendDescription: 'يمثل كل عمود فترة إعداد تقارير، وتظهر القيم أسفل الأعمدة.',
  benchmarksCaption: 'أحدث القيم مقارنة بالأهداف والمعايير المرجعية الخارجية',
  askTitle: 'اسأل بياناتك',
  askDescription: 'اختر سؤالا لعرض إجابة تجريبية. تبقى الرسوم البيانية تجريبية حتى يتم ربط مصادر البيانات.',
  sampleAnswer: 'إجابة تجريبية',
  pickQuestion: 'اختر سؤالا لعرض إجابته.',
}
