'use client'

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { InstitutionForm } from '@/features/settings/components/institution-form'
import { PrivacySettings } from '@/features/settings/components/privacy-settings'
import { NotificationSettingsForm } from '@/features/settings/components/notification-settings'
import { ProfileForm } from '@/features/settings/components/profile-form'
import { RolesMatrix } from '@/features/settings/components/roles-matrix'
import { useI18n } from '@/lib/i18n/i18n-context'

export function SettingsView() {
  const { dict } = useI18n()
  const tabs = dict.settings.tabs

  return (
    <Tabs defaultValue="profile">
      <TabsList variant="line" className="flex-wrap">
        <TabsTrigger value="profile">{tabs.profile}</TabsTrigger>
        <TabsTrigger value="institution">{tabs.institution}</TabsTrigger>
        <TabsTrigger value="notifications">{tabs.notifications}</TabsTrigger>
        <TabsTrigger value="access">{tabs.access}</TabsTrigger>
        <TabsTrigger value="privacy">{tabs.privacy}</TabsTrigger>
      </TabsList>
      <TabsContent value="profile" className="pt-6">
        <ProfileForm />
      </TabsContent>
      <TabsContent value="institution" className="pt-6">
        <InstitutionForm />
      </TabsContent>
      <TabsContent value="notifications" className="pt-6">
        <NotificationSettingsForm />
      </TabsContent>
      <TabsContent value="access" className="pt-6">
        <RolesMatrix />
      </TabsContent>
      <TabsContent value="privacy" className="pt-6">
        <PrivacySettings />
      </TabsContent>
    </Tabs>
  )
}
