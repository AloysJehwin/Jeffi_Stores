import ToolShell, { toolMetadata } from '../ToolShell'
import MarginCalculator from '../MarginCalculator'

export const generateMetadata = () => toolMetadata('margin')

export default function Page() {
  return (
    <ToolShell toolKey="margin">
      <MarginCalculator />
    </ToolShell>
  )
}
