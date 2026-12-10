import { NavLink, Outlet } from 'react-router-dom'
import { IconDownload } from '../components/icons'
import './AppShell.css'

export function AppShell() {
  return (
    <div className="app-shell">
      <aside className="app-shell__sidebar" aria-label="Primary">
        <div className="app-shell__brand">
          <span className="app-shell__mark" aria-hidden="true" />
          <div>
            <div className="app-shell__product">RevalERP</div>
            <div className="app-shell__product-sub">BRD tools</div>
          </div>
        </div>
        <nav className="app-shell__nav">
          <NavLink
            to="/new-run"
            className={({ isActive }) =>
              isActive ? 'app-shell__link is-active' : 'app-shell__link'
            }
          >
            <IconDownload />
            <span>New run</span>
          </NavLink>
        </nav>
      </aside>
      <div className="app-shell__main">
        <Outlet />
      </div>
    </div>
  )
}
