/** Quote and work order screens, loaded as one chunk and guarded by the permissions the API requires. */
import { RequirePermission } from '@/components/RequirePermission'

import { NewQuotePage, QuotePage, QuotesPage } from './QuotePages'
import { NewWorkOrderPage, WorkOrderPage, WorkOrdersPage } from './WorkOrderPages'

export const QuotesRoute = () => (
  <RequirePermission permission="quotes.view">
    <QuotesPage />
  </RequirePermission>
)

export const NewQuoteRoute = () => (
  <RequirePermission permission="quotes.manage">
    <NewQuotePage />
  </RequirePermission>
)

export const QuoteRoute = () => (
  <RequirePermission permission="quotes.view">
    <QuotePage />
  </RequirePermission>
)

export const WorkOrdersRoute = () => (
  <RequirePermission permission="work_orders.view">
    <WorkOrdersPage />
  </RequirePermission>
)

export const NewWorkOrderRoute = () => (
  <RequirePermission permission="work_orders.manage">
    <NewWorkOrderPage />
  </RequirePermission>
)

export const WorkOrderRoute = () => (
  <RequirePermission permission="work_orders.view">
    <WorkOrderPage />
  </RequirePermission>
)
