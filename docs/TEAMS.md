# Teams

Use the **Teams** tab for a facilitated forecasting session on one trusted browser. It has no accounts, server requirements, syncing, or additional cost. It does not use the Live Room server. The team's data stays separate from the personal journal and practice results.

1. Create a decision with a title, a claim the team can verify, a resolution date, and at least two distinct roster labels. Use labels your group is comfortable seeing in the team view and summary.
2. Let each teammate use the browser privately and select their own roster label. Each member gets one forecast. Before everyone answers, the team view and export report participation only. The form clears after each successful submission.
3. After the last submission, compare the mean, median, and range. The sorted forecasts have no roster labels attached. Private notes are stored locally, not shown in the team view or included in its export.
4. Add or update shared assumptions. When the claim resolves, mark each assumption **Held** or **Broke** before saving the outcome and shared review note. Resolve only after the full roster has forecast.
5. Export the team summary using **Export Team Data (JSON)**. It preserves shared assumptions and reviews, completion status, and available group metrics; it never includes private notes, individual rankings, or named accuracy.

The team Brier score is the squared difference between the mean forecast (from 0 to 1) and a binary result (Yes = 1, No = 0). Ambiguous outcomes are recorded without a score. The review also displays the mean minus the actual result in percentage points; a single result cannot establish calibration or overconfidence.

**Privacy limits:** This is a browser-local activity, not access control. Anyone who can inspect the browser's storage can see submitted numbers and notes, and small teams may be able to infer others' answers after the group unlocks. Roster selection is not identity verification. Use a trusted browser, enter no sensitive information, and do not rely on this workflow for remote or adversarial collection. Clearing site data removes team records. The team summary export is intentionally not a backup of private data.
