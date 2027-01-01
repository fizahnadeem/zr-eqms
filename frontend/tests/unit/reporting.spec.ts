import { expect, test } from '@playwright/test'
import { auditQuery } from '@/features/admin/components/audit-log-panel'
import { toCsv } from '@/lib/csv'
import { dictionaries } from '@/lib/i18n/dictionaries'

test.describe('dashboard and reporting (phase 11, slice 4)', () => {
  test('demo CSV cells that look like formulas open as text, like the server exports', () => {
    const csv = toCsv([{ name: '=HYPERLINK("http://x")' }, { name: '+44 20' }, { name: 'Amal' }], [{ header: 'name', value: (row) => row.name }])
    expect(csv.split('\n')).toEqual(['name', `"'=HYPERLINK(""http://x"")"`, "'+44 20", 'Amal'])
  })

  test('CSV cells with a carriage return are quoted, so a lone \\r cannot start a new row (I4)', () => {
    const csv = toCsv([{ name: 'a\rb' }, { name: 'a\r\nb' }, { name: '\rx' }, { name: 'plain' }], [{ header: 'name', value: (row) => row.name }])
    expect(csv).toBe(['name', '"a\rb"', '"a\r\nb"', `"'\rx"`, 'plain'].join('\n'))
  })

  test('audit filters become query parameters, and empty ones are left out', () => {
    expect(auditQuery({ action: '', actor: ' ', from: '', to: '' })).toBe('')
    expect(auditQuery({ action: 'userInvited', actor: ' Amal ', from: '2026-12-01', to: '2026-12-09' }, 'abc', 50)).toBe(
      '?action=userInvited&actor=Amal&from=2026-12-01&to=2026-12-09&before=abc&limit=50',
    )
  })

  test('dashboard, audit log, export and invoice words exist in every language', () => {
    for (const dict of Object.values(dictionaries)) {
      expect(Object.keys(dict.dashboard.deadlines.kinds).sort()).toEqual(['action', 'audit', 'expiry', 'survey', 'visit'])
      expect(dict.dashboard.readiness.awaitingReview).toContain('{count}')
      expect(dict.dashboard.comparison.noMarks).toContain('{programs}')
      expect(dict.admin.auditLog.filters.apply).toBeTruthy()
      expect(dict.admin.auditLog.loadMore).toBeTruthy()
      expect(dict.admin.exports.serverNote).toBeTruthy()
      expect(dict.admin.auditLog.actions.dataExported).toBeTruthy()
      expect(dict.plan.invoice.payment).toContain('{email}')
      expect(dict.plan.invoice.line).toContain('{plan}')
    }
  })
})
