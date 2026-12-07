import { render, screen } from '@testing-library/react'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { expect, it } from 'vitest'

import { SignInLayout } from './SignInLayout'

const renderAt = (path: string) => {
  const router = createMemoryRouter([{ element: <SignInLayout />, children: [{ path, element: <main>Page</main> }] }], {
    initialEntries: [path],
  })
  render(<RouterProvider router={router} />)
}

it.each([
  { path: '/auth/forgot', signInLink: true },
  { path: '/auth/request-access', signInLink: true },
  { path: '/auth/login', signInLink: false },
  { path: '/setup', signInLink: false },
])('puts the brand bar over $path, with a sign-in link: $signInLink', ({ path, signInLink }) => {
  renderAt(path)

  expect(screen.getByRole('banner')).toHaveTextContent('PluvioseFamily Hub')
  expect(screen.queryByRole('link', { name: 'Sign in' }) !== null).toBe(signInLink)
  expect(screen.getByRole('main')).toHaveTextContent('Page')
})
