# Fabric Library: a shade opens in a bigger pop-up (19 Dec 2026)

- **What.** Owner, on a catalog page: "in case someone clicks on that particular Fabric code, it should open in a bigger pop-up and show the details of the fabric."
- **The pop-up.** A click anywhere on a shade opens it: the photo large (a click on the photo opens the full photo in a new tab), then Code, Colour, Catalog, Used for, Fabric type and Rate per metre (marked "own rate" when the shade has one). Managers also see "Hidden from sales" where it applies and an **Edit** button that opens the existing edit form. It is for everyone who can read the catalog; people without the manage right used to get the photo in a new tab.
- **Selecting moved to a tick circle.** A click used to select the shade. The owner chose a round tick box in the top corner of each photo instead (only for people who manage fabrics). The bar with Change their rate, Hide and Remove is unchanged. The hint reads "Tick shades to select them".
- **Not changed.** The data, the rights, the rate rules, the quotation picker, Fabric Stock. No SQL.
- **Tests.** None added: layout only. Not seen in a browser before the pull request; the owner tries it after the merge.
- **Rollback.** Revert the pull request.
- **Dossier.** `modules/17-inventory.md` section 14.
