# Security hardening (December 2026)

This update binds incoming pager addresses as SQL parameters, upgrades the
production dependency lockfile and Docker Node runtime, and hardens session
cookies. It also separates pager ingestion from administrative API access.

API keys can ingest messages by default. An existing key no longer gains full
administrator API access merely by being present in the configuration. A System
Admin can explicitly enable **Full administrator API access** for a trusted key
under Settings > Data & messages > API keys. Leave this disabled for decoder
keys. Review any scripts that previously used a decoder key to manage users,
settings, or aliases and give them a separate key if administrative access is
actually required. Rotate keys that have been shared or exposed.

The production dependency audit reported no known advisories at the time of
this update. This does not replace periodic dependency review or a penetration
test. Older unsupported libraries remain in the project and should be migrated
in a separate compatibility-focused release. The sample configuration also
contains example credentials: replace them before exposing a new installation.

Verification: the isolated container build starts, the targeted SQL-ingest and
API-key privilege tests pass, and `npm audit --omit=dev` reports zero findings.
