# Google and Apple sign-in

A button appears on the sign-in and registration pages once all values for that provider are set. Google also needs `GOOGLE_SIGN_IN_ENABLED=true`. Nothing else needs to change.

Use a separate registration for staging, so a mistake there cannot affect the live site.

## Google

1. Open [Google Cloud Console](https://console.cloud.google.com), create a project and go to **Google Auth Platform**.
2. Fill in **Branding** with the site name, support address, home page, privacy notice and terms. Choose **External** as the audience. Use **MAD. Model Agencies Directory** as the app name, matching the home page, and public `https://www.YOUR-DOMAIN` addresses that Google's reviewer can open without signing in. The home page and privacy notice must stay reachable without Vercel deployment protection.
3. Under **Clients**, create a client of the type **Web application**.
   - Authorised JavaScript origin: `https://YOUR-DOMAIN`
   - Authorised redirect URI: `https://YOUR-DOMAIN/api/auth/callback/google`
   - For local work, add `http://localhost:3000` and `http://localhost:3000/api/auth/callback/google`.
4. Set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `GOOGLE_SIGN_IN_ENABLED=true`.
5. Publish the app under **Audience**. Until then, only listed test users can sign in. We ask for name and email only, which does not need Google's longer review.

## Apple

Needs a paid Apple Developer membership. Apple does not accept `localhost`, so test on staging.

1. In [Certificates, Identifiers and Profiles](https://developer.apple.com/account/resources), create an **App ID** with **Sign in with Apple** turned on. The later iPhone app can use the same one.
2. Create a **Services ID**, for example `com.yourcompany.mad.web`. Turn on **Sign in with Apple** and configure it:
   - Domain: `YOUR-DOMAIN`
   - Return URL: `https://YOUR-DOMAIN/api/auth/callback/apple`
3. Create a **Key** with **Sign in with Apple**. Download the `.p8` file. Apple lets you download it once.
4. Set the values:
   - `APPLE_CLIENT_ID`: the Services ID
   - `APPLE_TEAM_ID`: shown at the top right of the developer site
   - `APPLE_KEY_ID`: the ID of the key
   - `APPLE_PRIVATE_KEY`: the whole contents of the `.p8` file, including the first and last line
5. Under **Services > Sign in with Apple for Email Communication**, register the domain and address that our emails come from. Otherwise people who hide their address receive nothing.

Apple's secret expires every six months. We create it from the key each time the site starts, so there is nothing to renew.

Both companies have rules for the look of these buttons, including their logo. Ours carry the text only. Add the official artwork from [Google](https://developers.google.com/identity/branding-guidelines) and [Apple](https://developer.apple.com/design/resources/) to `components/auth/social-buttons.tsx` before launch. Apple checks this when you submit the mobile app.

## How it behaves

- "Sign in" never creates an account. Creating one happens on the registration page, after the terms are shown, and the acceptance is recorded.
- An existing account is joined only when the address is confirmed on both sides.
- A member with two-factor sign-in has to use password and code. Google and Apple would skip the second step, so they are refused. This covers every administrator.
- We keep no access tokens and no profile picture.
