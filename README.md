# The community of TradersPost

Trading apps, indicators, strategies and components that people made with the [App Kit](https://github.com/TradersPost/traderspost-app-kit) and the SDKs of TradersPost, and share with everybody. Each one stays in the repository of its maker. Here is only the list.

## Send in your app

Open a pull request with one new file, `apps/<owner>/<repository>.json`, with its path in small letters:

```json
{
    "name": "Order pad",
    "says": "Buy and sell with the keys of your keyboard",
    "repository": "ann/order-pad",
    "commit": "the full id of the commit, 40 letters and numbers"
}
```

For an indicator, a strategy or a component, the same file says what it is, as `"kind": "indicator"`. See [below](#indicators-strategies-and-components).

### The page of your app

Say in its `traderspost.json` what people see before they get it:

```json
{
    "icon": "icon.png",
    "listing": {
        "category": "Trading",
        "tags": ["futures", "keyboard"],
        "about": "For traders who do not want to reach for the mouse.\n\nEach key has one job, and you choose which.",
        "screenshots": ["docs/one.png", "docs/two.png"]
    }
}
```

- **category**, which each app needs: Charts, Trading, Portfolio, Analysis, Strategies, Options, Alerts or Other
- **tags**: up to 5, in small letters. People search by them
- **about**: up to 2000 letters. An empty line (`\\n\\n`) begins a new paragraph
- **screenshots**: up to 5, as PNG, JPG or WebP of less than 3 MB. The first one is the large one. Show demo data, never your own
- **icon**: a square picture, as PNG, JPG, WebP or SVG

Who made it comes from GitHub: your name, your picture and what you say about yourself there.

### What happens then

A check answers in the pull request, usually within half an hour, and says what is missing. Then a person looks at the app, and when they merge it, it is on the list.

### What an app needs

- It is public on GitHub, and it is yours
- An open licence, and a README
- It is made with the App Kit or an SDK of TradersPost
- Its `traderspost.json` says how to start it, and has a `demo` that works with demo data
- No keys or passwords, no links to other files, and less than 30 MB
- Packages from npm or from the releases of TradersPost
- A name and one sentence that do not promise profit, and do not look as if TradersPost made it

### What we do not take

- Apps that promise profit or tell people what to buy or sell
- Apps that copy trades from one person to another, or ask for a password or key of somebody
- Apps that place an order without the person knowing
- Apps that send data to places the person does not expect

## Indicators, strategies and components

The `kind` in the file is `indicator`, `strategy` or `component`. Without one it is an app. A repository can hold several of them. Each is on the list by itself, and people get only those they want, with what those need:

```
README.md
LICENSE
traderspost.json         only its "listing", as for an app
indicators/trend.ts      export default defineIndicator({ … })
strategies/above.ts      export default defineStrategy({ … })
components/clock.tsx     export default defineComponent({ … })
```

```json
{
    "kind": "strategy",
    "name": "Above the trend",
    "says": "Is long while the price is above its average",
    "repository": "ann/above-the-trend",
    "commit": "the full id of the commit, 40 letters and numbers"
}
```

Call a set that has strategies a `strategy`. People can change what they get, and run a strategy on past prices or in accounts of their own.

With more than one, say in the `listing` of `traderspost.json` what each is, by its place. All three are optional, and without them it has the words of the whole set:

```json
{
    "listing": {
        "category": "Strategies",
        "pieces": {
            "components/clock": {
                "says": "The time in New York, and whether the market is open",
                "category": "Other",
                "picture": "docs/clock.png"
            }
        }
    }
}
```

`says` has 10 to 90 letters, and a picture is a PNG, JPG or WebP of less than 1 MB.

They need no program to start and no demo. In place of that, each file

- has a `name` of its own, an `export default`, and one piece in it
- imports only `@traderspost/engine` and files beside it. A component also imports `react`, every package of the [App Kit](https://github.com/TradersPost/traderspost-app-kit), `@traderspost/sdk` and the types in `../component.ts`
- only calculates and shows: no network, nothing stored, no links or pictures from elsewhere, and nothing of the page around it. So words such as `fetch`, `window` and `document` are not in its code. A comment on a line of its own may have them
- is less than 100 kB, and there are at most 40

A component says what it needs, as `needs: ['symbol', 'prices']`, and gets nothing else. With `orders` or `sdk` it can place orders. The list says so to people, and a person looks at each change of it.

| It asks for | And gets                                                        |
| ----------- | --------------------------------------------------------------- |
| `symbol`    | The symbol in front, and a way to show another one              |
| `prices`    | Live prices of it and of a list of its own                      |
| `account`   | Positions, open orders, profit and balance of the chosen account |
| `history`   | The same, with the orders that are over                         |
| `accounts`  | All accounts at once                                            |
| `results`   | How the account traded in the last 90 days                      |
| `chart`     | A live chart of the symbol, with the trades on it               |
| `grid`      | Several charts beside each other                                |
| `test`      | A strategy on past prices, the same one for all parts of a test |
| `signals`   | Word of each order that fills                                   |
| `orders`    | The order form, one-tap trading, and closing and canceling      |
| `sdk`       | The client of the SDK, for every call there is                  |

The [components of the App Kit](https://github.com/TradersPost/traderspost-app-kit/tree/main/components) show how.

A strategy follows its own rules on prices. One that follows the trades of somebody else does not get on the list. And none of them names a win rate or a return: a test on past prices is simulated.

## Updates

Change the `commit` in the file of your app, in a new pull request. People get exactly that commit, and never one that is not here.

**Most updates go through by themselves**, usually within half an hour. A person only looks when something changed that can do harm, compared with the last version a person looked at:

- new addresses it talks to
- other packages, or other commands to start it
- the part that places orders
- code or files that a person cannot read
- its name, its sentence, its kind, or the texts and pictures of its page
- when a strategy buys and sells

This finds what usually comes with a bad update. It does not prove that an update is good.

## Take an app off

Open a pull request that deletes its file. Is something wrong with an app of somebody else? [Tell us](https://github.com/TradersPost/community/issues/new). Who has an app already keeps their copy.

## Good to know

The maker of an app is responsible for it, not TradersPost. Being on this list is no advice and no recommendation. Trading can lose money. Try an app with demo data first.

## For those who review

- The check puts `ready to review` on what waits for you, with what to look at and a link to the changes
- The list says whether an app can place orders. The check reads that from its code
- Merging puts it on the list. To say no, write why and close it
- To take an app off at once, delete its file on `main`

The apps of TradersPost itself are in `official.json`, in the order of the menu, each at one commit. Only people of TradersPost change it.

The list is `apps.json` on the branch `list`, made from the files here. Apps are in `apps`, and all other kinds in `pieces`, so that a program that knows only apps does not show them. Do not change it by hand. The check is in `src`. It reads apps and never runs them. Try a change of it with `node --test`.
