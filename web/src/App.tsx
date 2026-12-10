import { Navigate, Route, Routes } from 'react-router-dom'
import { AppShell } from './layout/AppShell'
import { BrdDownloaderPage } from './pages/BrdDownloaderPage'
import { BrdServiceProvider, useBrdService } from './services/BrdServiceContext'

function NewRunRoute() {
  const service = useBrdService()
  return <BrdDownloaderPage service={service} />
}

export default function App() {
  return (
    <BrdServiceProvider>
      <Routes>
        <Route element={<AppShell />}>
          <Route index element={<Navigate to="/new-run" replace />} />
          <Route path="new-run" element={<NewRunRoute />} />
        </Route>
      </Routes>
    </BrdServiceProvider>
  )
}
