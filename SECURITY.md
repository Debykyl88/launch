# Security

Launch runs code from the repository it films. It asks for approval of the exact commands first, and runs them in a temporary copy with a clean environment, but that is not a sandbox. Film code you do not trust inside a container or a VM.

Please report a problem privately: open the Security tab of this repository and choose "Report a vulnerability". Useful reports include a way to run something that was not approved, to get a secret into a take without a warning, or to make `check` or `verify` accept a false claim.

Only the latest version gets fixes.
