'use client'

import { useState } from 'react'
import { EmptyState } from '@/components/shared/empty-state'
import { ErrorState } from '@/components/shared/error-state'
import { NativeSelect } from '@/components/shared/native-select'
import { ReadOnlyNotice } from '@/components/shared/read-only-notice'
import { Label } from '@/components/ui/label'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useSession } from '@/features/auth/session-context'
import { AttainmentView } from '@/features/outcomes/components/attainment-view'
import { InstructorsPanel } from '@/features/outcomes/components/instructors-panel'
import { MappingMatrix } from '@/features/outcomes/components/mapping-matrix'
import { MarksImport } from '@/features/outcomes/components/marks-import'
import { MoodleCoursePanel } from '@/features/moodle/components/moodle-course-panel'
import { OutcomeEditDialog, type OutcomeEditTarget } from '@/features/outcomes/components/outcome-edit-dialog'
import { CloTable, PeoTable, PloTable } from '@/features/outcomes/components/outcome-tables'
import { TermsPanel } from '@/features/outcomes/components/terms-panel'
import type { CloOutcome, CourseOffering } from '@/features/outcomes/types'
import { useOutcomes } from '@/features/outcomes/use-outcomes'
import { usePermissions } from '@/lib/hooks/use-permissions'
import { useScope } from '@/lib/hooks/use-scope'
import { useI18n } from '@/lib/i18n/i18n-context'

/** Outcomes come only from the university's live records (phase 7); without a session there is nothing to show. */
export function OutcomesView() {
  const { dict } = useI18n()
  const session = useSession()
  if (!session) return <EmptyState title={dict.outcomes.signedOut.title} description={dict.outcomes.signedOut.description} />
  return <LiveOutcomes />
}

function LiveOutcomes() {
  const { dict, format } = useI18n()
  const copy = dict.outcomes
  const { canEdit, canReview, canAdminister } = usePermissions()
  const { changesCourse, changesProgram, ready: scopeReady } = useScope()
  const data = useOutcomes()
  const { detail } = data
  const [editing, setEditing] = useState<OutcomeEditTarget | null>(null)

  if (data.state === 'error') return <ErrorState onRetry={() => void data.reload()} />
  if (data.state === 'ready' && data.programs.length === 0) {
    return <EmptyState title={copy.empty.title} description={copy.empty.description} />
  }
  if (!detail) {
    return (
      <p aria-busy="true" className="text-sm text-muted-foreground">
        {dict.common.loading}
      </p>
    )
  }

  const editsProgram = canEdit && changesProgram(detail.id)
  const editCourse = (course: CourseOffering) =>
    canEdit && changesCourse(course.id) ? (clo: CloOutcome) => setEditing({ kind: 'clos', id: clo.id, code: `${course.code} ${clo.code}`, statement: clo.statement, target: clo.target }) : undefined

  return (
    <div className="space-y-4" aria-busy={data.state === 'loading' || undefined}>
      {!canEdit && <ReadOnlyNotice />}
      <div className="flex flex-wrap items-end justify-between gap-3">
        {data.programs.length > 1 ? (
          <div className="w-full max-w-sm space-y-2">
            <Label htmlFor="outcomes-program">{copy.program}</Label>
            <NativeSelect id="outcomes-program" value={data.programId ?? ''} onChange={(event) => void data.selectProgram(event.target.value)}>
              {data.programs.map((program) => (
                <option key={program.id} value={program.id}>
                  {program.name}
                </option>
              ))}
            </NativeSelect>
          </div>
        ) : (
          <p className="font-medium">{detail.name}</p>
        )}
        <p className="text-sm text-muted-foreground">{format(copy.passThreshold, { threshold: detail.passThreshold })}</p>
      </div>
      <Tabs defaultValue="plo">
        <TabsList variant="line" className="flex-wrap">
          <TabsTrigger value="peo">{copy.tabs.peo}</TabsTrigger>
          <TabsTrigger value="plo">{copy.tabs.plo}</TabsTrigger>
          <TabsTrigger value="clo">{copy.tabs.clo}</TabsTrigger>
          <TabsTrigger value="mapping">{copy.tabs.mapping}</TabsTrigger>
          <TabsTrigger value="attainment">{copy.tabs.attainment}</TabsTrigger>
          <TabsTrigger value="marks">{copy.tabs.marks}</TabsTrigger>
          <TabsTrigger value="moodle">{dict.moodle.tab}</TabsTrigger>
          <TabsTrigger value="instructors">{copy.tabs.instructors}</TabsTrigger>
          <TabsTrigger value="terms">{copy.tabs.terms}</TabsTrigger>
        </TabsList>
        <TabsContent value="peo" className="pt-4">
          <PeoTable peos={detail.peos} onEdit={editsProgram ? (peo) => peo.id && setEditing({ kind: 'peos', id: peo.id, code: peo.code, statement: peo.statement }) : undefined} />
        </TabsContent>
        <TabsContent value="plo" className="pt-4">
          <PloTable plos={detail.plos} onEdit={editsProgram ? (plo) => setEditing({ kind: 'plos', id: plo.id, code: plo.code, statement: plo.statement, target: plo.target }) : undefined} />
        </TabsContent>
        <TabsContent value="clo" className="pt-4">
          <CloTable courses={detail.courses} onEdit={canEdit ? editCourse : undefined} />
        </TabsContent>
        <TabsContent value="mapping" className="pt-4">
          <MappingMatrix
            courses={detail.courses}
            plos={detail.plos}
            disabled={!canEdit}
            editable={changesCourse}
            onChange={data.setMapping}
          />
        </TabsContent>
        <TabsContent value="attainment" className="pt-4">
          <AttainmentView courses={detail.courses} plos={detail.plos} trend={detail.trend} />
        </TabsContent>
        <TabsContent value="marks" className="pt-4">
          <MarksImport
            key={`${detail.id}-${scopeReady}`}
            courses={detail.courses.filter((course) => changesCourse(course.id))}
            passThreshold={detail.passThreshold}
            disabled={!canEdit}
            onImport={data.importMarks}
          />
        </TabsContent>
        <TabsContent value="moodle" className="pt-4">
          <MoodleCoursePanel key={`${detail.id}-${scopeReady}`} courses={canEdit ? detail.courses.filter((course) => changesCourse(course.id)) : []} disabled={!canEdit} />
        </TabsContent>
        <TabsContent value="instructors" className="pt-4">
          <InstructorsPanel courses={detail.courses} canAssign={canReview && detail.courses.some((c) => changesCourse(c.id))} onAssign={data.setInstructor} />
        </TabsContent>
        <TabsContent value="terms" className="pt-4">
          <TermsPanel canAdminister={canAdminister} />
        </TabsContent>
      </Tabs>
      {editing && (
        <OutcomeEditDialog outcome={editing} onOpenChange={(open) => !open && setEditing(null)} onSave={(outcome, patch) => data.editOutcome(outcome.kind, outcome.id, patch)} />
      )}
    </div>
  )
}
