import { StatusBadge } from '@/components/shared/status-badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import type { CloOutcome, PeoStatement, PloOutcome } from '@/features/outcomes/types'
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

export function PeoTable({ peos }: { peos: PeoStatement[] }) {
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
            </TableRow>
          </TableHeader>
          <TableBody>
            {peos.map((peo) => (
              <TableRow key={peo.code}>
                <TableCell className="font-mono text-xs">{peo.code}</TableCell>
                <TableCell className="whitespace-normal">{peo.statement}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}

export function PloTable({ plos }: { plos: PloOutcome[] }) {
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
              <TableHead className="text-end">{copy.target}</TableHead>
              <TableHead className="text-end">{copy.attainment}</TableHead>
              <TableHead>{copy.bloom}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {plos.map((plo) => {
              const met = plo.attainment >= plo.target
              return (
                <TableRow key={plo.code}>
                  <TableCell className="font-mono text-xs">{plo.code}</TableCell>
                  <TableCell className="whitespace-normal">{plo.statement}</TableCell>
                  <TableCell className="text-end tabular-nums">{`${plo.target}%`}</TableCell>
                  <TableCell className="text-end">
                    <StatusBadge tone={met ? 'success' : 'danger'}>{`${plo.attainment}%`}</StatusBadge>
                  </TableCell>
                  <TableCell>{plo.bloom}</TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}

export function CloTable({ clos }: { clos: CloOutcome[] }) {
  const { dict } = useI18n()
  const copy = dict.outcomes.clo

  return (
    <div className="space-y-4">
      <SectionIntro title={copy.title} description={copy.description} />
      {clos.length === 0 ? (
        <p className="text-sm text-muted-foreground">{copy.noCourse}</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{copy.course}</TableHead>
                <TableHead>{copy.code}</TableHead>
                <TableHead>{copy.statement}</TableHead>
                <TableHead>{copy.linkedPlos}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {clos.map((clo) => (
                <TableRow key={clo.id}>
                  <TableCell>{clo.courseCode}</TableCell>
                  <TableCell className="font-mono text-xs">{clo.code}</TableCell>
                  <TableCell className="whitespace-normal">{clo.statement}</TableCell>
                  <TableCell className="font-mono text-xs">{linkedPloCodes(clo).join(', ')}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  )
}
