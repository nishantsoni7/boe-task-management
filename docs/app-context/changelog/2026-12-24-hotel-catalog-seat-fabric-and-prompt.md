# 24 Dec 2026: Hotel Catalog, seats in the bed's fabric, and the prompt of every picture

- Locking the king bed reads its fabric from the picture into the FABRIC line of the design brief. Every chair, sofa and bench is made in it.
- Seats and twin beds are no longer sent the factory photograph; seats are no longer sent the general look of the collection. Both were changing the colour.
- "Change this" about a fabric no longer also asks to keep the upholstery.
- "Write it again from the photos" keeps the fabric while the bed is locked.
- Opening a picture shows the prompt it was made or edited with. Pictures made before this have none.
- Migration `20271058000000_hotel_catalog_picture_prompt.sql` (one new empty column) goes in before the code. Rollback: revert the pull request, then drop the column. Dossier 21, section 31.
