# Seller inventory

All routes require a Better Auth bearer token for an approved seller. IDs come from the authenticated account and MongoDB. Do not submit sellerId, status, views or isFeatured.

| Method | Path | Purpose |
| --- | --- | --- |
| POST | /api/listings | Create a pending listing |
| GET | /api/listings/mine?search=camera&status=pending | List owned inventory newest first. Omit either filter for all values |
| GET | /api/listings/mine/:id | Load the edit form |
| GET | /api/listings/mine/:id/images/:index | Fetch a private WebP image by zero-based index |
| PATCH | /api/listings/:id | Edit details or replace photos and resubmit for review |
| DELETE | /api/listings/:id | Archive the listing and retain order history |

Submit FormData with title, description, categoryId (active category), condition (new, like-new, used or refurbished), price (positive BDT with at most two decimals), location and repeated images fields. Let the browser set the multipart boundary. Send one to four JPEG, PNG or WebP files up to 5 MiB and 25 megapixels each. The server strips metadata and resizes to fit 1600 pixels per side.

PATCH accepts partial FormData or JSON for text and price changes. Omit images to retain existing photos. New photos replace the whole set. Sold listings and listings with orders other than cancelled or refunded cannot be edited.

The images array contains owner-only API paths. Fetch each with the bearer header and use a blob URL for the preview. Revoke blob URLs when finished. Future public and admin routes must apply their own visibility rules, exclude archived listings with deletedAt: null and omit the photos binary field from JSON.
