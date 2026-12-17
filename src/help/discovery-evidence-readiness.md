# Read Discovery Evidence readiness

For Super Admins

In the [Framework Package editor](framework-package-editor.md), open **Discovery Policy** and find **Discovery Evidence readiness**. Check that the package version is the one you intend to validate.

- **Unresolved** — For a section mapping, check the section key, exact Runtime path and UI Contract binding. Correct the mapping on an editable draft. For a policy reference, open **Saved unresolved references** and read the reason. If an implementation is missing or unverified, send the package key, version, field and message to Framework Package Engineering. Entering an identifier alone cannot verify a binding.
- **Legacy fallback** — This version has no declared Discovery Policy. Check whether the package should use the existing fallback. If a policy is required, work on an editable draft and validate it before activation. A passed checkpoint alone cannot confirm a declared policy.
- **Not run or Stale** — For **Stale**, keep a copy of any unsaved edits, then reload the saved version and reopen **Discovery Policy**. Check the version and last run time. If **Blocked** appears, the latest result still has issues. Follow the guidance below. If the result remains stale or no check has run, open **Integrity** and choose **Re-run Checkpoint** when available. Use **Validate Package** only on an eligible draft.
- **Blocked** — Read each reported issue. Correct the named field or reference, save and validate again. If the issue persists, give the package owner the version, field and exact message.
- **Passed or Passed with warnings** — Review warnings and confirm the saved result still applies after any edits. A passed configuration check covers only the reported rule.
- **Preview only or Validation not confirmed** — Reopen after validation and check the saved dependency lock. Do not rely on a computed preview.
- **Not evaluated here** — The editor has no result for this question. Check actual evidence in the selected customer Runtime. Report a missing required package check with its field and criterion.

Source, acquisition, hash, lineage, owner and admission settings describe requirements. For example, a required hash does not verify a particular file. Check contradiction, materiality and confidence against explicit results. A missing result leaves the question open.

A valid post-lock policy does not grant recording permission. Check eligibility and blockers for the exact locked Runtime and revision before recording evidence.
