# Fabric Library: verification and "added by" (29 Dec 2026)

Owner: every new catalog is a draft until the owner verifies it, and each shows who added it (and whether through Claude).
Managers get To verify / Verified tabs; only the owner can "Verify and show to sales" (needs a rate on every fabric);
shades added to a verified catalog wait too. Migration `20271083000000_fabric_verification.sql` (apply before the code
is live). Catalogs sales already saw stay visible and count as verified. Not covered: replacing the photo of an already
verified shade does not ask for a new verification.
