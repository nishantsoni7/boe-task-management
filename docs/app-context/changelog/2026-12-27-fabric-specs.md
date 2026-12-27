# Fabric Library: specifications and care beside the swatch

**Fabric specifications and care (owner, 27 Dec 2026; branch `feat/fabric-specs`; migration `20271074000000`, APPLIED 27 Dec 2026 after a full backup).**
- A catalog has `martindale`, `gsm`, `width`, `weave` and `care` (text, one instruction per line). The Martindale rub count and care are mandatory: the form blocks Save and `fabric_save_catalog` rejects a blank. A save that sends neither key (a page opened before the change) keeps the stored values.
- The shade pop-up in `/inventory/fabrics/[id]` shows the swatch on the left and specifications with care on the right; on a phone they stack.
- The 17 Gaurika catalogs were filled from the supplier's published figures. Their care text is BOE's draft (Gaurika publishes none) and is not yet confirmed by the supplier. The older staff-made catalogs have none and show "Not given"; editing one asks for them.
