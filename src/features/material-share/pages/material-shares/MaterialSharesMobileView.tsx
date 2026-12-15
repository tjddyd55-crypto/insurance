import { MaterialSharesListBody } from './MaterialSharesListBody'
import type { MaterialSharesViewProps } from './materialSharesViewProps'

export default function MaterialSharesMobileView(props: MaterialSharesViewProps) {
  return <MaterialSharesListBody {...props} platformClass="material-shares-page--mobile" />
}