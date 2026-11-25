# Bloom Custom security policy

## Supported version

Security fixes target the latest Bloom Custom release only. This fork is maintained separately from upstream Bloom.

## Reporting a vulnerability

Do not put exploit details, credentials, or private data in a public issue or discussion. This repository is currently private, so GitHub's public-repository private vulnerability reporting form is not available to outside reporters.

If you have access to this repository, contact its owner privately and ask them to open a draft advisory under **Security → Advisories**. If you do not have a private contact channel, open an issue asking for one without including vulnerability details. Do not send Bloom Custom reports to the upstream Bloom repository.

Please include the affected Bloom Custom and Windows versions, reproduction steps, impact, and any suggested fix. The maintainers will coordinate disclosure and a patched installer when a fix is ready.

## Scope

Bloom Custom can manage windows, launch applications, control media and devices, and start with Windows. Reports about unsafe webview-to-Rust IPC, arbitrary file access or code execution, privilege escalation, installer integrity, and dependency supply-chain issues are especially relevant.
