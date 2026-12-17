import ToolShell, { toolMetadata } from '../ToolShell'
import PolicyGenerator from '../PolicyGenerator'

export const generateMetadata = () => toolMetadata('policy')

export default function Page() {
  return (
    <ToolShell toolKey="policy">
      <PolicyGenerator />
    </ToolShell>
  )
}
