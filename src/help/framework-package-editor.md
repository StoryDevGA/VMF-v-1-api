# Check a Framework Package before activation

For Super Admins

Open **Framework Packages** in Runtime Control. Choose the version you intend to check. If the source is locked, clone it and work on the draft. Keep the original version available for comparison.

1. On **UI Contract**, check the selected contract against the resolved key, version, status and compatibility. A successor can inherit a compatible earlier contract. Matching version numbers alone cannot establish compatibility.
2. Check each section key and its full runtime path. If a section is missing, duplicated or points elsewhere, select the intended contract or correct its editable draft in the [UI Contract editor](ui-contract-editor.md). Check the spelling and case of the path even when the display labels match.
3. Open **Discovery Policy** and read [Discovery Evidence readiness](discovery-evidence-readiness.md). Resolve the reported issues before continuing. If the saved binding disagrees with your selection, clear and reselect the intended contract on the editable draft, save and reopen it to check the binding. Report persistent conflicts with the package key, version and exact message.
4. Save the draft, then choose **Validate Package** when the draft is eligible. Reopen that version and check its saved checkpoint, resolved contract and dependency lock. A preview alone cannot confirm a stored lock.
5. Check **Activation Readiness** separately. A package can pass every checkpoint and still show **BLOCKED**. If the notice requires a certified Runtime Validation verdict, choose **View Runtime Validation**. Check the verdict belongs to this package version. Activation stays blocked until the latest certified verdict is **ALLOW** and the other requirements are met.

For a clone, compare the resolved references, Runtime Skills, support assets and policy with the source. Investigate unexpected changes before activation. The new version receives its own lock, so the two hashes can differ. Validation leaves activation as a separate governed action.
