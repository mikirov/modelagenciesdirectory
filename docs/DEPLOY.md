# Deploying

One Vercel project with two sets of values: **Production** for the live site and **Preview** for staging. Each set has its own database and bucket on Railway, and its own Stripe keys.

| | Production | Staging (Preview) |
|---|---|---|
| Database | MAD Production DB | MAD Staging DB |
| Bucket | mad-production-files | mad-staging-files |
| Stripe | live keys | sandbox keys |

Vercel's free plan is for personal, non-commercial use. This site charges money, so it needs the Pro plan.

## 1. Connect the repository

Import `mikirov/modelagenciesdirectory` in Vercel. The settings come from `vercel.json`: Frankfurt region, build command and the daily job.

The site can go live before any value is set. The public pages work, and the rest says that registration opens soon.

## 2. Set the values

In **Settings > Environment Variables**. Give each value to Production or Preview, never both. `.env.example` explains each one.

| Name | Where it comes from |
|---|---|
| `DATABASE_URL` | Railway, the database, **Connect > Public Network** |
| `BETTER_AUTH_SECRET`, `FILE_ENCRYPTION_KEY`, `CRON_SECRET` | `openssl rand -base64 32`, a new one for each |
| `S3_ENDPOINT`, `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | Railway, the bucket, **Credentials** |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | See step 4 |
| `SMTP_*` | Your email provider's SMTP server and login |
| `MAIL_FROM` | The name and address messages come from, such as `MAD. <mad@YOUR-DOMAIN>`. Without an address, `SMTP_USER` is used. With Zoho it must be an address of the `SMTP_USER` mailbox; with Brevo, a verified sender or an address on the domain authenticated in Brevo |
| `SITE_URL` | `https://YOUR-DOMAIN`. Production only, once the domain is connected |
| `TEAM_EMAIL` | Optional. The team inbox that gets an email for each new or updated application, and the monthly file for НАП |
| `SUPPORT_EMAIL` | The address people and authorities can write to. Shown in the policies |
| `GOOGLE_SITE_VERIFICATION`, `BING_SITE_VERIFICATION` | Optional. The code from the "HTML tag" method in each tool |
| `GOOGLE_SIGN_IN_ENABLED`, `GOOGLE_CLIENT_*`, `APPLE_*` | Optional, see [SIGN-IN.md](SIGN-IN.md) |

**Store `FILE_ENCRYPTION_KEY` in a password manager as well.** If it is lost, no uploaded file can be opened again.

## 3. Deploy

Each deployment first updates the database, then builds. If the update fails, the deployment stops and the old version stays online.

Check `/api/health` afterwards. It should say `ok`.

## 4. Stripe

```sh
bun run stripe:setup --webhook https://YOUR-DOMAIN
```

It reads `STRIPE_SECRET_KEY` from `.env.local`, creates the products, prices and webhook, and adds the webhook secret to `.env.local`. Copy that secret to Vercel. Running it again changes nothing. For a live key add `--live`.

Then open **Settings > Billing > Customer portal** in Stripe once and save it, so that members can cancel and change their card.

**Prices live only in Stripe.** Every page and checkout read the active monthly euro price whose lookup key is `mad_<membership>_monthly`, for example `mad_represented_model_monthly`. To change a price, add a new price to the product in Stripe and tick *Transfer lookup key* (or move the key in the API). The site picks it up within five minutes. Existing subscribers keep their old price until you move them in Stripe. **Admin > Settings > Pricing** only decides whether each membership is sold through Stripe, free after approval, or not sold. Photographer and brand memberships stay not sold until you decide there. Without an active monthly euro price, a membership shows "price not confirmed" and checkout stays closed.

**Sale documents** need no extra values. They use the webhook, the bucket, `FILE_ENCRYPTION_KEY`, `TEAM_EMAIL` and the daily job. Losing that key makes stored documents unreadable, but each one can be drawn again from its row in `sales`.

To test on your computer: `stripe listen --forward-to localhost:3000/api/stripe/webhook`.

## 5. The first administrator

Register on the site and confirm the address. Then, with the production `DATABASE_URL`:

```sh
bun run admin:grant you@your-domain super_admin
```

Turn on two-factor sign-in before opening `/admin`.

## 6. The domain

Add it under **Settings > Domains**, then set `SITE_URL` for Production and deploy again. Search engines are kept out until this is done. Afterwards, submit `https://YOUR-DOMAIN/sitemap.xml` in Google Search Console.

## Backups

- Turn on daily backups for the production database: Railway, the database, **Backups**. This needs Railway's Pro plan.
- Railway buckets have no versions or backups. Files deleted there are gone.
- Once a quarter, restore a backup into a new database and check that `/api/health` says `ok` against it.

## Going back

In Vercel, open the last good deployment and choose **Instant Rollback**. Database updates only add things, so the previous version keeps working.
