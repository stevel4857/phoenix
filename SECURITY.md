# Security policy

## This fork

Phoenix on this fork can install a newer Windows setup from GitHub Releases of stevel4857/phoenix. It accepts a setup file only when all of these are true:

- The address starts at https://github.com/stevel4857/phoenix/
- Any redirect ends on that same address, or on objects.githubusercontent.com, or on release-assets.githubusercontent.com
- The build number is strictly higher than the copy that is running
- The SHA256SUMS.txt file published with the setup matches the file that was downloaded

If any of those checks fail, Phoenix does not run the setup.

## Reporting a vulnerability

If you find a security problem in this fork, do not open a public issue and do not post it in a pull request.

Report it privately here:

https://github.com/stevel4857/phoenix/security/advisories/new

Problems in the upstream Phoenix project that are not about this fork's installer should be reported to the upstream project:

https://github.com/phcode-dev/phoenix/security/advisories/new
