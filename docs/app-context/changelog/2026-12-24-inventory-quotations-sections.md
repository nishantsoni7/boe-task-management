# 24 Dec 2026: one switch per section for Inventory and Quotations, and the own-payslip list

- Inventory: Stock, Fabric Library and Fabric Stock can each be given alone. Quotations: Quotations and Fabric Stock, with "See Reports" as a tick. A section that is off is gone from the menu, its address goes to the first section the person holds, and the database refuses its data.
- Control Center > Staff experience > Own payslips lists who sees their own payslip. It was only reachable by a hidden address.
- One shared page map (`src/lib/permissions/sections.ts`) and guard (`ModuleSectionGuard`) now serve Image Editor, Inventory and Quotations.
- Migration `20271062000000_inventory_quotations_sections.sql` (five actions, a copy of what people hold today, `module_section_open()`, and the two modules' doors and row rules narrowed to it; nobody gains or loses access) must be applied BEFORE the deploy. Rollback is in its header. Dossiers 05, 09, 10, 17, 29.
