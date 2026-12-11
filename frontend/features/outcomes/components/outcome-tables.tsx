import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { AttainmentBadge } from '@/features/outcomes/components/attainment-badge'
import type { CloOutcome, CourseOffering, PeoStatement, PloOutcome } from '@/features/outcomes/types'
import { linkedPloCodes } from '@/features/outcomes/utils'
import { useI18n } from '@/lib/i18n/i18n-context'

export function SectionIntro({ title, description }: { title: string; description: string }) {
  return (
    <div className="space-y-1">
      <h3 className="font-medium">{title}</h3>
      <p className="text-sm leading-relaxed text-muted-foreground">{description}</p>
    </div>
  )
}

function EditButton({ code, onClick }: { code: string; onClick: () => void }) {
  const { dict, format } = useI18n()
  return (
    <Button type="button" variant="ghost" size="sm" aria-label={format(dict.outcomes.edit.actionFor, { code })} onClick={onClick}>
      {dict.outcomes.edit.action}
    </Button>
  )
}

/** Phase 11: `onEdit` (Edit right, programme in scope) adds an edit button to each row. */
export function PeoTable({ peos, onEdit }: { peos: PeoStatement[]; onEdit?: (peo: PeoStatement) => void }) {
  const { dict } = useI18n()
  const copy = dict.outcomes.peo
  return (
    <div className="space-y-4">
      <SectionIntro title={copy.title} description={copy.description} />
      <div className="overflow-x-auto rounded-lg border border-border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{copy.code}</TableHead>
              <TableHead>{copy.statement}</TableHead>
              {onEdit && <TableHead><span className="sr-only">{dict.outcomes.edit.action}</span></TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {peos.map((peo) => (
              <TableRow key={peo.code}>
                <TableCell className="font-mono text-xs">{peo.code}</TableCell>
                <TableCell className="whitespace-normal">{peo.statement}</TableCell>
                {onEdit && <TableCell className="text-end">{peo.id && <EditButton code={peo.code} onClick={() => onEdit(peo)} />}</TableCell>}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}

export function PloTable({ plos, onEdit }: { plos: PloOutcome[]; onEdit?: (plo: PloOutcome) => void }) {
  const { dict } = useI18n()
  const copy = dict.outcomes.plo
  return (
    <div className="space-y-4">
      <SectionIntro title={copy.title} description={copy.description} />
      <div className="overflow-x-auto rounded-lg border border-border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{copy.code}</TableHead>
              <TableHead>{copy.statement}</TableHead>
              <TableHead>{copy.bloom}</TableHead>
              <TableHead>{copy.peos}</TableHead>
              <TableHead className="text-end">{copy.target}</TableHead>
              <TableHead className="text-end">{copy.attainment}</TableHead>
              {onEdit && <TableHead><span className="sr-only">{dict.outcomes.edit.action}</span></TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {plos.map((plo) => (
              <TableRow key={plo.code}>
                <TableCell className="font-mono text-xs">{plo.code}</TableCell>
                <TableCell className="min-w-64 whitespace-normal">{plo.statement}</TableCell>
                <TableCell>{dict.outcomes.bloom[plo.bloom]}</TableCell>
                <TableCell className="font-mono text-xs">{plo.peos.join(', ')}</TableCell>
                <TableCell className="text-end tabular-nums">{`${plo.target}%`}</TableCell>
                <TableCell className="text-end">
                  <AttainmentBadge value={plo.attainment} attained={plo.attained} />
                </TableCell>
                {onEdit && <TableCell className="text-end"><EditButton code={plo.code} onClick={() => onEdit(plo)} /></TableCell>}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}

export function CloTable({
  courses,
  onEdit,
}: {
  courses: CourseOffering[]
  /** Returns the edit handler for a course the person may change, or undefined. */
  onEdit?: (course: CourseOffering) => ((clo: CloOutcome) => void) | undefined
}) {
  const { dict } = useI18n()
  const copy = dict.outcomes.clo
  return (
    <div className="space-y-4">
      <SectionIntro title={copy.title} description={copy.description} />
      <div className="overflow-x-auto rounded-lg border border-border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{copy.course}</TableHead>
              <TableHead>{copy.code}</TableHead>
              <TableHead>{copy.statement}</TableHead>
              <TableHead>{copy.linkedPlos}</TableHead>
              <TableHead className="text-end">{copy.target}</TableHead>
              <TableHead className="text-end">{copy.students}</TableHead>
              <TableHead className="text-end">{copy.attainment}</TableHead>
              {onEdit && <TableHead><span className="sr-only">{dict.outcomes.edit.action}</span></TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {courses.flatMap((course) =>
              course.clos.map((clo) => (
                <TableRow key={clo.id}>
                  <TableCell className="whitespace-nowrap">
                    <span className="font-mono text-xs">{course.code}</span>
                    <span className="block text-xs text-muted-foreground">{course.term}</span>
                  </TableCell>
                  <TableCell className="font-mono text-xs">{clo.code}</TableCell>
                  <TableCell className="min-w-64 whitespace-normal">{clo.statement}</TableCell>
                  <TableCell className="font-mono text-xs">{linkedPloCodes(clo).join(', ')}</TableCell>
                  <TableCell className="text-end tabular-nums">{`${clo.target}%`}</TableCell>
                  <TableCell className="text-end tabular-nums">{clo.students}</TableCell>
                  <TableCell className="text-end">
                    <AttainmentBadge value={clo.attainment} attained={clo.attained} />
                  </TableCell>
                  {onEdit && (
                    <TableCell className="text-end">
                      {(() => {
                        const edit = onEdit(course)
                        return edit && <EditButton code={`${course.code} ${clo.code}`} onClick={() => edit(clo)} />
                      })()}
                    </TableCell>
                  )}
                </TableRow>
              )),
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}
