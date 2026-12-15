import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { expect, it } from 'vitest'

import { useMotionPaused } from '../../lib/motion'
import { SignInLayout } from './SignInLayout'

const renderAt = (path: string) => {
  const router = createMemoryRouter([{ element: <SignInLayout />, children: [{ path, element: <main>Page</main> }] }], {
    initialEntries: [path],
  })
  return render(<RouterProvider router={router} />)
}

it.each([
  { path: '/auth/login', link: 'Request access', to: '/auth/request-access', scene: 'full' },
  { path: '/auth/forgot', link: 'Sign in', to: '/auth/login', scene: 'back' },
  { path: '/auth/request-access', link: 'Sign in', to: '/auth/login', scene: 'back' },
  { path: '/auth/set-password', link: 'Sign in', to: '/auth/login', scene: 'back' },
])('puts the brand bar and the church over $path, linking to $link', ({ path, link, to, scene }) => {
  const { container } = renderAt(path)

  expect(screen.getByRole('banner')).toHaveTextContent('Pluviose Family Hub')
  expect(screen.getByRole('link', { name: link })).toHaveAttribute('href', to)
  expect(screen.getByRole('main')).toHaveTextContent('Page')
  expect(container.querySelector('[data-scene]')).toHaveAttribute('data-scene', scene)
})

it('puts the brand bar and the church over First setup, with no link', () => {
  const { container } = renderAt('/setup')

  expect(screen.getByRole('banner')).toHaveTextContent('Pluviose Family Hub')
  expect(screen.queryByRole('link')).not.toBeInTheDocument()
  expect(screen.getByRole('main')).toHaveTextContent('Page')
  expect(container.querySelector('[data-scene]')).toHaveAttribute('data-scene', 'back')
})

it('holds the scene still while motion is paused', () => {
  let setPaused: (paused: boolean) => void = () => {}
  function Pause() {
    setPaused = useMotionPaused()[1]
    return null
  }
  render(<Pause />)
  const { container } = renderAt('/auth/login')
  expect(container.querySelectorAll('[data-still]')).toHaveLength(0)

  act(() => setPaused(true))
  try {
    expect(container.querySelectorAll('[data-still]')).toHaveLength(2)
  } finally {
    act(() => setPaused(false))
  }
})

it('keeps the scene out of the accessibility tree', () => {
  const { container } = renderAt('/auth/login')

  const drawings = container.querySelectorAll('svg')
  expect(drawings.length).toBeGreaterThan(5)
  drawings.forEach((svg) => expect(svg.closest('[aria-hidden="true"]')).not.toBeNull())
})

it('leans the scene with the mouse, and back to the middle when motion is paused', async () => {
  let setPaused: (paused: boolean) => void = () => {}
  function Pause() {
    setPaused = useMotionPaused()[1]
    return null
  }
  render(<Pause />)
  const { container } = renderAt('/auth/login')
  const page = container.querySelector('[data-scene]')!
  const layers = [...page.lastElementChild!.querySelectorAll<HTMLElement>(':scope > *')]
  const lean = () => layers.map((layer) => layer.style.getPropertyValue('--mx'))
  expect(layers.length).toBeGreaterThan(5)

  fireEvent.pointerMove(page, { pointerType: 'mouse', clientX: 0 })
  await waitFor(() => expect(new Set(lean())).toEqual(new Set(['-1.000'])))

  act(() => setPaused(true))
  try {
    expect(new Set(lean())).toEqual(new Set(['0.000']))
    fireEvent.pointerMove(page, { pointerType: 'mouse', clientX: 0 })
    await new Promise((resolve) => requestAnimationFrame(resolve))
    expect(new Set(lean())).toEqual(new Set(['0.000']))
  } finally {
    act(() => setPaused(false))
  }
})
