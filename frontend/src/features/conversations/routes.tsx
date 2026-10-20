/** Chat interno, carregado sob demanda e protegido pela permissão que a API exige. */
import { RequirePermission } from '@/components/RequirePermission'

import { ConversationsPage } from './ConversationsPage'

export const ConversationsRoute = () => (
  <RequirePermission permission="conversations.view">
    <ConversationsPage />
  </RequirePermission>
)
