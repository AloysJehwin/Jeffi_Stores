import ToolShell, { toolMetadata } from '../ToolShell'
import GstCalculator from '../GstCalculator'

export const generateMetadata = () => toolMetadata('gst')

export default function Page() {
  return (
    <ToolShell toolKey="gst">
      <GstCalculator />
    </ToolShell>
  )
}
