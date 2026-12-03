'use client'

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { MockReview } from '@/features/accreditation/components/mock-review'
import { SelfStudyEditor } from '@/features/accreditation/components/self-study-editor'
import { StandardsTree } from '@/features/accreditation/components/standards-tree'
import type { Framework } from '@/features/accreditation/types'
import { useEffectiveCriteria } from '@/features/accreditation/use-effective-criteria'
import { useI18n } from '@/lib/i18n/i18n-context'

export function FrameworkDetail({ framework }: { framework: Framework }) {
  const { dict } = useI18n()
  const tabs = dict.accreditation.detail.tabs
  const criteria = useEffectiveCriteria(framework.criteria)

  return (
    <Tabs defaultValue="standards">
      <TabsList variant="line" className="flex-wrap">
        <TabsTrigger value="standards">{tabs.standards}</TabsTrigger>
        <TabsTrigger value="self-study">{tabs.selfStudy}</TabsTrigger>
        <TabsTrigger value="review">{tabs.review}</TabsTrigger>
      </TabsList>
      <TabsContent value="standards" className="pt-6">
        <StandardsTree framework={framework} />
      </TabsContent>
      <TabsContent value="self-study" className="pt-6">
        <SelfStudyEditor criteria={criteria} />
      </TabsContent>
      <TabsContent value="review" className="pt-6">
        <MockReview criteria={criteria} />
      </TabsContent>
    </Tabs>
  )
}
