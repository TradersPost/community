// Looks at what is sent in, and makes the list. GitHub runs it from `main`, never from a pull request, and it runs nothing of an app.
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { extname, join, normalize } from 'node:path'
import { promisify } from 'node:util'
import { type App, canTrade, fileOf, fileRules, type Git, isSame, needsOf, ownerOf, piecesAt, placeOf, readApp, readPage, readPieces, type Repository, repositoryRules, type Rule, risks, wordRules } from './rules.ts'

const run = promisify(execFile)
export const PLACE = 'TradersPost/community'
export const LABELS = { ready: 'ready to review', lacking: 'needs changes', update: 'update' } as const
/** In the message of a merge that no person decided. */
const BY_ITSELF = 'Merged by the check, without a person.'

export type Api = (method: string, path: string, body?: unknown) => Promise<any>
export interface Pull {
    number: number
    draft: boolean
    user: { login: string }
    head: { sha: string; repo: { owner: { login: string } } | null }
}
/** Brings an app here and says what is wrong with it. `risks` compares it with an earlier commit. */
export type Look = (app: App, before?: string) => Promise<{ rules: Rule[]; risks: string[] }>

const gitIn =
    (folder: string): Git =>
    async (...args) => {
        // The token of this program is not for the apps.
        const { GITHUB_TOKEN: _, ...env } = process.env

        return (await run('git', ['-c', 'core.symlinks=false', '-c', 'core.quotePath=false', ...args], { cwd: folder, env: { ...env, GIT_TERMINAL_PROMPT: '0' }, maxBuffer: 100_000_000, timeout: 120_000 })).stdout
    }

export const look: Look = async ({ repository, commit, kind }, before) => {
    const folder = await mkdtemp(join(tmpdir(), 'app-'))
    const git = gitIn(folder)
    const get = (which: string) => git('fetch', '--quiet', '--depth', '1', `https://github.com/${repository}.git`, which)
    try {
        await git('init', '--quiet')
        await get(commit)
        await git('checkout', '--quiet', '--detach', commit)
        const rules = await fileRules(folder, commit, git, kind)
        if (before === undefined || rules.some(({ isMet }) => !isMet)) {
            return { rules, risks: [] }
        }

        return { rules, risks: await get(before).then(() => risks(before, commit, git, kind), () => ['The version we looked at is not there any more, so nothing can be compared']) }
    } finally {
        await rm(folder, { recursive: true, force: true })
    }
}

/** An app as `main` has it, and the commit that a person looked at last. */
export async function known(git: Git, path: string): Promise<{ app: App; reviewed: string; added: string; updated: string } | undefined> {
    const at = async (commit: string) => readApp(JSON.parse(await git('show', `${commit}:${path}`).catch(() => 'null')))
    const app = await at('HEAD')
    if (app === undefined) {
        return undefined
    }
    const log = (await git('log', '-z', '--format=%H %cs %B', '--', path)).split('\0').filter(Boolean)
    const first = log.find(text => !text.includes(BY_ITSELF))
    const reviewed = first === undefined ? undefined : await at(first.slice(0, 40))

    return { app, reviewed: reviewed?.commit ?? '', added: log.at(-1)?.slice(41, 51) ?? '', updated: log[0]?.slice(41, 51) ?? '' }
}

/** Names of files come from others, and GitHub would read more into them. */
const plain = (text: string) => text.replaceAll(/[`@<>[\]\r\n|*_~#]/g, ' ').slice(0, 300)
const written = (rules: Rule[]) => rules.map(({ title, isMet, says }) => `- ${isMet ? '✅' : '❌'} ${title}${isMet || says === undefined ? '' : `. ${plain(says)}`}`).join('\n')
const QUESTIONS = [
    'It does what it says, and it is good enough to show',
    'It does not promise profit or give advice',
    'It trades only in accounts of the person who uses it, and never copies from one person to another',
    'It asks before an order, or says clearly when it does not',
    'It sends nothing to other places that the person does not expect',
    'It does not look like an app of TradersPost or of a broker',
]
/** For indicators, strategies and components. The check looked at what they import and reach already. */
const PIECE_QUESTIONS = [
    'It does what it says, and it is good enough to show',
    'It does not promise profit or give advice, and names no results of its own',
    'The same bars give the same values, and nothing looks into the future',
    'It follows its own rules on prices, and never the trades of somebody else',
    'Its code is easy to read, and does nothing that a person does not expect',
]

/** On the commit that was checked, so that it is not checked again. Only this repository can write it. */
const CONTEXT = 'check of the app'
const ANSWERS = { skipped: 'Not about an app', lacking: 'Something is missing', ready: 'Waits for a person', merged: 'On the list' } as const

/** Looks at all pull requests that have no answer yet. Gives how many apps it put on the list by itself. */
export async function checkAll(api: Api, git: Git, lookAt: Look = look): Promise<number> {
    const pulls: Pull[] = await api('GET', `/repos/${PLACE}/pulls?state=open&per_page=100`)
    let merged = 0
    const failed: unknown[] = []
    for (const pull of pulls) {
        try {
            const { statuses } = await api('GET', `/repos/${PLACE}/commits/${pull.head.sha}/status`)
            if (statuses.some(({ context }: { context: string }) => context === CONTEXT)) {
                continue
            }
            const did = await check(pull, api, git, lookAt)
            await api('POST', `/repos/${PLACE}/statuses/${pull.head.sha}`, { context: CONTEXT, state: did === 'lacking' ? 'failure' : 'success', description: ANSWERS[did] })
            console.log(`${pull.number}: ${did}`)
            merged += did === 'merged' ? 1 : 0
        } catch (error) {
            // One that cannot be checked does not hold up the others, and comes again the next time.
            failed.push(error)
        }
    }
    if (failed.length > 0) {
        console.error(...failed)
    }

    return merged
}

/** Gives what it did. */
export async function check(pull: Pull, api: Api, git: Git, lookAt: Look = look): Promise<'skipped' | 'lacking' | 'ready' | 'merged'> {
    const issue = `/repos/${PLACE}/issues/${pull.number}`
    const isMember = ['admin', 'maintain', 'write'].includes((await api('GET', `/repos/${PLACE}/collaborators/${pull.user.login}/permission`).catch(() => undefined))?.permission)
    const files: { filename: string; status: string; sha: string }[] = await api('GET', `/repos/${PLACE}/pulls/${pull.number}/files?per_page=100`)
    const say = async (label: string, body: string) => {
        for (const other of Object.values(LABELS).filter(one => one !== label)) {
            await api('DELETE', `${issue}/labels/${encodeURIComponent(other)}`).catch(() => undefined)
        }
        await api('POST', `${issue}/labels`, { labels: [label] })
        await api('POST', `${issue}/comments`, { body })
    }
    const refuse = async (body: string) => {
        await say(LABELS.lacking, body)

        return 'lacking' as const
    }

    if (isMember && !files.some(({ filename }) => filename.startsWith('apps/'))) {
        return 'skipped'
    }
    const [file] = files
    if (file === undefined || files.length > 1 || !/^apps\/[\w-]+\/[\w.-]+\.json$/.test(file.filename)) {
        return refuse('A pull request is about one app: one file, `apps/<owner>/<repository>.json`. The README says how.')
    }
    if (file.status === 'removed') {
        await say(LABELS.ready, 'This takes an app off the list. A person looks at it.')

        return 'ready'
    }
    const blob = await api('GET', `/repos/${PLACE}/git/blobs/${file.sha}`)
    const app = blob.size > 5_000 ? undefined : readApp(json(Buffer.from(blob.content, 'base64').toString()))
    if (app === undefined || fileOf(app.repository) !== file.filename) {
        return refuse('The file does not say what it should. It needs `name`, `says`, `repository` and the full `commit`, and `kind` when it is no app, and its place is `apps/<owner>/<repository>.json` in small letters.')
    }

    const repository: Repository | undefined = await api('GET', `/repos/${app.repository}`).catch(() => undefined)
    // For this program a private one is not there. One that moved has another name.
    if (repository === undefined || !isSame(repository.full_name, app.repository)) {
        return refuse(`Something is missing:\n\n${written([{ title: 'Everybody can see its code', isMet: false }])}`)
    }
    const old = await known(git, file.filename)
    const rules = [...repositoryRules(repository, pull.user.login, isMember), ...wordRules(app)]
    let risky: string[] = []
    if (repository.size > 100_000) {
        rules.push({ title: 'Less than 100 MB with its history', isMet: false })
    } else {
        const looked = await lookAt(app, old?.reviewed).catch(() => ({ rules: [{ title: 'Its files can be read at that commit', isMet: false }] as Rule[], risks: [] }))
        rules.push(...looked.rules)
        risky = looked.risks
    }
    if (rules.some(({ isMet }) => !isMet)) {
        return refuse(`Something is missing:\n\n${written(rules)}\n\nChange it and send the new commit to this pull request. It is then checked again.`)
    }

    if (old !== undefined) {
        if (old.app.kind !== app.kind) {
            risky.push('It is of another kind now')
        }
        if (old.app.name !== app.name || old.app.says !== app.says) {
            risky.push('Its name or its sentence changed')
        }
        // Somebody else could have written to the branch of this pull request.
        if (!isSame(pull.head.repo?.owner.login ?? '', ownerOf(app.repository)) && !isMember) {
            risky.push('It does not come from the one who owns the app')
        }
        if (risky.length === 0 && !pull.draft) {
            // GitHub refuses when the pull request got a newer commit since the check began.
            await api('PUT', `/repos/${PLACE}/pulls/${pull.number}/merge`, { merge_method: 'squash', sha: pull.head.sha, commit_title: `Update ${app.repository} (#${pull.number})`, commit_message: BY_ITSELF })
            await say(LABELS.update, `This update has nothing that a person has to look at, so it is on the list now.\n\n${written(rules)}`)

            return 'merged'
        }
    }
    const link = old === undefined ? `https://github.com/${app.repository}/tree/${app.commit}` : `https://github.com/${app.repository}/compare/${old.reviewed}...${app.commit}`
    await say(
        LABELS.ready,
        `${old === undefined ? 'The app has what it needs. Now a person looks at it.' : `A person has to look at this update:\n\n${risky.map(one => `- ${plain(one)}`).join('\n')}`}\n\n**For the one who reviews it**, [the ${old === undefined ? 'code' : 'changes since the last review'}](${link}):\n\n${(app.kind === undefined ? QUESTIONS : PIECE_QUESTIONS).map(one => `- [ ] ${one}`).join('\n')}\n\nMerge this to put it on the list. To say no, write why and close it.\n\n<details><summary>What the check looked at</summary>\n\n${written(rules)}\n\n</details>`,
    )

    return 'ready'
}

function json(text: string): unknown {
    try {
        return JSON.parse(text)
    } catch {
        return undefined
    }
}

/** The whole list, from the files on `main`. `isReviewed` is missing when only the check looked at this version. */
export async function list(git: Git, more: (app: App) => Promise<object>): Promise<object[]> {
    const paths = (await git('ls-files', '-z', 'apps/*.json')).split('\0').filter(Boolean)
    const all = await Promise.all(
        paths.map(async path => {
            const one = await known(git, path)

            return one === undefined ? [] : [{ ...one.app, added: one.added, updated: one.updated, isReviewed: one.reviewed === one.app.commit, ...(await more(one.app).catch(() => ({}))) }]
        }),
    )

    return all.flat().toSorted((a, b) => a.name.localeCompare(b.name))
}

/**
 * Apps and the other kinds are apart. Programs that were made before there were others read only `apps`, and would show an indicator as an app that does not
 * start.
 */
export const parted = (all: object[]): { apps: object[]; pieces: object[] } => ({ apps: all.filter(one => !('kind' in one)), pieces: all.filter(one => 'kind' in one) })

/** Each indicator, strategy and component in a folder, with what its maker says of it in traderspost.json. */
export function piecesOf(folder: string, listing: string): object[] {
    const words = readPieces(listing)

    return piecesAt(folder).map(one => ({ kind: one.folder, id: one.id, name: one.name, needs: needsOf([one]), ...words[placeOf(one)] }))
}

/** What is in its code: whether it can place orders, and for what is no app each piece by itself and what its components ask for. */
async function codeOf({ repository, commit, kind }: App): Promise<object> {
    const folder = await mkdtemp(join(tmpdir(), 'app-'))
    const git = gitIn(folder)
    try {
        await git('init', '--quiet')
        await git('fetch', '--quiet', '--depth', '1', `https://github.com/${repository}.git`, commit)
        await git('checkout', '--quiet', '--detach', commit)

        return { canTrade: canTrade(folder), ...(kind !== undefined && { pieces: piecesOf(folder, await readFile(join(folder, 'traderspost.json'), 'utf8').catch(() => '')), needs: needsOf(piecesAt(folder)) }) }
    } finally {
        await rm(folder, { recursive: true, force: true })
    }
}

/** What its page shows: what its traderspost.json says, the path of its icon, and its stars at GitHub. */
async function pageOf({ repository, commit }: App, api: Api): Promise<object> {
    const at = (path: string) => `https://raw.githubusercontent.com/${repository}/${commit}/${path}`
    const text = async (path: string) => fetch(at(path)).then(answer => (answer.ok ? answer.text() : ''))
    const read = async (path: string) => json(await text(path)) as any
    const own = await text('traderspost.json')
    const main = json(own) as any
    const stars = await api('GET', `/repos/${repository}`).then(({ stargazers_count }) => stargazers_count, () => undefined)
    const page = { ...readPage(own), stars }
    const folder = String(main?.client?.folder ?? '.')
    for (const [from, name] of [['.', main?.icon], [folder, (await read(normalize(join(folder, 'app.json'))))?.expo?.icon]]) {
        const path = typeof name === 'string' ? normalize(join(from, name)) : ''
        if (['.png', '.jpg', '.jpeg', '.webp', '.svg'].includes(extname(path).toLowerCase()) && /^[\w./ -]+$/.test(path) && !path.startsWith('..') && (await fetch(at(path), { method: 'HEAD' })).ok) {
            return { ...page, icon: path }
        }
    }

    return page
}

if (import.meta.main) {
    const { GITHUB_TOKEN, GITHUB_API_URL = 'https://api.github.com', GITHUB_OUTPUT } = process.env
    const api: Api = async (method, path, body) => {
        const answer = await fetch(`${GITHUB_API_URL}${path}`, { method, headers: { Authorization: `Bearer ${GITHUB_TOKEN}`, Accept: 'application/vnd.github+json' }, body: body === undefined ? undefined : JSON.stringify(body) })
        if (!answer.ok) {
            throw new Error(`${method} ${path}: ${answer.status}`)
        }

        return answer.status === 204 ? undefined : answer.json()
    }
    const git = gitIn(process.cwd())
    if (process.argv[2] === 'list') {
        await writeFile(process.argv[3] ?? 'apps.json', `${JSON.stringify(parted(await list(git, async app => ({ ...(await pageOf(app, api)), ...(await codeOf(app).catch(() => ({}))) }))), null, 4)}\n`)
    } else {
        const merged = await checkAll(api, git)
        if (GITHUB_OUTPUT !== undefined) {
            await writeFile(GITHUB_OUTPUT, `merged=${merged}\n`, { flag: 'a' })
        }
    }
}
