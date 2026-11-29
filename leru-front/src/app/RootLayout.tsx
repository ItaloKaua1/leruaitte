import { useEffect, useRef } from 'react'
import { Outlet, useLocation } from 'react-router'

export default function RootLayout() {
  const { pathname } = useLocation()
  const conteudo = useRef<HTMLDivElement>(null)

  // Trocar de rota numa SPA não move o foco nem a rolagem: sem isto, quem usa
  // leitor de tela ou teclado continua na página anterior.
  useEffect(() => {
    conteudo.current?.focus()
    window.scrollTo(0, 0)
  }, [pathname])

  return (
    <div ref={conteudo} tabIndex={-1}>
      <Outlet />
    </div>
  )
}
