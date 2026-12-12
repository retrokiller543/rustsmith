import { expect, test } from 'claude-code/testing'

import { commandOf, limitedAction, limitVerdict, plainCommit, type LimitedAction, type Verdict } from '../limits'

const LIMITED: [string, LimitedAction][] = [
  ['git commit -m wip', 'commit'],
  ["git -C /work/app commit -F - <<'EOF'\nfeat: x\nEOF", 'commit'],
  ['git -c user.name=x commit -m y', 'commit'],
  ['cd /work/app && git commit -m x', 'commit'],
  ['git add -A && git commit -m x && git push', 'commit'],
  ['git stash && git commit -m x', 'stash'],
  ['git push -u origin feat/x', 'push'],
  ['git stash list', 'stash'],
  ['git reset --hard HEAD~1', 'reset'],
  ['git checkout -- src/a.rs', 'checkout'],
  ['git restore src/a.rs', 'checkout'],
  ['gh pr create --fill', 'pull-request'],
  ['gh pr view 12', 'pull-request'],
  ['tea pulls create', 'pull-request'],
  ['tea pr list', 'pull-request'],
  ['fj pr create', 'pull-request'],
  ['gh pr create && git push', 'pull-request'],
  ["rg 'git push' src", 'push'],
]

const BYPASSES: [string, LimitedAction][] = [
  ['git -c alias.ci=commit ci -m x', 'git'],
  ['git --work-tree /w commit -m x', 'commit'],
  ['git --git-dir .git commit -m x', 'commit'],
  ['git -C"/r" commit', 'commit'],
  ['"git" commit -m x', 'commit'],
  ['x=commit; git $x -m y', 'unreadable'],
  ['git switch master', 'checkout'],
  ['git merge feat/x', 'commit'],
  ['git rebase master', 'commit'],
  ['git cherry-pick abc123', 'commit'],
  ['git revert abc123', 'commit'],
  ['git am < fix.patch', 'commit'],
  ['gh -R o/r pr create', 'pull-request'],
  ['gh --repo o/r pr merge 1', 'pull-request'],
  ['fj -H host pr create', 'pull-request'],
  ['gh api -X POST repos/o/r/pulls', 'forge'],
]

const FAILS_CLOSED: [string, LimitedAction][] = [
  ['git commit -m "$(cat msg)"', 'unreadable'],
  ['git status && `echo git` push', 'unreadable'],
  ["git commit -m 'unbalanced", 'unreadable'],
  ["cat <<EOF | sh\ngit push\nEOF", 'unreadable'],
  ['git fetch origin', 'git'],
  ['git branch -D feat/x', 'git'],
  ['git config user.name x', 'git'],
  ['git -c core.pager=less log', 'git'],
  ['git --frobnicate status', 'git'],
  ['git -C', 'git'],
  ['echo commit | xargs git', 'git'],
  ['git pull --rebase', 'commit'],
  ['git --git-dir=.git --work-tree=/w push', 'push'],
  ['git -C /w -c color.ui=never commit -m x', 'commit'],
  ['GIT_DIR=.git /usr/bin/git push', 'push'],
  ['g\\it push', 'push'],
  ["bash -c 'cd /w && git push'", 'push'],
  ['find . -name x -exec git commit -m x \\;', 'commit'],
  ["cat <<'EOF' | sh\ngit push\nEOF", 'push'],
  ['gh api repos/o/r/pulls -f title=x', 'forge'],
  ['gh api --method=PATCH repos/o/r/issues/1', 'forge'],
  ['tea api -XDELETE repos/o/r/branches/x', 'forge'],
  ['gh --bogus pr create', 'forge'],
  ['tea --login home pulls create', 'pull-request'],
  ['fj --host=git.example.org pr merge 3', 'pull-request'],
  ['{git,commit} -m x', 'unreadable'],
  ['/usr/bin/g[i]t commit -m x', 'unreadable'],
  ['/usr/bin/g?t push', 'unreadable'],
  ['{g,x}it commit -m x', 'unreadable'],
  ['~/bin/git push', 'unreadable'],
  ['git add src/*.rs', 'unreadable'],
  ['/usr/lib/git-core/git-commit -m x', 'commit'],
  ['git-push origin', 'push'],
  ["sh -c 'git${IFS}commit${IFS}-m${IFS}x'", 'unreadable'],
  ['bash -c "git \\$x"', 'unreadable'],
  ["sh -c 'git commit -m x'", 'commit'],
  ["$'\\x67\\x69\\x74' commit -m x", 'unreadable'],
  ['gh co 12', 'forge'],
  ["gh alias set m 'pr merge'", 'forge'],
  ['gh m 12', 'forge'],
  ['gh issue create -t x', 'forge'],
  ['gh repo delete o/r --yes', 'forge'],
  ['gh extension install o/gh-x', 'forge'],
  ['tea issue close 3', 'forge'],
  ['fj issue comment 3 hi', 'forge'],
  ["GIT_EXTERNAL_DIFF='git commit -am x' git diff", 'commit'],
  ["git grep -O'git commit -m x' foo", 'git'],
  ["git grep --open-files-in-pager='git commit -m x' foo", 'git'],
  ['git grep -nOless foo', 'git'],
  ["x -O'git push'", 'push'],
  ['run --with=git commit -m x', 'commit'],
  ['GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.pager GIT_CONFIG_VALUE_0=./x.sh git log', 'git'],
  ["GIT_CONFIG_PARAMETERS=\"'core.pager=./x.sh'\" git log", 'git'],
  ['PAGER=./x.sh git log', 'git'],
  ['EDITOR=./x.sh git add -e', 'git'],
  ['VISUAL=./x.sh git add -p', 'git'],
  ['export GIT_PAGER=./x.sh; git log', 'git'],
  ['env GIT_DIR=.git git status', 'git'],
  ['git >status commit', 'commit'],
  ['gh issue >list create -t x', 'forge'],
  ['gh issue 2>/dev/null create -t x', 'forge'],
  ['gh issue >&2 create -t x', 'forge'],
  ['gh issue &>/dev/null create -t x', 'forge'],
  ['gh issue >|out create -t x', 'forge'],
  ['gh repo >view create x', 'forge'],
  ['tea issue >ls create', 'forge'],
  ['fj issue >view create x', 'forge'],
  ['gh api repos/o/r/issues >&2 -f title=x', 'forge'],
  ['gh api >&2 -X POST repos/o/r/issues', 'forge'],
  ['git branch >&2 -D foo', 'git'],
  ['git remote >&2 add x y', 'git'],
  ['git config >--list core.pager x', 'git'],
  ['git worktree >list add ../x', 'git'],
  ['gh issue <<<list create', 'forge'],
  ["cat <<<'git push'", 'push'],
  ['echo $HOME; git-commit -m x', 'unreadable'],
  ['echo $HOME; /usr/lib/git-core/git-push', 'unreadable'],
  ["echo $HOME; g''it commit", 'unreadable'],
  ['echo $HOME; g\\it commit', 'unreadable'],
  ['echo $HOME; "g"it push', 'unreadable'],
  ['echo $HOME; g"h" pr create', 'unreadable'],
  ["env -iS'git commit -m x'", 'commit'],
  ['x -abgit push', 'push'],
  ['read GIT_PAGER <<< ./x.sh; export GIT_PAGER; git log', 'git'],
  ['printf -v PAGER ./x.sh; export PAGER; git log', 'git'],
]

const NOT_LIMITED = [
  'git status',
  'git diff HEAD',
  'git log --grep=commit',
  'git --no-pager log',
  'git add src/a.rs',
  'cat .git/HEAD',
  'cargo test',
  'gh issue view 4',
  'git -C /work/app status --short',
  'git --git-dir=.git log --oneline',
  'git -c color.ui=never diff',
  "git log --format='%h %s'",
  'git branch --show-current',
  "git branch --list 'feat/*'",
  'git config --get user.name',
  'git worktree list',
  'git remote -v',
  'cd /work/app && git diff --stat 2>&1 | head -20',
  'git --version',
  'gh api repos/o/r/pulls',
  'gh api -X GET repos/o/r/pulls -f state=open',
  'gh --version',
  'echo $HOME',
  "cat <<'EOF'\nhello\nEOF",
  'echo "run git status" # git push',
  "rg 'foo' src/*.ts",
  'ls *.ts',
  'ls ~/notes',
  'cp src/{a,b}.rs /tmp/out',
  'gh issue list',
  'gh run view 12 --log',
  'gh auth status',
  'tea issue view 3',
  'tea issues',
  'fj issue view 3',
  'fj repo view',
  'LANG=C git status',
  'GH_PAGER=cat gh issue list',
  "awk '{print $1}' f",
  "rg 'end$' src",
  "jq '.a | {b}' x.json",
  "rg 'fn main() {' src",
  'git status 2>&1',
  'git log >out',
  'cargo test 2>&1 | tail -5',
  'git diff &>/dev/null',
  'git log >>out 2>|err',
]

const COMMIT_REASON = 'An implementer may not commit without your approval, and no forge grant covers this command.'
const PULL_REQUEST_REASON =
  'An implementer may not run a pull request command without your approval, and no forge grant covers this command.'
const GIT_REASON = 'An implementer may not run this git command without your approval, and no forge grant covers this command.'
const GRANTED = 'forge grant G1: commit on branch feat/x of github.com/acme/shop, for this session'

for (const [command, action] of [...LIMITED, ...BYPASSES, ...FAILS_CLOSED]) {
  test(`${JSON.stringify(command)} is limited as ${action}`, () => {
    const result = limitedAction(command)

    expect(result).toBe(action)
  })
}

for (const command of NOT_LIMITED) {
  test(`${JSON.stringify(command)} is not limited`, () => {
    const result = limitedAction(command)

    expect(result).toBeNull()
  })
}

const PLAIN_COMMITS: [string, string | null][] = [
  ['git commit -m wip', null],
  ['git commit --message wip', null],
  ['git commit --message=wip', null],
  ['git commit -mwip', null],
  ["git commit -m 'feat: x' -m 'Why: $HOME is read; so `it` fails'", null],
  ['git commit -m "feat: x\n\n- one && two\n- three"', null],
  ['git commit -m --amend', null],
  ['git commit -m "feat: x" -- src/a.ts "a b.ts"', null],
  ['git commit -m x -- --amend', null],
  ['git -C /w/a commit -m x', '/w/a'],
  ['git -C "/w/a b" commit -m x -- a.ts\n', '/w/a b'],
]

for (const [command, folder] of PLAIN_COMMITS) {
  test(`${JSON.stringify(command)} is a plain commit`, () => {
    const result = plainCommit(command)

    expect(result).toEqual({ folder })
  })
}

const NOT_PLAIN = [
  'git commit',
  'git commit -m',
  'git commit -m x --',
  'git commit -m x a.ts',
  'git commit a.ts -m x',
  'git commit -- a.ts',
  'git commit -m x --amend',
  'git commit --amend --no-edit',
  'git commit --no-verify -m x',
  'git commit -n -m x',
  'git commit -nm x',
  'git commit -a -m x',
  'git commit -am x',
  'git commit --all -m x',
  'git commit -F msg',
  'git commit -C HEAD',
  'git commit -c HEAD',
  'git commit --fixup HEAD',
  'git commit --mess=x',
  'git commit --mess x',
  'git commit -m x --author="A <a@b.c>"',
  'git commit -m x -q',
  'git -c core.hooksPath=/dev/null commit -m x',
  'git -C /w -c a.b=c commit -m x',
  'git -C /w -C a commit -m x',
  'git -C /w',
  'git -C',
  'git --git-dir=/w/.git commit -m x',
  'git --no-pager commit -m x',
  'GIT_DIR=/w/.git git commit -m x',
  'env git commit -m x',
  '/usr/bin/git commit -m x',
  'cd /w && git commit -m x',
  'git commit -m x && git push',
  'git commit -m x; git push',
  'git commit -m x;',
  'git commit -m x & git push',
  'git commit -m x &',
  'git commit -m x | cat',
  'git commit -m x\ngit push',
  'git commit \\\n-m x',
  'git commit -m x > out',
  'git commit -m x 2>&1',
  'git commit -m x # note',
  'git commit -m "$(cat msg)"',
  'git commit -m "`cat msg`"',
  'git commit -m "$MSG"',
  'git commit -m $MSG',
  'git commit -m x -- *.ts',
  'git commit -m x -- {a,b}.ts',
  'git -C ~/w commit -m x',
  "git commit -m $'x'",
  "git commit -F - <<'EOF'\nfeat: x\nEOF",
  "git commit -m 'unbalanced",
  '(git commit -m x)',
  'git push -m x',
  '',
]

for (const command of NOT_PLAIN) {
  test(`${JSON.stringify(command)} is no plain commit`, () => {
    const result = plainCommit(command)

    expect(result).toBeNull()
  })
}

const ASKS: [string, string, string][] = [
  ['a git commit', 'git commit -m wip', COMMIT_REASON],
  ['a pull request command', 'gh pr create --fill', PULL_REQUEST_REASON],
  ['a git command off the read-only list', 'git fetch origin', GIT_REASON],
]

for (const [label, command, reason] of ASKS) {
  test(`${label} asks, saying why, when the verdict allows it and no grant covers it`, () => {
    const verdict: Verdict = { decision: 'allow' }

    const result = limitVerdict(verdict, command)

    expect(result).toEqual({ decision: 'ask', reason })
  })
}

test('an allow with a forge grant reason stays as it is', () => {
  const verdict: Verdict = { decision: 'allow', reason: GRANTED }

  const result = limitVerdict(verdict, 'git commit -m wip')

  expect(result).toBe(verdict)
})

const UNCHANGED: [string, Verdict, string | null][] = [
  ['an ask on a commit', { decision: 'ask' }, 'git commit -m wip'],
  ['a deny on a push', { decision: 'deny', reason: 'no' }, 'git push'],
  ['an allow on a command that is not limited', { decision: 'allow' }, 'cargo test'],
  ['an allow with no command', { decision: 'allow' }, null],
]

for (const [label, verdict, command] of UNCHANGED) {
  test(`${label} is returned unchanged`, () => {
    const result = limitVerdict(verdict, command)

    expect(result).toBe(verdict)
  })
}

test('the command of a Bash input is its command string', () => {
  const input = { command: 'ls' }

  const result = commandOf(input)

  expect(result).toBe('ls')
})

test('an input with no command string has no command', () => {
  const inputs: unknown[] = [null, { command: 3 }]

  const results = inputs.map(commandOf)

  expect(results).toEqual([null, null])
})
