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

Create a project with the flags below and a client key for one of its environments through the admin API. Then copy `apps/demo-shop/.env.example` to `apps/demo-shop/.env.local`, which git ignores, and fill in the key. In a second terminal:

```sh
npm run dev -w @flaglab/demo-shop                 # the store on http://localhost:5173
```

Vite reads `.env.local` at start, so restart `npm run dev` after changing it. Without a client key and a URL, the store shows what is missing.

## The flags it reads

| Flag                   | Type    | Values                            | In the store                                                                 |
| ---------------------- | ------- | --------------------------------- | ---------------------------------------------------------------------------- |
| `free-shipping-banner` | boolean | `true`, `false`                   | A free-shipping banner above the products                                    |
| `checkout-button`      | string  | `classic`, `express`, `one-click` | The checkout button: `Place order`, `Express checkout` or `Buy in one click` |

Before the first configuration arrives, or while Flaglab cannot be reached, the store shows the defaults from its code: no banner and `Place order`. A `checkout-button` value the store does not know also shows `Place order`.

The header switches between three demo users. Switching calls `setContext()` on the same client, so the flags change at once with no request:

| User  | `userId`     | `country` | `plan` |
| ----- | ------------ | --------- | ------ |
| Anna  | `user-anna`  | `DE`      | `free` |
| Ben   | `user-ben`   | `US`      | `pro`  |
| Chloé | `user-chloe` | `FR`      | `free` |
