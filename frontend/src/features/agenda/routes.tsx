/** Rotas da agenda carregadas sob demanda e protegidas pela permissão que a API exige. */
import { RequirePermission } from '@/components/RequirePermission'

import { ConfirmationsPage } from './ConfirmationsPage'

export const ConfirmationsRoute = () => (
  <RequirePermission permission="scheduling.manage">
    <ConfirmationsPage />
  </RequirePermission>
)
