# MAD. Model Agencies Directory

A members' directory where models check agencies before they sign. Reviews need a verified working relationship, and paying never changes a score or the order of results.

Next.js on Vercel, Postgres and private file storage on Railway, memberships through Stripe. The full specification is in [docs/SPEC.md](docs/SPEC.md) and the technical plan in [docs/PLAN.md](docs/PLAN.md).

## Run it locally

You need [Bun](https://bun.sh) and a Postgres database. `bun run db:up` starts one with Docker.

```sh
bun install
cp .env.example .env.local     # then fill in the values
bun run db:migrate
bun run db:seed                # optional: invented examples, prints a password
bun run dev                    # http://localhost:3000
```

Without `SMTP_HOST`, emails are written to `.mail/` instead of being sent. Without `S3_BUCKET`, files go to `.storage/`.

To open `/admin`: register, confirm the address, run `bun run admin:grant you@example.com super_admin`, then turn on two-factor sign-in under Settings.

## Commands

| Command | What it does |
|---|---|
| `bun run test` | Fast tests without a database |
| `bun run test:integration` | Tests against a database with "test" in its name (`TEST_DATABASE_URL`) |
| `bun run test:e2e` | Browser tests. Run `bun run build` first |
| `bun run test:staging` | Browser tests against the deployed staging site. CI runs them after each push to `staging` |
| `bun run typecheck`, `bun run lint` | Static checks |
| `bun run db:generate` | Creates a migration after a schema change |
| `bun run stripe:setup` | Creates the products, prices and portal in Stripe |

## Where things are

| Folder | Contents |
|---|---|
| `app/` | Pages. `(public)`, `(auth)`, `app` for members, `admin` for staff |
| `lib/domain/` | The rules, one file per subject. Every write is an operation declared here |
| `lib/permissions/` | The permission matrix and the checks that read it |
| `lib/api/` | Serves the operations under `/api/v1`. Requests and answers are typed in `lib/api/dto.ts` and `lib/api/types.ts`, and described at `/api/v1/openapi.json` |
| `messages/en/` | All interface text |
| `content/` | Guides and policy drafts |
| `drizzle/` | Database migrations |

The website is a client of its own API, so a mobile app can use the same operations with the same checks.

## More

- [Deploying](docs/DEPLOY.md)
- [Google and Apple sign-in](docs/SIGN-IN.md)
- [Administration and moderation](docs/ADMIN.md)
- [Security](docs/SECURITY.md)
- [Launch checklist and known issues](docs/LAUNCH.md)
