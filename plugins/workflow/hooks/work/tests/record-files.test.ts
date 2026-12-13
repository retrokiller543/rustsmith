import { expect, test } from 'claude-code/testing'

import { commonDirOf } from '../record-files'
import { COMMON_DIR } from './fixtures'
import { stub } from './git-kit'

const OLD_ECHO = '--path-format=absolute\n'

test('a reply the old way, with the option echoed and a relative path, names the same absolute path as a new git', async () => {
  const fresh = stub({ [COMMON_DIR]: { stdout: '/work/app/.git\n' } })
  const old = stub({ [COMMON_DIR]: { stdout: `${OLD_ECHO}.git\n` } })
  const deeper = stub({ [COMMON_DIR]: { stdout: `${OLD_ECHO}../../.git\n` } })

  expect(await commonDirOf(fresh.$, '/work/app')).toBe('/work/app/.git')
  expect(await commonDirOf(old.$, '/work/app')).toBe('/work/app/.git')
  expect(await commonDirOf(deeper.$, '/work/app/docs/plans')).toBe('/work/app/.git')
})

test('two repositories are named by different paths, the old way too', async () => {
  const old = stub({ [COMMON_DIR]: { stdout: `${OLD_ECHO}.git\n` } })

  expect(await commonDirOf(old.$, '/work/app')).not.toBe(await commonDirOf(old.$, '/work/lib'))
})
