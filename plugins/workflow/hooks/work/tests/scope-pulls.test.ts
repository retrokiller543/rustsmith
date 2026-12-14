import { expect } from 'claude-code/testing'

import { planRef } from '../scope/model'
import { ownerOfPull } from '../scope/pulls'
import { boardTest, checkoutAtPath, planIn, REPO_A, REPO_B, setBoard } from './scope-kit'

boardTest('a pull request whose worktree is in a repository where no work holds its branch has no owner, though another repository holds a branch of that name', () => {
  setBoard([planIn('x', '/w/other-x', REPO_B)], [checkoutAtPath('/w/app-x', REPO_A, 'feat/x'), checkoutAtPath('/w/other-x', REPO_B, 'feat/x')])

  expect(ownerOfPull({ branch: 'feat/x', worktree: '/w/app-x' })).toBeNull()
})

boardTest('a pull request whose worktree has another branch checked out now belongs to the work that holds the branch of the pull request', () => {
  setBoard([planIn('y', '/w/app-y'), planIn('z', '/w/app-z')], [checkoutAtPath('/w/app-y', REPO_A, 'feat/y'), checkoutAtPath('/w/app-z', REPO_A, 'feat/z')])

  expect(ownerOfPull({ branch: 'feat/y', worktree: '/w/app-z' })).toEqual(planRef(REPO_A, 'y'))
})

boardTest('a pull request whose worktree is no checkout of the board belongs to the work that holds its branch', () => {
  setBoard([planIn('y', '/w/app-y')], [checkoutAtPath('/w/app-y', REPO_A, 'feat/y')])

  expect(ownerOfPull({ branch: 'feat/y', worktree: '/w/gone' })).toEqual(planRef(REPO_A, 'y'))
  expect(ownerOfPull({ branch: 'feat/y', worktree: '' })).toEqual(planRef(REPO_A, 'y'))
})
