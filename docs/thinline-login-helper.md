# ThinLine login helper (staged)

This opt-in broker lets a logged-in, active CWA user with `viewRadio` open a
ThinLine account using a 60-second, single-use handoff token. It never accepts
the user's CWA password and does not change the current CWA or ThinLine login
routes while disabled.

The CWA side is disabled by default (`integrations.radio.thinLineLoginHelperEnabled`).
It expects `thinLinePublicUrl` to be the HTTPS ThinLine origin, a matching
`thinLineServerId`, and a separate server-only `thinLineLinkToken`. The last
secret must also be set as `THINLINE_LINK_TOKEN` on the authenticated bridge.
It must not be the normal call-history bridge token.

The bridge's `POST /users/pin` lookup is read-only, accepts only its separate
link token, and returns only an active verified account's PIN. CWA passes that
PIN to ThinLine's own Central Management session handler via the documented
`/api/user/servers` response. CWA's `/api/user/me` response completes the
handoff. Neither endpoint accepts a CWA browser cookie or ordinary API key.

## Historical pilot status (14 November 2026)

The handoff-only build is deployed on CWA and ThinLine for `rodgrech-adm` only.
The live browser test returned HTTP 200 from both `/api/user/servers` and
`/api/user/me`, and the user confirmed that ThinLine opens. ThinLine still
reports `centralManagementEnabled: false`; ordinary login remains available.
The existing ThinLine account is still in group 1 with its original scope.
The `CWA` group (ID 2) is reserved for a later create-only provisioning step.
No new listeners are auto-created or revoked by this pilot.

## Provisioning considerations from the pilot

ThinLine's Central Management switch also changes its direct sign-in page and
expects additional Central Management authentication/registration endpoints.
CWA does not yet implement those endpoints. Moreover, ThinLine's current
`CMAuthSessionHandler` calls `applyCentralUserGrant` with unrestricted systems
and talkgroups, which can overwrite an existing listener's scope. The existing
`rodgrech-adm` account must be tested without changing its PIN or permissions.

The separate ThinLine worktree at `thinline-cwa-helper-work` contains the
handoff-only patch. With `CWA_HANDOFF_ENABLED=true` and a HTTPS management URL,
it accepts a CWA handoff without changing direct sign-in or overwriting an
existing listener's PIN/group/scope.

The new ThinLine `CWA` user group is ID 2. The current `rodgrech-adm` ThinLine
account belongs to group 1, which the pilot deliberately preserves. Before
linking newly approved users, add a create-only provisioning path assigning
group 2 and a revocation path for disabled CWA accounts.

The CWA source also includes per-user radio-session proxy routes. These need
the corresponding ThinLine server changes and configuration; the historical
pilot results above do not establish that every CWA account was provisioned.
