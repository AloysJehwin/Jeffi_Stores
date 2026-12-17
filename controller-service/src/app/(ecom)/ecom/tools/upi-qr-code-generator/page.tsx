import ToolShell, { toolMetadata } from '../ToolShell'
import QrMaker from '../QrMaker'

export const generateMetadata = () => toolMetadata('qr')

export default function Page() {
  return (
    <ToolShell toolKey="qr">
      <QrMaker />
    </ToolShell>
  )
}
