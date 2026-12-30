# Seller inventory

## Public marketplace

These endpoints use the base path `/api/listings` and require no token. Only approved or active, unarchived listings from approved, unbanned sellers in active categories are visible.

| Method | Relative path | Result |
| --- | --- | --- |
| GET | / | Browse six items per page by default |
| GET | /featured | Featured items, four per page by default |
| GET | /latest | Newest items, four per page by default |
| GET | /:id | Listing, seller rating and review count, and up to four related items |
| GET | /:id/images/:index | WebP photo using the zero-based paths in images |
| PATCH | /:id/views | Increment the view count once per call and return views |

List responses contain items, total, page, limit and totalPages. Omit unused filters. Use page starting at 1 and limit from 1 to 48. Search matches literal text in title or description. Category accepts an ID or exact name. Location matches part of the location. Use the condition values from the seller form. Prices are inclusive BDT amounts. Sort values are newest, priceAsc, priceDesc and popular (views). Latest always sorts by newest.

Example request for the browse screen

```http
GET /api/listings?search=phone&category=Electronics&location=Dhaka&condition=like-new&minPrice=5000&maxPrice=60000&sort=priceAsc&page=1&limit=6
```

Use the returned image paths against the API origin. Call the views endpoint when a visitor opens a detail page. GET requests do not increment views. The counter measures requests, not unique visitors.

## Admin moderation

Use an admin bearer token with the base path `/api/admin/listings`.

| Method | Relative path | Behavior |
| --- | --- | --- |
| GET | / | Search by title, seller or category using search. Optional status values are pending, approved, active, rejected and sold. Sort with sort=newest (default), oldest, priceAsc, priceDesc or views. |
| GET | /:id | Load review details, seller and category names, and admin photo paths. |
| GET | /:id/images/:index | Fetch an authenticated WebP preview. |
| PATCH | /:id/status | Submit JSON with status (approved or rejected), updatedAt copied from the review details, and optional seller-visible feedback up to 1000 characters. |
| PATCH | /:id/featured | Send a boolean isFeatured. Only approved or active listings can be featured. |
| DELETE | /:id | Send no body. Archive the listing and clear its featured flag. |

Only pending listings can be reviewed. On HTTP 409 reload the details and review the current version before submitting again. Seller edits clear feedback and return the listing to pending.

## Seller endpoints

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
