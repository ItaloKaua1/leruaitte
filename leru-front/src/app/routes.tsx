import { createBrowserRouter } from 'react-router'

import CreateCommunityPage from '../features/communities/CreateCommunityPage.tsx'
import HomePage from '../features/home/HomePage.tsx'
import SignInPage from '../features/auth/SignInPage.tsx'
import NotFoundPage from './NotFoundPage.tsx'
import RootLayout from './RootLayout.tsx'

// URL fica em pt-BR porque é texto que a pessoa lê e compartilha; o identificador
// de código segue em inglês (ADR 0007).
export const router = createBrowserRouter([
  {
    element: <RootLayout />,
    children: [
      { path: '/', element: <HomePage /> },
      { path: '/entrar', element: <SignInPage /> },
      { path: '/criar-comunidade', element: <CreateCommunityPage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
])
