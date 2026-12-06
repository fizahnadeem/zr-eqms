'use client'

import { EmptyState } from '@/components/shared/empty-state'
import { ErrorState } from '@/components/shared/error-state'
import { NativeSelect } from '@/components/shared/native-select'
import { ReadOnlyNotice } from '@/components/shared/read-only-notice'
import { Label } from '@/components/ui/label'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { CurriculumPanel } from '@/features/academics/components/curriculum-panel'
import { EarlyWarningsPanel } from '@/features/academics/components/early-warnings-panel'
import { FacultyPanel } from '@/features/academics/components/faculty-panel'
import { QuestionBank } from '@/features/academics/components/question-bank'
import { RubricsPanel } from '@/features/academics/components/rubrics-panel'
import { useAcademics } from '@/features/academics/use-academics'
import { useSession } from '@/features/auth/session-context'
import { usePermissions } from '@/lib/hooks/use-permissions'
import { useI18n } from '@/lib/i18n/i18n-context'

/** Academics come only from the university's live records (phase 10); without a session there is nothing to show. */
export function AcademicsView() {
  const { dict } = useI18n()
  const session = useSession()
  if (!session) return <EmptyState title={dict.academics.signedOut.title} description={dict.academics.signedOut.description} />
  return <LiveAcademics />
}

function LiveAcademics() {
  const { dict } = useI18n()
  const copy = dict.academics
  const permissions = usePermissions()
  const seesQuestions = permissions.role !== 'externalReviewer'
  const academics = useAcademics({ questions: seesQuestions, warnings: permissions.canReview })
  const { data } = academics

  if (academics.state === 'error') return <ErrorState onRetry={() => void academics.reload()} />
  if (academics.state === 'ready' && academics.programs.length === 0) {
    return <EmptyState title={copy.empty.title} description={copy.empty.description} />
  }
  if (!data) {
    return (
      <p aria-busy="true" className="text-sm text-muted-foreground">
        {dict.common.loading}
      </p>
    )
  }
  const refresh = academics.refresh

  return (
    <div className="space-y-4" aria-busy={academics.state === 'loading' || undefined}>
      {!permissions.canEdit && <ReadOnlyNotice />}
      {academics.programs.length > 1 ? (
        <div className="w-full max-w-sm space-y-2">
          <Label htmlFor="academics-program">{copy.program}</Label>
          <NativeSelect
            id="academics-program"
            value={academics.programId ?? ''}
            onChange={(event) => void academics.selectProgram(event.target.value)}
          >
            {academics.programs.map((program) => (
              <option key={program.id} value={program.id}>
                {program.name}
              </option>
            ))}
          </NativeSelect>
        </div>
      ) : (
        <p className="font-medium">{data.detail.name}</p>
      )}
      <Tabs defaultValue="curriculum">
        <TabsList variant="line" className="flex-wrap">
          <TabsTrigger value="curriculum">{copy.tabs.curriculum}</TabsTrigger>
          {seesQuestions && <TabsTrigger value="questions">{copy.tabs.questionBank}</TabsTrigger>}
          <TabsTrigger value="rubrics">{copy.tabs.rubrics}</TabsTrigger>
          <TabsTrigger value="faculty">{copy.tabs.faculty}</TabsTrigger>
          <TabsTrigger value="warnings">{copy.tabs.warnings}</TabsTrigger>
        </TabsList>
        <TabsContent value="curriculum" className="pt-4">
          <CurriculumPanel programId={data.detail.id} versions={data.curriculum} onChanged={refresh} />
        </TabsContent>
        {seesQuestions && (
          <TabsContent value="questions" className="pt-4">
            <QuestionBank courses={data.detail.courses} questions={data.questions} onChanged={refresh} />
          </TabsContent>
        )}
        <TabsContent value="rubrics" className="pt-4">
          <RubricsPanel courses={data.detail.courses} rubrics={data.rubrics} onChanged={refresh} />
        </TabsContent>
        <TabsContent value="faculty" className="pt-4">
          <FacultyPanel profiles={academics.faculty} me={academics.me} onChanged={refresh} />
        </TabsContent>
        <TabsContent value="warnings" className="pt-4">
          <EarlyWarningsPanel programId={data.detail.id} warnings={data.warnings} />
        </TabsContent>
      </Tabs>
    </div>
  )
}
