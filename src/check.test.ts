import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, test } from 'node:test'
import { type Api, check, checkAll, list, type Look, parted, piecesOf, type Pull } from './check.ts'
import { type App, canTrade, fileOf, fileRules, type Git, needsOf, pageRules, piecesAt, readApp, readPage, type Repository, repositoryRules, type Rule, risks, wordRules } from './rules.ts'

const root = mkdtempSync(join(tmpdir(), 'community-'))
after(() => rmSync(root, { recursive: true, force: true }))

const [ONE, TWO, THREE] = ['a', 'b', 'c'].map(letter => letter.repeat(40)) as [string, string, string]
const APP: App = { repository: 'Ann/order-pad', commit: ONE, name: 'Order pad', says: 'Buy and sell with the keys of your keyboard' }
const missing = (rules: Rule[]) => rules.filter(({ isMet }) => !isMet).map(({ title }) => title)
const lock = (packages: Record<string, string>) => JSON.stringify({ packages: Object.fromEntries(Object.entries(packages).map(([name, resolved]) => [`node_modules/${name}`, { resolved }])) })
const npm = (name: string, version: string) => `https://registry.npmjs.org/${name}/-/${version}.tgz`

const GOOD: Record<string, string> = {
    'README.md': '# Order pad',
    'package.json': JSON.stringify({ name: 'order-pad', scripts: { start: 'vite' }, dependencies: { '@traderspost/sdk': '1' } }),
    'package-lock.json': lock({ ws: npm('ws', '8') }),
    'traderspost.json': JSON.stringify({ client: { start: ['npm', 'start'], demo: ['npm', 'run', 'demo'] }, listing: { category: 'Trading' } }),
    'src/page.ts': "export const title = 'Order pad'\nfetch('https://api.example.com')",
    'src/send.ts': 'export const buy = (api: any) => api.orders.create({})',
}

/** A repository with a commit for each set of files. `undefined` takes a file away. */
function repository(name: string, ...commits: Record<string, string | undefined>[]) {
    const folder = join(root, name)
    mkdirSync(folder, { recursive: true })
    const run = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@localhost', '-c', 'commit.gpgsign=false', '-c', 'core.quotePath=false', ...args], { cwd: folder, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    const git: Git = async (...args) => run(...args)
    const commit = (files: Record<string, string | undefined>, message = 'change') => {
        for (const [path, text] of Object.entries(files)) {
            mkdirSync(dirname(join(folder, path)), { recursive: true })
            text === undefined ? rmSync(join(folder, path)) : writeFileSync(join(folder, path), text)
        }
        run('add', '--all')
        run('commit', '--quiet', '--allow-empty', '-m', message)

        return run('rev-parse', 'HEAD').trim()
    }
    run('init', '--quiet')

    return { folder, git, commit, all: commits.map(files => commit(files)) }
}
const rulesOf = async (name: string, files: Record<string, string>) => {
    const { folder, git, all } = repository(name, files)

    return missing(await fileRules(folder, all[0] ?? '', git))
}

test('an app with all it needs has nothing missing', async () => {
    assert.deepEqual(await rulesOf('good', GOOD), [])
    assert.deepEqual(missing(wordRules(APP)), [])
})

test('what is missing in the files is found', async () => {
    assert.deepEqual(await rulesOf('key', { ...GOOD, 'src/a.ts': `ghp_${'x'.repeat(36)}` }), ['No keys or passwords in it'])
    assert.deepEqual(await rulesOf('mock', { ...GOOD, 'traderspost.json': JSON.stringify({ client: { start: ['x'] }, listing: { category: 'Trading' } }) }), ['It can be tried with demo data'])
    assert.deepEqual(await rulesOf('other', { ...GOOD, 'package.json': '{"name":"traderspost-thing"}' }), ['Made with the App Kit or an SDK of TradersPost'])
    assert.deepEqual(await rulesOf('strange', { ...GOOD, 'package-lock.json': lock({ ws: 'https://registry.npmjs.org.evil.example/ws.tgz' }) }), ['Its packages come from the usual places'])
})

test('a link to another file is refused, and nothing is read', async () => {
    const { folder, git, commit } = repository('linked', GOOD)
    symlinkSync('/etc/hosts', join(folder, 'hosts'))
    assert.deepEqual(missing(await fileRules(folder, commit({}), git)), ['Less than 30 MB, and no links to other files'])
})

test('words that promise profit or look like ours are refused', () => {
    const bad = (change: Partial<App>) => missing(wordRules({ ...APP, ...change })).length
    for (const says of ['Makes 20% a month for you', 'A guaranteed way to trade', 'Risk-free option selling', 'See it at https://x.example', 'Too short', '<b>Order pad for you</b>']) {
        assert.equal(bad({ says }), 1, says)
    }
    assert.equal(bad({ name: 'TradersPost Pro' }), 1)
    assert.equal(bad({ name: 'TradersPost Chart', repository: 'TradersPost/chart' }), 0)
})

test('the page of an app has a category, and nothing that it must not say', () => {
    const wrong = (listing: object) => missing(pageRules(readPage(JSON.stringify({ listing: { category: 'Charts', ...listing } })), path => (path === 'a.png' ? 1 : path === 'big.png' ? 9_000_000 : undefined))).length
    assert.equal(wrong({ tags: ['futures', 'one-tap'], about: 'For those who like keys.\n\nEach has one job.', screenshots: ['a.png'] }), 0)
    for (const listing of [{ category: 'Best' }, { category: undefined }, { tags: ['Two words'] }, { tags: ['a1', 'a2', 'a3', 'a4', 'a5', 'a6'] }, { about: 'See www.x.example' }, { about: 'You cannot lose' }, { screenshots: ['../a.png'] }, { screenshots: ['gone.png'] }, { screenshots: ['big.png'] }, { screenshots: ['a.svg'] }]) {
        assert.equal(wrong(listing), 1, JSON.stringify(listing))
    }
    assert.deepEqual(readPage('no'), { category: '', tags: [], about: '', screenshots: [] })
})

test('a new picture under the same name is seen', async () => {
    const page = { 'traderspost.json': JSON.stringify({ icon: './icon.png', listing: { category: 'Trading', screenshots: ['one.png'] } }) }
    const { git, commit, all } = repository('pictures', { ...GOOD, ...page, 'icon.png': '1', 'one.png': '1' })
    const now = commit({ 'icon.png': '2', 'one.png': '2' })
    assert.deepEqual(await risks(all[0] ?? '', now, git), ['The pictures of its page changed: icon.png, one.png'])
})

test('only the one who owns it can send it in', () => {
    const one: Repository = { full_name: 'ann/order-pad', private: false, archived: false, size: 1, license: { spdx_id: 'MIT' } }
    assert.deepEqual(missing(repositoryRules(one, 'Ann', false)), [])
    assert.deepEqual(missing(repositoryRules(one, 'bob', true)), ['It is yours'])
    assert.deepEqual(missing(repositoryRules({ ...one, full_name: 'TradersPost/x' }, 'bob', true)), [])
    assert.equal(missing(repositoryRules({ ...one, private: true, license: null }, 'ann', false)).length, 2)
})

test('an update is compared with the version a person looked at', async () => {
    const { git, commit, all } = repository('update', GOOD)
    const base = all[0] ?? ''
    /** What is found when only these files are different. */
    const found = async (files: Record<string, string | undefined>) => {
        await git('checkout', '--quiet', '--force', '--detach', base)

        return (await risks(base, commit(files), git)).map(one => one.replace(/:.*/, ''))
    }
    assert.deepEqual(await found({ 'src/page.ts': "export const title = 'A better pad'\nfetch('https://api.example.com/v2')", 'README.md': 'See https://new.example', 'a.png': '\0x' }), [])
    assert.deepEqual(await found({ 'package-lock.json': lock({ ws: npm('ws', '8'), '@traderspost/sdk': npm('@traderspost/sdk', '2') }) }), [], 'a newer SDK of TradersPost')

    assert.deepEqual(await found({ 'src/page.ts': "fetch('https://evil.example')" }), ['It talks to new addresses'])
    assert.deepEqual(await found({ 'src/page.ts': "eval(atob('eA=='))" }), ['It has code that can hide what it does'])
    assert.deepEqual(await found({ 'src/send.ts': 'export const buy = (api: any) => api.orders.create({ quantity: 100 })' }), ['The part that places orders changed'])
    assert.deepEqual(await found({ 'src/send.ts': undefined }), ['The part that places orders changed'])
    assert.deepEqual(await found({ 'package-lock.json': lock({ ws: npm('ws', '9') }) }), ['It uses other packages'])
    assert.deepEqual(await found({ 'package.json': (GOOD['package.json'] ?? '').replace('vite', 'sh x') }), ['The commands in package.json changed'])
    assert.deepEqual(await found({ 'traderspost.json': '{}' }), ['The way it starts or its page changed'])
    assert.deepEqual(await found({ 'src/x.bin': '\0x' }), ['It has files that a person cannot read'])
    assert.deepEqual(await found({ 'src/x.js': 'x'.repeat(4_000) }), ['It has files that a person cannot read'])
})

/** GitHub with one pull request, and `main` of this repository. */
function gitHub(name: string) {
    const main = repository(name, { 'README.md': '' })
    const state = { labels: new Set<string>(), comments: [] as string[], file: '', path: fileOf(APP.repository), status: 'added', files: 1 }
    const api: Api = async (method, path, body: any) => {
        const end = path.replace('/repos/TradersPost/community', '')
        if (path === '/repos/Ann/order-pad') return { full_name: 'Ann/order-pad', private: false, archived: false, size: 1, license: { spdx_id: 'MIT' } }
        if (end.startsWith('/collaborators/')) return { permission: end.includes('/jon/') ? 'admin' : 'read' }
        if (end.startsWith('/pulls/1/files')) return Array.from({ length: state.files }, () => ({ filename: state.path, status: state.status, sha: 'x' }))
        if (end === '/git/blobs/x') return { size: state.file.length, content: Buffer.from(state.file).toString('base64') }
        if (end === '/issues/1/comments') return state.comments.push(body.body)
        if (end === '/issues/1/labels') return state.labels.add(body.labels[0])
        if (method === 'DELETE') return state.labels.delete(decodeURIComponent(end.split('/').at(-1) ?? ''))
        if (end === '/pulls/1/merge') {
            assert.equal(body.sha, 'head')

            return main.commit({ [state.path]: state.file }, `${body.commit_title}\n\n${body.commit_message}`)
        }
        throw new Error(`${method} ${path}`)
    }
    const seen: (string | undefined)[] = []
    const send = (app: Partial<App>, { by = 'ann', from = 'ann', found = [] as string[], isMet = true } = {}) => {
        state.file = JSON.stringify({ ...APP, ...app })
        const pull: Pull = { number: 1, draft: false, user: { login: by }, head: { sha: 'head', repo: { owner: { login: from } } } }
        const lookAt: Look = async (_, before) => (seen.push(before), { rules: [{ title: 'Fine', isMet, says: '`@everybody` <b>' }], risks: before === undefined ? [] : [...found] })

        return check(pull, api, main.git, lookAt)
    }
    /** A person presses the button. */
    const merge = () => main.commit({ [state.path]: state.file }, 'Add an app (#1)')
    const listed = async () => (await list(main.git, async () => ({}))).map((one: any) => `${one.commit[0]} ${one.isReviewed}`)

    return { state, send, merge, listed, seen }
}

test('a person looks at a new app, and a harmless update goes through by itself', async () => {
    const { state, send, merge, listed, seen } = gitHub('flow')
    assert.equal(await send({}), 'ready')
    assert.deepEqual([...state.labels], ['ready to review'])
    assert.deepEqual(await listed(), [], 'nothing is on the list before somebody looked')
    merge()
    assert.deepEqual(await listed(), ['a true'])

    assert.equal(await send({ commit: TWO }), 'merged')
    assert.deepEqual(await listed(), ['b false'])

    assert.equal(await send({ commit: THREE }, { found: ['It talks to new addresses: x'] }), 'ready')
    assert.deepEqual(await listed(), ['b false'])
    assert.deepEqual(seen, [undefined, ONE, ONE], 'always compared with the one that a person looked at, so that small steps do not add up')
    merge()
    assert.deepEqual(await listed(), ['c true'])
})

test('an update with other words, or from somebody else, waits for a person', async () => {
    const { send, merge } = gitHub('words')
    await send({})
    merge()
    assert.equal(await send({ commit: TWO, says: 'Something else that it does now' }), 'ready')
    assert.equal(await send({ commit: TWO }, { from: 'bob' }), 'ready')
    assert.equal(await send({ commit: TWO }, { by: 'bob', from: 'bob' }), 'lacking', 'not theirs')
})

test('what is not right is refused, and its words do nothing at GitHub', async () => {
    const { state, send } = gitHub('wrong')
    assert.equal(await send({}, { isMet: false }), 'lacking')
    assert.doesNotMatch(state.comments.at(-1) ?? '', /@everybody|<b>/)
    assert.equal(await send({ commit: 'main' }), 'lacking')
    assert.equal(await send({ repository: 'Ann/other' }), 'lacking', 'the file is for another app')
    state.files = 2
    assert.equal(await send({}), 'lacking')
    state.files = 1
    state.path = 'src/check.ts'
    assert.equal(await send({}), 'lacking')
    assert.equal(await send({}, { by: 'jon' }), 'skipped')
    state.path = fileOf(APP.repository)
    state.status = 'removed'
    assert.equal(await send({}), 'ready')
})

test('each pull request is answered once, and one that fails does not stop the others', async () => {
    const statuses: Record<string, { context: string }[]> = { a: [], b: [], c: [] }
    let asked = 0
    const api: Api = async (method, path, body: any) => {
        const [, sha = ''] = /(?:commits|statuses)\/(\w)/.exec(path) ?? []
        if (path.includes('/pulls?')) return ['a', 'b', 'c'].map((one, at) => ({ number: at + 1, draft: false, user: { login: 'jon' }, head: { sha: one, repo: null } }))
        if (method === 'GET' && sha !== '') return { statuses: statuses[sha] }
        if (method === 'POST') return statuses[sha]?.push(body)
        if (path.endsWith('/permission')) return { permission: 'admin' }
        asked++
        if (path.includes('/pulls/2/')) throw new Error('502')

        return [{ filename: 'README.md' }]
    }
    const git: Git = async () => ''
    await checkAll(api, git)
    await checkAll(api, git)
    assert.equal(asked, 4, 'the second one is tried again')
    assert.deepEqual(Object.values(statuses).map(({ length }) => length), [1, 0, 1])
})

test('an app that only looks is told from one that trades', () => {
    const folder = mkdtempSync(join(root, 'trades-'))
    mkdirSync(join(folder, 'mock'))
    writeFileSync(join(folder, 'mock/start.ts'), 'client.orders.create()')
    writeFileSync(join(folder, 'app.ts'), 'client.orders.list(account)')
    assert.equal(canTrade(folder), false)
    writeFileSync(join(folder, 'app.ts'), 'client.orders.create(account, order)')
    assert.equal(canTrade(folder), true)
})

const TREND = `import { defineIndicator } from '@traderspost/engine'
import { ema } from '@traderspost/engine/indicators'

// A moving average. The window of it is an input.
export default defineIndicator({
    name: 'Trend',
    start: () => bar => ema(bar),
})
`
const ABOVE = `import { defineStrategy } from '@traderspost/engine'
import trend from '../indicators/trend.ts'

export default defineStrategy({ name: 'Above the trend', start: desk => () => desk.orders.enter('long') || trend })
`
const CLOCK = `import type { Instrument } from '@traderspost/accounts'
import { useState } from 'react'
import { defineComponent } from '../component.ts'

export default defineComponent({ name: 'Clock', needs: ['symbol', 'prices'], Component: ({ symbol }: { symbol: Instrument }) => <p>{symbol.symbol}{useState(1)}</p> })
`
const SET: Record<string, string> = {
    'README.md': '# Above the trend',
    'traderspost.json': JSON.stringify({ listing: { category: 'Strategies' } }),
    'indicators/trend.ts': TREND,
    'strategies/above.ts': ABOVE,
    'components/clock.tsx': CLOCK,
}
const setRules = async (name: string, change: Record<string, string>, kind: App['kind'] = 'strategy') => {
    const { folder, git, all } = repository(name, { ...SET, ...change })

    return missing(await fileRules(folder, all[0] ?? '', git, kind))
}

test('indicators, strategies and components need no program, but have to be there', async () => {
    assert.deepEqual(await setRules('set', {}), [])
    assert.deepEqual(await rulesOf('not-an-app', SET), ['Its traderspost.json says how to start it', 'It can be tried with demo data', 'Made with the App Kit or an SDK of TradersPost'])
    const { folder, git, all } = repository('no-component', { 'README.md': 'x', 'traderspost.json': SET['traderspost.json'], 'indicators/trend.ts': TREND })
    assert.deepEqual(missing(await fileRules(folder, all[0] ?? '', git, 'component')), ['At least one component'])
})

test('each piece can have words and a picture of its own', async () => {
    const words = (pieces: object) => ({ 'docs/clock.png': 'x', 'traderspost.json': JSON.stringify({ listing: { category: 'Strategies', pieces } }) })
    const good = { 'components/clock': { says: 'The time in New York', category: 'Other', picture: 'docs/clock.png' } }
    const { folder, git, all } = repository('words', { ...SET, ...words(good) })
    assert.deepEqual(missing(await fileRules(folder, all[0] ?? '', git, 'strategy')), [])
    assert.deepEqual(piecesOf(folder, words(good)['traderspost.json'])[2], { kind: 'components', id: 'clock', name: 'Clock', needs: ['symbol', 'prices'], says: 'The time in New York', category: 'Other', picture: 'docs/clock.png' })
    assert.deepEqual(await setRules('no-words', words({ 'components/gone': {} })), ['Words only for what is there'])
    assert.deepEqual(await setRules('a-promise', words({ 'components/clock': { says: 'Makes 20% a month for you' } })), ['For each at most one sentence of 10 to 90 letters, without a link or a promise'])
    assert.equal((await setRules('wrong', words({ 'components/clock': { category: 'Magic', picture: '../x.png' } }))).length, 2)
    assert.deepEqual(piecesOf(folder, '').length, 3, 'nothing is needed')
})

test('a piece cannot reach out of itself', async () => {
    const REACH = 'It only calculates and shows: no network, nothing stored, and nothing of the page around it'
    const IMPORT = 'It imports only the App Kit and its own files'
    const bad: [string, string, string[]][] = [
        ['indicators/trend.ts', `${TREND}fetch('/x')`, [REACH]],
        ['indicators/trend.ts', `${TREND}const w = window`, [REACH]],
        ['indicators/trend.ts', `${TREND}\n// \`\${fetch('x')}`, [REACH]],
        ['indicators/trend.ts', `/*\n// */ localStorage.clear()\n${TREND}`, [REACH]],
        ['indicators/trend.ts', `${TREND}const a = [].constructor`, [REACH]],
        ['indicators/trend.ts', `${TREND}f\\u0065tch('x')`, [REACH]],
        ['indicators/trend.ts', `import fs from 'node:fs'\n${TREND}`, [IMPORT]],
        ['indicators/trend.ts', `import 'left-pad'\n${TREND}`, [IMPORT]],
        ['indicators/trend.ts', `${TREND}const x = import('../secret.ts')`, [IMPORT]],
        ['indicators/trend.ts', `${TREND}export * from /* x */ 'left-pad'`, [IMPORT]],
        ['indicators/trend.ts', `import x from '../../mine.ts'\n${TREND}`, [IMPORT]],
        ['indicators/trend.ts', `import { useState } from 'react'\n${TREND}`, [IMPORT]],
        ['indicators/trend.ts', `import x from './gone.ts'\n${TREND}`, [IMPORT]],
        ['components/clock.tsx', `${CLOCK}const a = <img alt="" src={x} />`, [REACH]],
        ['components/clock.tsx', `${CLOCK}const a = { backgroundImage: 'url(//x.example)' }`, [REACH]],
        ['components/clock.tsx', `import { Trader } from '@traderspost/orders'\n${CLOCK}`, ['A component that can place orders says so']],
        ['components/clock.tsx', `import x from '@traderspost/../left-pad'\n${CLOCK}`, [IMPORT]],
        ['strategies/above.ts', ABOVE.replace('Above the trend', 'Win rate 90%'), ['No promise of profit in its code either']],
        ['strategies/above.ts', ABOVE.replace('export default ', 'export const x = '), ['Each has a name of its own, and an `export default`']],
    ]
    for (const [at, [path, text, titles]] of bad.entries()) {
        assert.deepEqual(await setRules(`reach-${at}`, { [path]: text }), titles, text)
    }
})

test('a component can trade when it says so, and a person looks at each change of it', async () => {
    const order = CLOCK.replace("['symbol', 'prices']", "['sdk']").replace('{symbol.symbol}', '{client.orders.create({})}')
    assert.deepEqual(await setRules('trades', { 'components/clock.tsx': order }), [])
    const { git, all } = repository('trade-risks', { ...SET, 'components/clock.tsx': order }, { ...SET, 'components/clock.tsx': order.replace("'Clock'", "'Watch'") }, { ...SET, 'README.md': 'New' })
    assert.deepEqual(await risks(all[0] ?? '', all[1] ?? '', git, 'component'), ['The part that places orders changed: components/clock.tsx'])
})

test('what a component asks for is read from its code', () => {
    const { folder } = repository('needs', SET)
    assert.deepEqual(needsOf(piecesAt(folder)), ['symbol', 'prices'])
    assert.deepEqual(piecesAt(folder).map(({ path, name }) => `${path} ${name}`), ['indicators/trend.ts Trend', 'strategies/above.ts Above the trend', 'components/clock.tsx Clock'])
})

test('a person looks at what a strategy does, and an indicator goes through', async () => {
    const { git, all } = repository('strategy-risks', SET, { ...SET, 'strategies/above.ts': ABOVE.replace('long', 'short') }, { ...SET, 'README.md': 'New' })
    const [one = '', two = '', three = ''] = all
    assert.deepEqual(await risks(one, two, git, 'strategy'), ['When it buys and sells changed: strategies/above.ts'])
    assert.deepEqual(await risks(one, two, git, 'indicator'), ['When it buys and sells changed: strategies/above.ts'], 'whatever it calls itself')
    assert.deepEqual(await risks(one, three, git, 'strategy'), [])
    const only = { 'README.md': 'x', 'indicators/trend.ts': TREND }
    const other = repository('indicator-risks', only, { ...only, 'indicators/trend.ts': TREND.replace('Trend', 'Trend 2') })
    assert.deepEqual(await risks(other.all[0] ?? '', other.all[1] ?? '', other.git, 'indicator'), [])
})

test('a file without a kind is an app, and one of an unknown kind is refused', () => {
    assert.equal(readApp(APP)?.kind, undefined)
    assert.equal(readApp({ ...APP, kind: 'app' })?.kind, undefined)
    assert.equal(readApp({ ...APP, kind: 'component' })?.kind, 'component')
    assert.equal(readApp({ ...APP, kind: 'robot' }), undefined)
})

test('the list keeps apps and the other kinds apart, and another kind waits for a person', async () => {
    const { send, merge } = gitHub('kinds')
    await send({ kind: 'indicator' })
    merge()
    assert.equal(await send({ kind: 'indicator', commit: TWO }), 'merged')
    assert.equal(await send({ kind: 'strategy', commit: THREE }), 'ready')
    const { apps, pieces } = parted([APP, { ...APP, kind: 'component' }])
    assert.deepEqual([apps.length, pieces.length], [1, 1])
})
