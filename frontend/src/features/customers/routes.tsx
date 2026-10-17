/** Customer screens, loaded as one chunk and guarded by the permission the API requires. */
import { RequirePermission } from '@/components/RequirePermission'

import { CustomerPage } from './CustomerPage'
import { CustomersPage } from './CustomersPage'

export const CustomersRoute = () => (
  <RequirePermission permission="crm.view">
    <CustomersPage />
  </RequirePermission>
)

export const CustomerRoute = () => (
  <RequirePermission permission="crm.view">
    <CustomerPage />
  </RequirePermission>
)
