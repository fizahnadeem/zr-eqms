'use client'

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { CurriculumVersions } from '@/features/academics/components/curriculum-versions'
import { EarlyWarningsTable } from '@/features/academics/components/early-warnings-table'
import { FacultyProfiles } from '@/features/academics/components/faculty-profiles'
import { QuestionBank } from '@/features/academics/components/question-bank'
import { RubricsPanel } from '@/features/academics/components/rubrics-panel'
import type {
  BankQuestion,
  CurriculumVersion,
  EarlyWarning,
  FacultyProfile,
  Rubric,
} from '@/features/academics/types'
import { useI18n } from '@/lib/i18n/i18n-context'

interface AcademicsViewProps {
  curriculum: CurriculumVersion[]
  questions: BankQuestion[]
  rubrics: Rubric[]
  faculty: FacultyProfile[]
  warnings: EarlyWarning[]
}

export function AcademicsView({ curriculum, questions, rubrics, faculty, warnings }: AcademicsViewProps) {
  const { dict } = useI18n()

  return (
    <Tabs defaultValue="curriculum">
      <TabsList variant="line" className="flex-wrap">
        <TabsTrigger value="curriculum">{dict.academics.tabs.curriculum}</TabsTrigger>
        <TabsTrigger value="question-bank">{dict.academics.tabs.questionBank}</TabsTrigger>
        <TabsTrigger value="rubrics">{dict.academics.tabs.rubrics}</TabsTrigger>
        <TabsTrigger value="faculty">{dict.academics.tabs.faculty}</TabsTrigger>
        <TabsTrigger value="warnings">{dict.academics.tabs.warnings}</TabsTrigger>
      </TabsList>
      <TabsContent value="curriculum" className="pt-4">
        <CurriculumVersions versions={curriculum} />
      </TabsContent>
      <TabsContent value="question-bank" className="pt-4">
        <QuestionBank questions={questions} />
      </TabsContent>
      <TabsContent value="rubrics" className="pt-4">
        <RubricsPanel rubrics={rubrics} />
      </TabsContent>
      <TabsContent value="faculty" className="pt-4">
        <FacultyProfiles profiles={faculty} />
      </TabsContent>
      <TabsContent value="warnings" className="pt-4">
        <EarlyWarningsTable warnings={warnings} />
      </TabsContent>
    </Tabs>
  )
}
