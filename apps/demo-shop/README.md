# @flaglab/demo-shop

A small store that reads its flags from Flaglab with `@flaglab/sdk-js/react`. Change a flag in Flaglab and the open store changes within seconds, without a reload. It stands in for a customer's application: it talks to Flaglab only through the SDK and a client key.

## Run it

From the repository root:

```sh
cp .env.example .env                              # once
docker compose up --wait                          # PostgreSQL and Valkey
npm run build                                     # the server and the SDK
npm run db:migrate -w @flaglab/server
npm start -w @flaglab/server                      # the server on http://127.0.0.1:3000
```

In a second terminal:

```sh
npm run seed -w @flaglab/demo-shop                # the demo project, its flags and a client key
npm run dev -w @flaglab/demo-shop                 # the store on http://localhost:5173
```

The seed writes `VITE_FLAGLAB_URL` and `VITE_FLAGLAB_CLIENT_KEY` to `apps/demo-shop/.env.local`, which git ignores. Restart `npm run dev` after a seed: Vite reads the file at start.

## The seed

`npm run seed -w @flaglab/demo-shop [environment]` calls the admin API at `FLAGLAB_URL` (default `http://127.0.0.1:3000`). It:

- creates the `demo-shop` project and two flags, with the same targeting in every environment;
- enables both flags in the given environment, `dev` by default;
- revokes the client keys it created before in that environment and creates a new one;
- writes the key and the URL to `.env.local`, keeping the file's other lines. It never prints the key.

Run it again at any time: it puts the flags back as described below and publishes a new version only where something differs.

## What the flags do

| Flag                   | Type    | Targeting                                                                               | In the store                                                                 |
| ---------------------- | ------- | --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `free-shipping-banner` | boolean | `true` when `country` is `DE`, otherwise `false`                                        | A free-shipping banner above the products                                    |
| `checkout-button`      | string  | `express` when `plan` is `pro`; otherwise a rollout by `userId` over all three variants | The checkout button: `Place order`, `Express checkout` or `Buy in one click` |

The header switches between three demo users. Switching calls `setContext()` on the same client, so the flags change at once with no request:

| User  | `userId`     | `country` | `plan` | Banner | Checkout button    |
| ----- | ------------ | --------- | ------ | ------ | ------------------ |
| Anna  | `user-anna`  | `DE`      | `free` | yes    | from the rollout   |
| Ben   | `user-ben`   | `US`      | `pro`  | no     | `Express checkout` |
| Chloé | `user-chloe` | `FR`      | `free` | no     | from the rollout   |

Each flag gets a random salt when it is created, so which variant the rollout gives Anna and Chloé differs between servers.

Before the first configuration arrives, or while Flaglab cannot be reached, the store shows the defaults from its code: no banner and `Place order`. A `checkout-button` value the store does not know also shows `Place order`.

## Try a change

With the store open, turn the banner off in `dev` and watch it disappear:

```sh
curl -X POST http://127.0.0.1:3000/api/v1/projects/demo-shop/flags/free-shipping-banner/environments/dev/disable
```

Turn it back on with `.../enable`.
