# Verification

## Automated checks

Run from this directory:

```bash
npm install
npx playwright install chromium
npm run check
```

`npm run test:unit` runs the fast unit and manifest checks. `npm run test:browser` runs the DOM and collector checks in Chromium. `node --test tests/extension.test.js` loads the unpacked MV3 extension in Chromium and exercises the dashboard and a real download for Web A and Web K fixtures.

The fixtures are deliberately based on the distinct Web A and Web K DOM contracts. They verify behavior, not the availability of a particular Telegram account or the current production markup on every locale.

## Authenticated Web A/K check

A real session is required for the final compatibility check. Do not put cookies, passwords, session files, or access tokens in this repository or in command output. Use a disposable test account and a chat you have permission to archive.

1. Use a separate Chromium profile that is already signed in to Telegram Web. Keep the profile path local.
2. Open the exact test chat in Web A or Web K and close other Telegram tabs.
3. Run the harness with the profile and exact chat URL:

```bash
TELEGRAM_PROFILE_DIR="/absolute/path/to/test-profile" \
TELEGRAM_TEST_URL="https://web.telegram.org/k/#-1001234567890" \
npm run test:live
```

Repeat with a Web A URL:

```bash
TELEGRAM_PROFILE_DIR="/absolute/path/to/test-profile-a" \
TELEGRAM_TEST_URL="https://web.telegram.org/a/#-1001234567890" \
npm run test:live
```

The harness loads the unpacked extension, waits for real rendered messages, runs the collector through the extension port, acknowledges batches, and prints only aggregate counts and field-availability statistics. It does not print message bodies or credentials. It fails on zero messages, duplicate identities, or an extraction error. `TELEGRAM_TEST_TIMEOUT_MS` can adjust the six-minute default timeout.

## Current verification boundary

The sandbox used for implementation has no authenticated Telegram profile or interactive Telegram session. Accordingly, authenticated production Web A/K extraction has **not** been claimed as run here. The automated Chromium fixtures and packaged MV3 tests are real executed checks; the live harness above is provided for the required final on-session verification. A `boundary` export result must be reviewed alongside the chat's beginning marker and the known limitations of DOM-only collection.
