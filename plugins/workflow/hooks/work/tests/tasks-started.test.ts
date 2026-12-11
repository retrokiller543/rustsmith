import { expect, test } from 'claude-code/testing'

import { forgetAgent, forgetUnit, noteAgent, noteStarted, startedIn } from '../tasks/started'

test('a unit is on record from before its spawn is awaited', () => {
  noteStarted('/w/one', 'T1')

  expect(startedIn('/w/one')).toEqual(['T1'])
  expect(startedIn('/w/other')).toEqual([])
})

test("an agent's report clears the unit it was started for and no other", () => {
  noteStarted('/w/two', 'T1')
  noteAgent('/w/two', 'T1', 'a1')
  noteStarted('/w/two', 'T2')
  noteAgent('/w/two', 'T2', 'a2')
  forgetAgent('a1')

  expect(startedIn('/w/two')).toEqual(['T2'])
})

test('a unit whose agent has no ID stays until it is forgotten by its own ID', () => {
  noteStarted('/w/three', 'T1')
  forgetAgent('a9')

  expect(startedIn('/w/three')).toEqual(['T1'])

  forgetUnit('/w/three', 'T1')

  expect(startedIn('/w/three')).toEqual([])
})

test('an agent that arrives after its unit was ticked does not bring the unit back', () => {
  noteStarted('/w/four', 'T1')
  forgetUnit('/w/four', 'T1')
  noteAgent('/w/four', 'T1', 'a1')

  expect(startedIn('/w/four')).toEqual([])
})

test('an agent whose report came before its ID was noted does not leave its unit on record', () => {
  noteStarted('/w/five', 'T1')
  forgetAgent('a5')
  noteAgent('/w/five', 'T1', 'a5')

  expect(startedIn('/w/five')).toEqual([])
})
