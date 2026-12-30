# Wishlist and account management

Send a Better Auth bearer token on each request. The server resolves the account from the token.

| Method | Path | Behavior |
| --- | --- | --- |
| GET | /api/wishlist | Returns items and total for currently visible saved listings, newest listings first |
| POST | /api/wishlist/:listingId | Save a public listing once, returning 204 |
| DELETE | /api/wishlist/:listingId | Remove a saved ID even if the listing is no longer visible, returning 204 |
| GET | /api/admin/users | Buyers with orderCount, newest accounts first |
| GET | /api/admin/users/:id | Buyer or seller profile with orders placed as a buyer, including archived listing titles |
| PATCH | /api/admin/users/:id/ban | Send a boolean isBanned to ban or restore a buyer or seller |
| PATCH | /api/admin/users/:id/promote | Promote an unbanned buyer to approved seller, with no request body |

Buyer features also work for sellers, including pending applicants. Sellers cannot save their own listings. Hiding a listing keeps its saved ID so it can reappear if it becomes available again.

Admin search accepts search (literal name or email text), status (active or banned) and role (user by default, or seller). Omit status to see both account states. Admin accounts are excluded. Promotion also approves any pending seller application in the same transaction. Refetch the account after moderation and use GET /api/users/me for current role-based navigation.
