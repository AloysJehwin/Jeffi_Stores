import ToolShell, { toolMetadata } from '../ToolShell'
import InvoiceGenerator from '../InvoiceGenerator'

export const generateMetadata = () => toolMetadata('invoice')

export default function Page() {
  return (
    <ToolShell toolKey="invoice">
      <InvoiceGenerator />
    </ToolShell>
  )
}
