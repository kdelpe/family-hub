import type { ReactNode } from 'react'
import { Navigate, type RouteObject, useParams } from 'react-router'

import { SignInLayout } from '../components/SignInLayout/SignInLayout'
import { FirstSetup } from '../pages/FirstSetup/FirstSetup'
import { ForgotPassword } from '../pages/ForgotPassword/ForgotPassword'
import { Account } from '../pages/Account/Account'
import { SuggestRelative } from '../pages/Account/SuggestRelative'
import { EventPage } from '../pages/Events/EventPage'
import { Events } from '../pages/Events/Events'
import { HomeHearth } from '../pages/HomeHearth/HomeHearth'
import { Login } from '../pages/Login/Login'
import { Main } from '../pages/Main/Main'
import { ManageAccess } from '../pages/ManageAccess/ManageAccess'
import { Members } from '../pages/Members/Members'
import { MyProfile } from '../pages/MyProfile/MyProfile'
import { PersonProfile } from '../pages/PersonProfile/PersonProfile'
import { RequestAccess } from '../pages/RequestAccess/RequestAccess'
import { Requests } from '../pages/Requests/Requests'
import { StopEmails } from '../pages/StopEmails/StopEmails'
import { ConfirmEmail } from '../pages/ConfirmEmail/ConfirmEmail'
import { Stories } from '../pages/Stories/Stories'
import { AddStory } from '../pages/Stories/AddStory'
import { StoryPage } from '../pages/Stories/StoryPage'
import { WelcomeInvite } from '../pages/WelcomeInvite/WelcomeInvite'
import { AppShell } from './AppShell'
import { NotBuiltYet } from './NotBuiltYet'
import { adminPages, menuPages } from './signedInPages'

const built: Record<string, ReactNode> = {
  '/': <HomeHearth />,
  '/tree': <Main />,
  '/members': <Members />,
  '/events': <Events />,
  '/stories': <Stories />,
  '/profile': <MyProfile />,
  '/admin/members': <ManageAccess />,
}

// Admins edit a profile in place now (owner, 2026-12-20); old Manage profile links land on it.
function ToProfile() {
  const { id = '' } = useParams()
  return <Navigate to={`/people/${encodeURIComponent(id)}`} replace />
}

// The only place routes are wired.
export const routes: RouteObject[] = [
  {
    element: <SignInLayout />,
    children: [
      { path: '/auth/login', element: <Login /> },
      { path: '/auth/request-access', element: <RequestAccess /> },
      { path: '/auth/forgot', element: <ForgotPassword /> },
      { path: '/auth/set-password', element: <WelcomeInvite /> },
      { path: '/setup', element: <FirstSetup /> },
      // Signed in or not: the link in the email is enough.
      { path: '/emails/stop', element: <StopEmails /> },
      { path: '/auth/confirm-email', element: <ConfirmEmail /> },
    ],
  },
  {
    element: <AppShell />,
    children: [
      ...[...menuPages, ...adminPages].map(({ path }) => ({ path, element: built[path] ?? <NotBuiltYet /> })),
      { path: '/people/:id', element: <PersonProfile /> },
      { path: '/people/:id/manage', element: <ToProfile /> },
      { path: '/events/:id', element: <EventPage /> },
      { path: '/stories/new', element: <AddStory /> },
      { path: '/stories/:id', element: <StoryPage /> },
      { path: '/stories/:id/edit', element: <AddStory /> },
      { path: '/requests', element: <Requests /> },
      { path: '/account', element: <Account /> },
      { path: '/suggest', element: <SuggestRelative /> },
      // Members replaced both (design-notes §4.3); old bookmarks land there.
      { path: '/people', element: <Navigate to="/members" replace /> },
      { path: '/directory', element: <Navigate to="/members" replace /> },
    ],
  },
  { path: '*', element: <NotBuiltYet /> },
]
