# MAD. brand kit

Start with `MAD-brand-guidelines.pdf`. It explains which file to use and when.

| Folder | What is inside |
| --- | --- |
| `logos` | Six versions in ink, ivory, black and white, as SVG, PNG and PDF |
| `app-icons` | iPhone, Android and browser icons |
| `splash` | Phone launch screens, light and dark |
| `social` | Avatars, covers, posts and stories |
| `stationery` | Business card, letterhead and email signature |
| `icons` | 7 icons from the website and 17 drawn to match for the app |
| `photography` | The four photographs already on the website |
| `fonts` | Bodoni Moda and Inter, with their licences |
| `tokens` | Colours, type, spacing and corners as JSON and CSS |
| `source` | What the kit is built from, including the original brand sheet |

The online version, with components in light and dark: https://claude.ai/artifact/3GNH2XXmrZ4odEBFA2ekKF

## Before you print

- The business card, letterhead and signature contain placeholder details.
- CMYK values are calculated. Ask the printer for a proof.
- The photographs are 960 by 1050 pixels, which is too small for large print.

## Rebuilding

Run `node brand-kit/source/build.mjs` from the repository root for the kit, and `node brand-kit/source/site.mjs` for the logo files and icons the website uses. Both need the repository dependencies installed.
