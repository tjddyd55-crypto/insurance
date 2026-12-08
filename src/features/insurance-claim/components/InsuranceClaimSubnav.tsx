import { NavLink } from 'react-router-dom'

function subnavLinkClass(isActive: boolean): string {
  return `filter-button insurance-claim-subnav__link${isActive ? ' filter-button--workspace-active' : ''}`
}

export default function InsuranceClaimSubnav() {
  return (
    <nav className="insurance-claim-subnav" aria-label="보험청구">
      <NavLink
        to="/insurance-claim/new"
        className={({ isActive }) => subnavLinkClass(isActive)}
        end
      >
        신규 청구
      </NavLink>
      <NavLink
        to="/insurance-claim/requests"
        className={({ isActive }) => subnavLinkClass(isActive)}

      >
        청구내역
      </NavLink>
    </nav>
  )
}
