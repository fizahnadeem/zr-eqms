import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useI18n } from '@/lib/i18n/i18n-context'
import { canAdminister, canApprove, canEdit, canReview, ROLE_IDS } from '@/lib/permissions'

export function RolesMatrix() {
  const { dict } = useI18n()
  const copy = dict.settings.access

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h3 className="font-medium">{copy.title}</h3>
        <p className="text-sm leading-relaxed text-muted-foreground">{copy.description}</p>
      </div>
      <div className="overflow-x-auto rounded-lg border border-border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{copy.role}</TableHead>
              <TableHead>{copy.canEdit}</TableHead>
              <TableHead>{copy.canApprove}</TableHead>
              <TableHead>{copy.canReview}</TableHead>
              <TableHead>{copy.canAdminister}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {ROLE_IDS.map((role) => (
              <TableRow key={role}>
                <TableCell className="font-medium">{copy.roles[role]}</TableCell>
                <TableCell>{canEdit(role) ? copy.yes : copy.no}</TableCell>
                <TableCell>{canApprove(role) ? copy.yes : copy.no}</TableCell>
                <TableCell>{canReview(role) ? copy.yes : copy.no}</TableCell>
                <TableCell>{canAdminister(role) ? copy.yes : copy.no}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}
