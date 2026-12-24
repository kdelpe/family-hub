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

const pauseControl = () => {
  let set: (paused: boolean) => void = () => {}
  function Pause() {
    set = useMotionPaused()[1]
    return null
  }
  render(<Pause />)
  return (paused: boolean) => set(paused)
}

it.each(['/auth/login', '/auth/request-access'])('shares the arrival header and carousel on %s', (path) => {
  const { container } = renderAt(path)
  expect(screen.getByRole('region', { name: 'A glimpse inside' })).toBeInTheDocument()
  expect(screen.getByRole('banner')).toHaveTextContent('Pluviose Family Hub')
  expect(screen.getByRole('button', { name: 'Dark mode' })).toBeInTheDocument()
  expect(container.querySelector('[data-scene]')).toHaveAttribute('data-scene', 'full')
})

it.each([
  { path: '/auth/forgot', link: 'Sign in', to: '/auth/login', scene: 'back' },
  { path: '/auth/set-password', link: 'Sign in', to: '/auth/login', scene: 'back' },
])('puts the brand bar and the church over $path, linking to $link', ({ path, link, to, scene }) => {
  const { container } = renderAt(path)

  expect(screen.getByRole('banner')).toHaveTextContent('Pluviose Family Hub')
  expect(screen.getByRole('link', { name: link })).toHaveAttribute('href', to)
  expect(screen.getByRole('main')).toHaveTextContent('Page')
  expect(container.querySelector('[data-scene]')).toHaveAttribute('data-scene', scene)
})

it.each(['/setup', '/emails/stop'])('puts the brand bar and the church over %s, with no link', (path) => {
  const { container } = renderAt(path)

  expect(screen.getByRole('banner')).toHaveTextContent('Pluviose Family Hub')
  expect(screen.queryByRole('link')).not.toBeInTheDocument()
  expect(screen.getByRole('main')).toHaveTextContent('Page')
  expect(container.querySelector('[data-scene]')).toHaveAttribute('data-scene', 'back')
})

it('holds the scene and the page’s fade-ins still while motion is paused', () => {
  const setPaused = pauseControl()
  const { container } = renderAt('/auth/forgot')
  expect(container.querySelectorAll('[data-still]')).toHaveLength(0)

  act(() => setPaused(true))
  try {
    expect(container.querySelectorAll('[data-still]')).toHaveLength(3)
  } finally {
    act(() => setPaused(false))
  }
})

it('keeps the scene out of the accessibility tree', () => {
  const { container } = renderAt('/auth/forgot')

  const drawings = container.querySelectorAll('svg')
  expect(drawings.length).toBeGreaterThan(5)
  drawings.forEach((svg) => expect(svg.closest('[aria-hidden="true"]')).not.toBeNull())
})

it('leans the scene with the mouse, and back to the middle when motion is paused', async () => {
  const setPaused = pauseControl()
  const { container } = renderAt('/auth/forgot')
  const page = container.querySelector('[data-scene]')!
  const scene = container.querySelector('svg[viewBox="0 0 1440 400"]')!.parentElement!
  const layers = [...scene.querySelectorAll<HTMLElement>(':scope > *')]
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
