export const enVendors = {
  title: 'Vendors',
  description: 'Suppliers and service providers, with their risk rating, due diligence status and review dates.',
  summary: {
    total: 'Vendors',
    overdueReview: 'Reviews overdue',
    expiredDiligence: 'Due diligence expired',
  },
  columns: {
    vendor: 'Vendor',
    service: 'Service',
    risk: 'Risk',
    dueDiligence: 'Due diligence',
    contractEnd: 'Contract ends',
    nextReview: 'Next review',
    owner: 'Owner',
  },
  risk: {
    low: 'Low',
    medium: 'Medium',
    high: 'High',
  },
  diligence: {
    complete: 'Complete',
    pending: 'Pending',
    expired: 'Expired',
  },
  review: {
    current: 'Current',
    reviewDue: 'Review due soon',
    overdue: 'Overdue',
  },
}
