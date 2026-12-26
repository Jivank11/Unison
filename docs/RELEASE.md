# Release verification

Run these checks from the repository root before publishing a release.

~~~sh
npm ci
npm run lint
npm run build
npm test
npm audit
npm run test:browser
git diff --cached --check
git diff --cached --stat
~~~

See [README](../README.md#verification) for browser, MongoDB, and Mailpit options. GitHub Actions runs install, lint, the Node suite, and the build with a MongoDB service. Browser and device checks are run separately.

The committed environment examples contain defaults and placeholders. Local environment files, package credentials, private keys, service data, build output, and test reports are excluded with `.gitignore`. Populate provider credentials directly in the hosting environment when deployment is approved.

## Regenerate screenshots

Build the client, then run `node --test server/browser/screenshots.js`. The capture runs in an isolated MongoDB database and uses fictional accounts, randomized temporary passwords, and synthetic conversation data. Set `TEST_MONGODB_URI` or `UNISON_TEST_BROWSER` if needed. The PNG files are saved in `docs/screenshots/`.
