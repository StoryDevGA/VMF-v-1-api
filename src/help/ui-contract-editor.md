# Check a UI Contract

For Super Admins

Open **UI Contracts** in Runtime Control. Choose the draft for the intended framework and source package version. For a locked contract, choose **Clone**, then **Save Clone** before changing the copy. Reopen the new draft and confirm its identity.

## Match the package sections

1. Confirm **Source Package**. If the source is missing or ambiguous, resolve the package identity before syncing. A matching display name is insufficient.
2. On **Sections**, compare each stable section key and exact runtime path with the package. For a wrong or empty path, choose **Edit**, check the path offered by **Use package path**, then choose **Save Section** if it is correct.
3. Choose **Sync Sections From Package** to bring in missing rows. If sync is unavailable, resolve the displayed mapping error first. Keep hidden and Runtime-managed rows, including Output Requirements and Outcome handoff where configured. A custom row cannot stand in for a package section.

If the editor says a Runtime-managed section must remain hidden, choose **Edit** on the named row, clear **Visible**, then choose **Save Section**. Keep the row and its exact path. Check the other sections before saving the contract.

## Check actions and stages

Give each visible action a distinct **Display Order**. If two actions share an order, change one and check the preview again. Select an available **Governed Action** supported by the workflow or shared action catalogue. A label cannot grant permission. Lifecycle stage labels control presentation only.

In the customer Runtime, **Save** is available only where the user can save section edits. Changing content clears the previous validation. Run validation again before submitting. **Save Draft** is a separate lifecycle action. While a submission is in review, section editing and ordinary Save stay unavailable. Use an authorised withdrawal or reopening action if available. Otherwise leave the submitted version read-only.

Inspect the read-only JSON preview. Choose **Create UI Contract** or **Save Changes**, then reopen the draft and verify the rows, actions and stages. Saving leaves activation separate. Return to the [Framework Package editor](framework-package-editor.md) to verify the binding.
