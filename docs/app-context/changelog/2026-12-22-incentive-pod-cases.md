# 2026-12-22 — Incentives: the pod picture shows the exact cases

Owner feedback, 22 Dec 2026: the picture of how the pods work was not right. It now follows how the pods really work. Branch `feat/incentive-pod-cases`. No SQL.

- `StructureBody.tsx` (`PodMap`): Pod 1 = S1 + J1, Pod 2 = S2 + J2, with both juniors in every client group, and three case rows: J1 away (J1 tells J2, J2 updates the client, urgent: J2 asks S1); S1 away (J1 tells the client when S1 is back); client wants someone senior (S1 steps in for J1, then S2 steps in as a partner). Labels only, no figures. The same works the other way round for Pod 2.
- `ownerPage.module.css`: styles for the node, case rows and chips.

The wording under the picture (the three cases, example messages to the client, balanced orders) is page content, kept outside this repository.

Checks: incentive tests, type check, lint and the private figure scan are clean.
