import { useAuth } from '../../auth/AuthProvider'
import { MaterialShareSettingsPanel } from './MaterialShareSettingsPanel'

export default function AdminMaterialShareSettingsPage() {
  const { token, user } = useAuth()

  if (user?.role !== 'SUPER_ADMIN') {
    return (
      <main className="page page--with-back">
        <header className="page-header">
          <h1>자료 공유 설정</h1>
          <p>전체 관리자만 접근할 수 있습니다.</p>
        </header>
      </main>
    )
  }

  return (
    <main className="page page--with-back material-shares-page material-shares-page--pc">
      <header className="page-header">
        <h1>자료 공유 설정</h1>
        <p>플랫폼 전역 자료 공유 한도·허용 형식·사용량을 관리합니다.</p>
      </header>
      <MaterialShareSettingsPanel token={token} />
    </main>
  )
}