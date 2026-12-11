import { staticParams } from '../../../lib/universe'

// rotas antigas /ewav/<TICKER>/: páginas que redirecionam para /ewave/<TICKER>/
export const dynamicParams = false
export function generateStaticParams() {
  return staticParams('ewave')
}
import FnRedirect from '@/components/fn/FnRedirect'
export default function Page() { return <FnRedirect from="ewav" to="ewave" /> }
