// What an app, an indicator, a strategy or a component needs to be on the list, and what in an update a person has to look at. It reads files, and never runs anything of an app.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

/** What can be on the list. One without a kind is an app. */
export const KINDS = ['app', 'indicator', 'strategy', 'component'] as const
export type Kind = (typeof KINDS)[number]

export interface App {
    repository: string
    commit: string
    name: string
    says: string
    /** Missing for an app. */
    kind?: Kind
}

export const CATEGORIES = ['Charts', 'Trading', 'Portfolio', 'Analysis', 'Strategies', 'Options', 'Alerts', 'Other']

/** What people see of an app before they get it: `listing` in its traderspost.json. */
export interface Page {
    category: string
    tags: string[]
    about: string
    /** Paths in the app. */
    screenshots: string[]
}

const PICTURE = /^(?!\/)(?!.*\.\.)[\w./ -]{1,200}\.(?:png|jpe?g|webp)$/i
const textsIn = (value: unknown): string[] => (Array.isArray(value) ? value.filter(one => typeof one === 'string') : [])

/** What is not right is there as it was written, so that `pageRules` can say it. */
export function readPage(text: string): Page {
    const { category, tags, about, screenshots } = (parsed(text)?.listing ?? {}) as Record<string, unknown>

    return { category: typeof category === 'string' ? category : '', tags: textsIn(tags), about: typeof about === 'string' ? about : '', screenshots: textsIn(screenshots) }
}

/** `sizeOf` gives the bytes of a file of the app, or nothing when it is not there. */
export function pageRules({ category, tags, about, screenshots }: Page, sizeOf: (path: string) => number | undefined): Rule[] {
    return [
        { id: 'category', title: 'A category', isMet: CATEGORIES.includes(category), says: `Write one of these as "category" in "listing" of its traderspost.json: ${CATEGORIES.join(', ')}.` },
        { title: 'At most 5 tags of 2 to 20 small letters', isMet: tags.length <= 5 && tags.every(tag => /^[a-z0-9][a-z0-9-]{1,19}$/.test(tag)) },
        { title: 'A text about it of at most 2000 letters, without a link', isMet: about.length <= 2_000 && !/[<>`]|https?:|www\./i.test(about) },
        { title: 'No promise of profit on its page', isMet: !PROMISES.test(`${about}\n${tags.join(' ')}`) },
        { title: 'At most 5 screenshots, as PNG, JPG or WebP of less than 3 MB', isMet: screenshots.length <= 5 && screenshots.every(path => PICTURE.test(path) && (sizeOf(path) ?? Infinity) < 3_000_000) },
    ]
}

/** What people see of one indicator, strategy or component before they get it. */
export interface PieceWords {
    says?: string
    category?: string
    /** A path in the repository. */
    picture?: string
}

/** `pieces` in that `listing`, by the place of each, such as `components/clock`. Without words for one, it is shown with those of its set. */
export function readPieces(text: string): Record<string, PieceWords> {
    const { pieces } = (parsed(text)?.listing ?? {}) as Record<string, unknown>
    const textsOf = (value: unknown) => Object.fromEntries(['says', 'category', 'picture'].flatMap(name => (typeof (value as any)?.[name] === 'string' ? [[name, (value as any)[name]]] : [])))

    return Object.fromEntries(Object.entries(pieces ?? {}).map(([place, value]) => [place, textsOf(value)]))
}

/** `places` are those that are there. */
export function pieceWordRules(words: Record<string, PieceWords>, places: string[], sizeOf: (path: string) => number | undefined): Rule[] {
    const rule = (title: string, isWrong: (words: PieceWords, place: string) => boolean): Rule => {
        const wrong = Object.entries(words).filter(([place, one]) => isWrong(one, place)).map(([place]) => place)

        return { title, isMet: wrong.length === 0, says: wrong.length === 0 ? undefined : `Look at ${some(wrong)} in "pieces" of "listing" in its traderspost.json.` }
    }

    return [
        rule('Words only for what is there', (_, place) => !places.includes(place)),
        rule('For each at most one sentence of 10 to 90 letters, without a link or a promise', ({ says }) => says !== undefined && !(isSentence(says) && !PROMISES.test(says))),
        rule(`For each a category that is one of ${CATEGORIES.join(', ')}`, ({ category }) => category !== undefined && !CATEGORIES.includes(category)),
        rule('For each at most one picture, as PNG, JPG or WebP of less than 1 MB', ({ picture }) => picture !== undefined && !(PICTURE.test(picture) && (sizeOf(picture) ?? Infinity) < 1_000_000)),
    ]
}

/** One thing an app needs. `says` is what to do when it is not there. */
export interface Rule {
    id?: string
    title: string
    isMet: boolean
    says?: string
}

/** Runs git in the folder of an app and gives what it writes. */
export type Git = (...args: string[]) => Promise<string>

const isRepository = (text: unknown): text is string => typeof text === 'string' && /^[\w-]{1,39}\/[\w.-]{1,100}$/.test(text) && !text.includes('..')
const isCommit = (text: unknown): text is string => typeof text === 'string' && /^[0-9a-f]{40}$/.test(text)
export const isSame = (one: string, other: string): boolean => one.toLowerCase() === other.toLowerCase()
export const ownerOf = (repository: string): string => repository.split('/')[0] ?? ''
export const isOurs = (repository: string): boolean => isSame(ownerOf(repository), 'TradersPost')
/** Each app has a file of its own, so that two requests never touch the same one. */
export const fileOf = (repository: string): string => `apps/${repository.toLowerCase()}.json`

export function readApp(value: unknown): App | undefined {
    const { repository, commit, name, says, kind = 'app' } = (value ?? {}) as Record<string, unknown>
    const known = KINDS.find(one => one === kind)
    if (known === undefined || !isRepository(repository) || !isCommit(commit) || typeof name !== 'string' || typeof says !== 'string') {
        return undefined
    }

    return { name, says, repository, commit, ...(known !== 'app' && { kind: known }) }
}

const PROMISES = /guarantee|risk[- ]?free|no[- ]risk|get rich|can(?:no|')t lose|never lose|win[- ]?rate|sure (?:profit|win)|easy money|always (?:wins?|profit)|\d\s*(?:%|percent|x\b)/i

const isSentence = (says: string): boolean => says.length >= 10 && says.length <= 90 && !/[\n<>`@]|https?:|www\./i.test(says)

export function wordRules({ name, says, repository }: Pick<App, 'name' | 'says' | 'repository'>): Rule[] {
    const all = `${name} ${says}`

    return [
        { title: 'A name of 2 to 30 letters', isMet: /^[\p{L}\p{N}][\p{L}\p{N} .'&+-]{1,29}$/u.test(name) },
        { title: 'One sentence of 10 to 90 letters that says what it does, without a link', isMet: isSentence(says) },
        { title: 'No promise of profit, and no numbers about it', isMet: !PROMISES.test(all) },
        ...(isOurs(repository) ? [] : [{ title: 'It does not look as if TradersPost made it', isMet: !/traders\s*post|official/i.test(all) }]),
    ]
}

/** What GitHub says of a repository. */
export interface Repository {
    full_name: string
    private: boolean
    archived: boolean
    size: number
    license: { spdx_id: string | null } | null
}
const LICENCES = ['MIT', 'MIT-0', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', 'ISC', '0BSD', 'Unlicense', 'CC0-1.0', 'MPL-2.0', 'LGPL-3.0', 'GPL-2.0', 'GPL-3.0', 'AGPL-3.0']

/** `isMember` is somebody who works at TradersPost, and may send in its apps. */
export function repositoryRules({ full_name, private: isPrivate, archived, license }: Repository, sender: string, isMember: boolean): Rule[] {
    return [
        { id: 'public', title: 'Everybody can see its code', isMet: !isPrivate && !archived },
        { title: 'It is yours', isMet: isSame(ownerOf(full_name), sender) || (isOurs(full_name) && isMember) },
        { title: 'An open licence, so that others may use and change it', isMet: LICENCES.includes(license?.spdx_id ?? ''), says: 'Put a file LICENSE in it, such as the one of the MIT licence.' },
    ]
}

/** What keys look like, and files that are made to hold them. */
const KEYS = [
    /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
    /\b(?:sk|rk)[-_](?:live|test|ant|proj)[-_][\w-]{16,}/,
    /\bgh[pousr]_\w{30,}/,
    /\bgithub_pat_\w{30,}/,
    /\bAKIA[0-9A-Z]{16}\b/,
    /\bxox[abprs]-[\w-]{10,}/,
    /\beyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{10,}/,
    /TRADERSPOST_TOKEN\s*[=:]\s*["']?(?!mock-token)[\w-]{16,}/,
]
const KEY_FILES = /(?:^|\/)(?:.+\.(?:pem|p12|key|keystore|jks)|id_(?:rsa|ed25519))$/
const SETTINGS = /(?:^|\/)\.env(?:\..+)?$/
/** A setting with a value. What starts like this is in the page of the app anyway, so it is no secret. */
const SECRET_SETTING = /^\s*(?:export\s+)?(?!EXPO_PUBLIC_|VITE_|NEXT_PUBLIC_|#)\w+[ \t]*=[ \t]*\S/m

export const hasKey = (file: string, text: string): boolean => KEY_FILES.test(file) || KEYS.some(key => key.test(text)) || (SETTINGS.test(file) && SECRET_SETTING.test(text))

const MOST_FILES = 3_000
const MOST_BYTES = 30_000_000
/** Packages come from where everybody gets them, and from the releases of TradersPost. */
const FROM = /^https:\/\/(?:registry\.npmjs\.org\/|github\.com\/TradersPost\/)/
const MANIFESTS = /(?:^|\/)(?:package\.json|composer\.json|go\.mod|Cargo\.toml|Gemfile|pyproject\.toml|requirements\.txt|pom\.xml|build\.gradle(?:\.kts)?|Package\.swift|[^/]+\.csproj)$/

/** Looks at the files of a commit, which are also in the folder. */
export async function fileRules(folder: string, commit: string, git: Git, kind: Kind = 'app'): Promise<Rule[]> {
    const files = (await git('ls-tree', '-r', '-z', '--long', commit))
        .split('\0')
        .filter(Boolean)
        .map(line => {
            const [, mode = '', size = '', path = ''] = /^(\d+) \w+ \w+ +(\d+|-)\t(.+)$/s.exec(line) ?? []

            return { mode, size: Number(size) || 0, path }
        })
    const isSmall = files.length <= MOST_FILES && files.reduce((sum, { size }) => sum + size, 0) <= MOST_BYTES
    const isPlain = files.every(({ mode }) => mode.startsWith('100'))
    const first: Rule[] = [
        { title: 'Less than 30 MB, and no links to other files', isMet: isSmall && isPlain },
        { title: 'A README', isMet: files.some(({ path }) => /^readme(?:\.\w+)?$/i.test(path)) },
    ]
    if (!isSmall || !isPlain) {
        // A link could lead out of the folder, so nothing in it is read.
        return first
    }
    const read = (path: string) => readFile(join(folder, path), 'utf8').catch(() => '')
    const keys: string[] = []
    for (const { path } of files) {
        if (hasKey(path, await read(path))) {
            keys.push(path)
        }
    }
    const readAll = (which: RegExp) => Promise.all(files.filter(({ path }) => which.test(path)).map(({ path }) => read(path)))
    const manifests = await readAll(MANIFESTS)
    const strange = (await readAll(/(?:^|\/)package-lock\.json$/)).flatMap(strangers)
    const parts = partsIn(await read('traderspost.json'))

    return [
        ...first,
        ...pageRules(readPage(await read('traderspost.json')), path => files.find(one => one.path === path)?.size),
        { title: 'No keys or passwords in it', isMet: keys.length === 0, says: keys.length === 0 ? undefined : `Look at ${some(keys)}.` },
        ...(kind === 'app' ? [] : [...pieceRules(piecesAt(folder), kind), ...pieceWordRules(readPieces(await read('traderspost.json')), piecesAt(folder).map(placeOf), path => files.find(one => one.path === path)?.size)]),
    ].concat(kind !== 'app' ? [] : [
        { title: 'Its traderspost.json says how to start it', isMet: parts.some(({ start }) => isWords(start)) },
        { title: 'It can be tried with demo data', isMet: parts.some(({ demo }) => isWords(demo)), says: 'It needs a mock, as the apps of TradersPost have, and a demo command in its traderspost.json.' },
        { title: 'Made with the App Kit or an SDK of TradersPost', isMet: manifests.some(text => /traderspost/i.test(text.replace(/"(?:name|description)"\s*:\s*"[^"]*"/g, ''))) },
        { title: 'Its packages come from the usual places', isMet: strange.length === 0, says: strange.length === 0 ? undefined : `Look at ${some(strange)}.` },
    ])
}

/** Where each kind is in a repository, one file for each. An app that has a library reads the same folders. */
export const FOLDERS = { indicators: 'indicator', strategies: 'strategy', components: 'component' } as const
export type Folder = keyof typeof FOLDERS
export const endOf = (folder: string): string => (folder === 'components' ? '.tsx' : '.ts')

/** An indicator, a strategy or a component. */
export interface Piece {
    /** Such as `indicators/trend.ts`. */
    path: string
    folder: Folder
    /** The name of its file, without the end. */
    id: string
    name: string
    text: string
}

/** Its place without the end of the file, such as `indicators/trend`. */
export const placeOf = ({ folder, id }: Pick<Piece, 'folder' | 'id'>): string => `${folder}/${id}`

const isFileOf = (folder: string, file: string) => /^[a-z0-9][\w-]{0,59}\.tsx?$/i.test(file) && file.slice(file.indexOf('.')) === endOf(folder)
/** The name that it gives itself. Nothing of it runs for that. */
export const nameIn = (text: string): string | undefined => /\bname:\s*(['"`])((?:(?!\1)[^\\\n])+)\1/.exec(text)?.[2]

/** What a folder has of them. A link is not followed. */
export function piecesAt(folder: string): Piece[] {
    return (Object.keys(FOLDERS) as Folder[]).flatMap(one => {
        try {
            return readdirSync(join(folder, one), { withFileTypes: true })
                .filter(file => file.isFile() && isFileOf(one, file.name))
                .map(({ name: file }) => {
                    const text = readFileSync(join(folder, one, file), 'utf8')
                    const id = file.slice(0, file.indexOf('.'))

                    return { path: `${one}/${file}`, folder: one, id, name: nameIn(text) ?? id, text }
                })
                .sort((a, b) => a.id.localeCompare(b.id))
        } catch {
            return []
        }
    })
}

/** The files beside it that a piece imports, such as `indicators/trend.ts`. */
export const usesOf = ({ folder, text }: Pick<Piece, 'folder' | 'text'>): string[] =>
    importsIn(text).from.flatMap(from => (from.startsWith('.') ? [join(folder, from).replaceAll('\\', '/')] : []))

/** Every `import` has to be one that can be read. `isPlain` is false for any other way to bring code in. */
function importsIn(text: string): { from: string[]; isPlain: boolean } {
    const code = codeOf(text)
    const imports = [...code.matchAll(/\bimport\s+(?:(type\s)?[^'"`;()]*?\bfrom\s*)?(['"])([^'"\n]+)\2/g)]
    const exports = [...code.matchAll(/\bexport\s+(?:type\s+)?(?:\*(?:\s+as\s+\w+)?|\{[^}]*\})\s*from\s*(['"])([^'"\n]+)\1/g)]

    return { from: [...imports.map(one => one[3] ?? ''), ...exports.map(one => one[2] ?? '')], isPlain: (code.match(/\bimport\b/g) ?? []).length === imports.length && !/\bfrom\s*\/[*/]|\brequire\b/.test(code) }
}

/** Without the lines that are only a comment. One that could end a text or another comment stays. */
const codeOf = (text: string) =>
    text
        .split('\n')
        .filter(line => !/^\s*\/\//.test(line) || /`|\$\{|\*\//.test(line))
        .join('\n')

/** Words with which a piece could reach out of itself: the network, the page around it, what is stored, or code that is made while it runs. */
const REACHES = /\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts|globalThis|window|self|document|navigator|location|parent|opener|localStorage|sessionStorage|indexedDB|caches|cookie|postMessage|Worker|SharedWorker|eval|Function|constructor|__proto__|prototype|Reflect|Proxy|process|Deno|Bun|Buffer|atob|fromCharCode|WebAssembly)\b|\\[ux]/
/** What draws something from elsewhere, or something that is not of React. */
const DRAWS = /https?:|wss?:|['"`]\/\/|\burl\(|data:|javascript:|\b(?:src|srcSet|href|srcDoc|action|formAction|poster|dangerouslySetInnerHTML|innerHTML|outerHTML|ref)\b\s*[=:]|<(?:script|style|iframe|img|image|link|form|object|embed|video|audio|svg:\w+|base|meta)\b/i
const ENGINE = ['@traderspost/engine', '@traderspost/engine/indicators']
/** What a component can use: React, and every package of the App Kit. */
const PARTS = ['react', '@traderspost/react', '@traderspost/ui', '@traderspost/accounts', '@traderspost/orders', '@traderspost/chart', '@traderspost/analytics', '@traderspost/runner', '@traderspost/sdk', ...ENGINE]
const isPart = (from: string) => PARTS.includes(from) || PARTS.some(one => one.startsWith('@') && from.startsWith(`${one}/`) && !from.includes('..'))
/** The types of a component, which each library has. */
export const COMPONENT_TYPES = 'component.ts'

/** What an indicator, a strategy or a component needs. They come into the library of a person by themselves, so they are looked at more closely than an app. */
export function pieceRules(pieces: Piece[], kind: Kind): Rule[] {
    const paths = pieces.map(({ path }) => path)
    const wrong = (is: (piece: Piece) => boolean) => pieces.filter(is).map(({ path }) => path)
    const rule = (title: string, bad: string[], says = ''): Rule => ({ title, isMet: bad.length === 0, says: bad.length === 0 ? undefined : `${says}Look at ${some(bad)}.` })
    const isFine = ({ folder, text }: Piece) => {
        const { from, isPlain } = importsIn(text)

        return isPlain && from.every(one => (one.startsWith('.') ? [...paths, COMPONENT_TYPES].includes(join(folder, one).replaceAll('\\', '/')) : folder === 'components' ? isPart(one) : ENGINE.includes(one)))
    }

    return [
        { title: `At least one ${kind}`, isMet: pieces.some(({ folder }) => FOLDERS[folder] === kind), says: `Put it in the folder ${Object.entries(FOLDERS).find(([, one]) => one === kind)?.[0]}, in a file of its own.` },
        { title: 'At most 40 files, each of less than 100 kB', isMet: pieces.length <= 40 && pieces.every(({ text }) => text.length < 100_000) },
        rule('Each has a name of its own, and an `export default`', wrong(({ text }) => nameIn(text) === undefined || !/^export default\b/m.test(text))),
        rule('No promise of profit in its code either', wrong(({ name, text }) => PROMISES.test(name) || /guarantee|risk[- ]free|no[- ]risk|never lose|easy money|win[- ]?rate\s*(?:of|:)?\s*\d/i.test(text))),
        rule('It imports only the App Kit and its own files', wrong(piece => !isFine(piece)), `An indicator and a strategy have ${ENGINE.join(' and ')}, and a component also react and the packages of the App Kit. `),
        rule(
            'It only calculates and shows: no network, nothing stored, and nothing of the page around it',
            pieces.flatMap(({ path, folder, text }) => {
                const found = REACHES.exec(codeOf(text)) ?? (folder === 'components' ? DRAWS.exec(codeOf(text)) : null)

                return found === null ? [] : [`${path} (${found[0]})`]
            }),
        ),
        // People see it on the list before they get it.
        rule('A component that can place orders says so', wrong(({ folder, text }) => folder === 'components' && TRADES.test(text) && !canOrder(needsOf([{ folder, text }]))), "It has 'orders' or 'sdk' in its `needs`. "),
    ]
}

/** What the components of a set ask for, from `needs` in their code. They get nothing else. */
export const NEEDS = ['symbol', 'prices', 'account', 'history', 'accounts', 'results', 'chart', 'grid', 'test', 'signals', 'orders', 'sdk'] as const
export type Need = (typeof NEEDS)[number]
export const needsOf = (pieces: Pick<Piece, 'folder' | 'text'>[]): Need[] => {
    const all = pieces.flatMap(({ folder, text }) => (folder === 'components' ? (/\bneeds:\s*\[([^\]]*)\]/.exec(text)?.[1]?.match(/\w+/g) ?? []) : []))

    return NEEDS.filter(need => all.includes(need))
}

/** Whether it gets something that can place an order. */
export const canOrder = (needs: readonly Need[] = []): boolean => needs.includes('orders') || needs.includes('sdk')

const isWords = (value: unknown) => Array.isArray(value) && value.length > 0 && value.every(one => typeof one === 'string')

function partsIn(text: string): { start?: unknown; demo?: unknown }[] {
    try {
        const { client, server } = JSON.parse(text)

        return [client, server].filter(part => typeof part === 'object' && part !== null)
    } catch {
        return []
    }
}

const some = (names: string[]) => names.slice(0, 3).join(', ') + (names.length > 3 ? ` and ${names.length - 3} more` : '')

type Packages = Record<string, { resolved?: unknown; link?: unknown }>
const packagesIn = (lock: string): Packages => JSON.parse(lock).packages ?? {}

function strangers(lock: string): string[] {
    try {
        return Object.entries(packagesIn(lock))
            .filter(([, { resolved, link }]) => resolved !== undefined && link !== true && !FROM.test(String(resolved)))
            .map(([name]) => name.replace(/^.*node_modules\//, ''))
    } catch {
        return ['package-lock.json']
    }
}

const PICTURES = /\.(?:png|jpe?g|webp|gif|ico|svg|woff2?|ttf|otf|mp3|wav)$/i
/** What starts an app, or changes what it may do. */
const STARTS = /(?:^|\/)(?:traderspost\.json|\.npmrc|\.env(?:\..+)?|Dockerfile|[^/]+\.(?:sh|ps1|bat|cmd))$/
const LOCKS = /(?:^|\/)(?:yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|npm-shrinkwrap\.json|composer\.lock|go\.sum|Cargo\.lock|Gemfile\.lock|uv\.lock|poetry\.lock|[^/]*gradle\.lockfile|Package\.resolved)$/
/** Places an order, in the SDKs, the App Kit and the API. */
const ORDERS = /orders?\s*(?:\(\))?\s*(?:\.|->|::)\s*(?:create|place|submit|send|modify|replace|update)|(?:create|place|submit|send|modify|replace)_?orders?\b|\/orders?\b|webhook/i
const HIDES = String.raw`(^|[^A-Za-z_])(eval|atob) *\(|new +Function|fromCharCode|child_process|execSync|shell_exec|subprocess|import *\( *[^'"\` ]`
/** No person writes lines like that. */
const LONG_LINE = 3_000

/**
 * What in the newer commit a person has to look at, compared with the one that a person looked at last. Empty when an update can go through by itself.
 * It is a sieve and no proof: it finds what usually comes with a bad update.
 */
export async function risks(before: string, now: string, git: Git, kind: Kind = 'app'): Promise<string[]> {
    const lines = async (...args: string[]) => (await git(...args)).split('\n').filter(Boolean)
    const show = (commit: string, path: string) => git('show', `${commit}:${path}`).catch(() => '')
    const changed = (await git('diff', '--no-renames', '--name-only', '-z', before, now)).split('\0').filter(Boolean)
    const is = (path: string) => (text: RegExp) => text.test(path)
    const code = changed.filter(path => !PICTURES.test(path) && !/\.(?:md|txt)$|(?:^|\/)(?:LICENSE|NOTICE)$/i.test(path))
    const found: string[] = []
    const add = (title: string, which: string[]) => which.length > 0 && found.push(`${title}: ${some([...new Set(which)])}`)

    /** What is in the files of one commit and was not there before. */
    const more = async (pattern: string, ...what: string[]) => {
        const grep = (commit: string): Promise<string[]> =>
            lines('grep', ...what, '-hIE', pattern, commit, '--', ':!*.md', ':!*package-lock.json').catch(error => {
                // Nothing found is 1. Anything else is not an answer.
                if ((error.code ?? error.status) === 1) {
                    return []
                }
                throw error
            })
        const old = new Set(await grep(before))

        return (await grep(now)).filter(line => !old.has(line))
    }
    add('It talks to new addresses', await more(String.raw`(https?|wss?)://[A-Za-z0-9._-]+`, '-o'))
    add('It has code that can hide what it does', (await more(HIDES)).map(line => line.trim().slice(0, 60)))
    // A picture can say what the texts must not.
    const { icon, client } = (parsed(await show(now, 'traderspost.json')) ?? {}) as { icon?: unknown; client?: { folder?: unknown } }
    const expo = parsed(await show(now, join(String(client?.folder ?? '.'), 'app.json')))?.expo?.icon
    const page = await show(now, 'traderspost.json')
    const shown = [...readPage(page).screenshots, ...Object.values(readPieces(page)).map(({ picture }) => picture), icon, expo === undefined ? undefined : join(String(client?.folder ?? '.'), String(expo))].flatMap(path => (typeof path === 'string' ? [join(path)] : []))
    add('The pictures of its page changed', changed.filter(path => shown.includes(path)))
    add('The way it starts or its page changed', changed.filter(path => is(path)(STARTS)))

    const isManifest = (path: string) => is(path)(MANIFESTS)
    const packages = changed.filter(path => is(path)(LOCKS) || (isManifest(path) && !path.endsWith('package.json')))
    for (const path of changed.filter(one => one.endsWith('package.json'))) {
        const scripts = async (commit: string) => parsed(await show(commit, path))?.scripts ?? {}
        if (JSON.stringify(await scripts(before)) !== JSON.stringify(await scripts(now))) {
            found.push(`The commands in ${path} changed`)
        }
        // Without a lock file nobody knows which version people get.
        if ((await show(now, path.replace(/package\.json$/, 'package-lock.json'))) === '') {
            packages.push(path)
        }
    }
    for (const path of changed.filter(one => one.endsWith('package-lock.json'))) {
        const from = async (commit: string) => Object.entries((parsed(await show(commit, path))?.packages ?? {}) as Packages).map(([name, { resolved }]) => ({ name: name.replace(/^.*node_modules\//, ''), resolved: String(resolved) }))
        const old = new Set((await from(before)).map(({ resolved }) => resolved))
        packages.push(...(await from(now)).filter(({ resolved }) => !old.has(resolved) && !/^https:\/\/(?:github\.com\/TradersPost\/|registry\.npmjs\.org\/@traderspost\/)/.test(resolved)).map(({ name }) => name))
    }
    add('It uses other packages', packages)

    const unreadable = (await lines('diff', '--no-renames', '--numstat', before, now)).flatMap(line => (line.startsWith('-\t-\t') ? [line.slice(4)] : [])).filter(path => !PICTURES.test(path))
    const ordering: string[] = []
    for (const path of code.filter(one => !/package(?:-lock)?\.json$/.test(one))) {
        const text = await show(now, path)
        if (text.split('\n').some(line => line.length > LONG_LINE)) {
            unreadable.push(path)
        }
        if (!/(?:^|\/)(?:mocks?|tests?|e2e)\/|\.(?:test|spec)\./.test(path) && (ORDERS.test(text) || ORDERS.test(await show(before, path)))) {
            ordering.push(path)
        }
    }
    // With the client in its hands a component can hide an order in many ways, also in a file it shares with the others.
    if (kind !== 'app') {
        const components = (await lines('ls-tree', '--name-only', now, 'components/')).filter(path => path.endsWith('.tsx'))
        const texts = await Promise.all(components.map(path => show(now, path)))
        if (texts.some(text => canOrder(needsOf([{ folder: 'components', text }])))) {
            ordering.push(...changed.filter(path => path.startsWith('components/')))
        }
    }
    add('It has files that a person cannot read', unreadable)
    add('The part that places orders changed', ordering)
    // Also in a set that calls itself an indicator: people get all that is in it.
    if (kind !== 'app' && (await lines('ls-tree', '--name-only', now, 'strategies/')).length > 0) {
        add('When it buys and sells changed', changed.filter(path => is(path)(/^(?:strategies|indicators)\/[^/]+\.ts$/)))
    }

    return found
}

function parsed(text: string): { scripts?: object; packages?: object; listing?: unknown; expo?: { icon?: unknown } } | undefined {
    try {
        return JSON.parse(text)
    } catch {
        return undefined
    }
}

/** Asks for the right to trade, or sends an order with the App Kit, an SDK or the API. */
const TRADES = /tradeScopes|write:trading|Write_?Trading|@traderspost\/(?:[\w-]+\/)?orders['"]|orders?\s*(?:\(\))?\s*(?:\.|->|::)\s*(?:create|place|submit|send)\b|(?:create|place|submit|send)_?orders?\b|connection-accounts\/[^'"`\s]+\/orders|signals?\s*(?:\.|->|::)\s*(?:create|send)\b/i
const CODE = /\.(?:[cm]?[jt]sx?|py|rb|go|rs|php|java|kt|cs|swift)$/
const NOT_THE_APP = /^(?:node_modules|vendor|dist|build|target|mocks?|tests?|e2e|docs|ios|android|\..+)$|\.(?:test|spec)\./

/**
 * Whether an app can place orders, from its code. People see it before they get the app. It is a sieve and no proof: what holds is the sign-in, where they see
 * what the app may do.
 */
export function canTrade(folder: string): boolean {
    let left = 2_000
    const look = (at: string): boolean =>
        readdirSync(at, { withFileTypes: true }).some(one => {
            if (NOT_THE_APP.test(one.name) || left-- <= 0) {
                return false
            }
            const path = join(at, one.name)

            return one.isDirectory() ? look(path) : one.isFile() && CODE.test(one.name) && statSync(path).size < 1_000_000 && TRADES.test(readFileSync(path, 'utf8'))
        })

    return look(folder)
}
