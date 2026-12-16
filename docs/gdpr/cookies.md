# Cookie and browser-storage register

## Current cookies

| Name | Purpose | Set by | Lifetime | Classification | Flags | Change control |
| mad.session_token | Keeps the member signed in; holds a random code, not a name or password | MAD. | 14 days after last use, or until sign-out | Strictly necessary | HttpOnly, SameSite, Secure and `__Secure-` prefix on the live site | Requires a cookie-policy update and a new policy version |
| mad.two_factor | Remembers that the password was accepted while the second step is entered | MAD. | 10 minutes | Strictly necessary | HttpOnly, SameSite, Secure and `__Secure-` prefix on the live site | Requires a cookie-policy update |
| mad.state | Protects Google and Apple sign-in against a swapped callback | MAD. | 5 minutes | Strictly necessary | HttpOnly, SameSite, Secure and `__Secure-` prefix on the live site | Requires a cookie-policy update |
| mad-theme | Remembers light, dark or system appearance; contains only `light`, `dark` or `system` | MAD. | 1 year | Functional | SameSite=Lax; not HttpOnly; not Secure | Requires a cookie-policy update |

## Other browser storage

The site stores nothing in local storage or session storage. The theme is kept in the `mad-theme` cookie.

## Measurement without cookies

Vercel Analytics and Speed Insights are loaded in `app/layout.tsx`. They measure aggregate page views and page speed without cookies and without recognising individual visitors. The data is not used for advertising or profiling and is not combined with an account. The privacy notice discloses this processing.

## No advertising or tracking

There are no advertising cookies, tracking pixels, fingerprinting scripts or third-party content that could set cookies on MAD. pages.

## Third-party sites

Paying or managing a payment opens a Stripe page. Signing in with Google or Apple opens that company's page. Those sites may use their own cookies; they cannot read MAD. cookies, and MAD. cannot read theirs.

## Change control

Before adding any cookie or browser storage:

1. Decide whether it is strictly necessary or functional.
2. If consent is required, add a consent mechanism before it is set.
3. Update this register and the public cookie policy.
4. Add or update the Playwright test in `tests/e2e/policies.spec.ts` so the policy and the browser agree.
5. Publish a new policy version.
