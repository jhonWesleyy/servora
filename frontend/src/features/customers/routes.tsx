/** Telas de clientes, num pacote carregado sob demanda e protegidas pela permissão que a API exige. */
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
