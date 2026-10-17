/** Settings screens, loaded as one chunk and each guarded by the permission the API requires. */
import { RequirePermission } from '@/components/RequirePermission'

import { CompanyPage } from './CompanyPage'
import { ProfessionalPage } from './ProfessionalPage'
import { ProfessionalsPage } from './ProfessionalsPage'
import { ServicesPage } from './ServicesPage'
import { TeamPage } from './TeamPage'
import { TimeOffPage } from './TimeOffPage'

export { SettingsIndex, SettingsLayout } from './SettingsLayout'

export const ServicesRoute = () => (
  <RequirePermission permission="scheduling.configure">
    <ServicesPage />
  </RequirePermission>
)

export const ProfessionalsRoute = () => (
  <RequirePermission permission="scheduling.configure">
    <ProfessionalsPage />
  </RequirePermission>
)

export const ProfessionalRoute = () => (
  <RequirePermission permission="scheduling.configure">
    <ProfessionalPage />
  </RequirePermission>
)

export const TimeOffRoute = () => (
  <RequirePermission permission="scheduling.manage">
    <TimeOffPage />
  </RequirePermission>
)

export const TeamRoute = () => (
  <RequirePermission permission="members.view">
    <TeamPage />
  </RequirePermission>
)

export const CompanyRoute = () => (
  <RequirePermission permission="tenant.manage">
    <CompanyPage />
  </RequirePermission>
)
