import type { enVendors } from '../en/vendors'

export const arVendors: typeof enVendors = {
  title: 'الموردون',
  description: 'مزودو الخدمات والموردون مع تقييم المخاطر وحالة العناية الواجبة وتواريخ المراجعة.',
  sampleNotice: 'بيانات الموردين تجريبية. تبقى التعديلات في هذه الجلسة حتى يتم ربط الخادم.',
  summary: {
    total: 'الموردون',
    overdueReview: 'مراجعات متأخرة',
    expiredDiligence: 'العناية الواجبة منتهية',
  },
  columns: {
    vendor: 'المورد',
    service: 'الخدمة',
    risk: 'المخاطر',
    dueDiligence: 'العناية الواجبة',
    contractEnd: 'انتهاء العقد',
    nextReview: 'المراجعة القادمة',
    owner: 'المسؤول',
  },
  risk: {
    low: 'منخفضة',
    medium: 'متوسطة',
    high: 'مرتفعة',
  },
  diligence: {
    complete: 'مكتملة',
    pending: 'قيد الإجراء',
    expired: 'منتهية',
  },
  review: {
    current: 'سارية',
    reviewDue: 'تستحق المراجعة قريباً',
    overdue: 'متأخرة',
  },
}
