# Seller applications

Send a Better Auth bearer token on each request. Use Node 22 or newer and a MongoDB deployment with transaction support. Start the server before testing so the pending-application index exists.

| Method | Path | Purpose |
| --- | --- | --- |
| POST | /api/seller-applications | Submit business details |
| GET | /api/seller-applications/me | Read the current account status and latest application |
| GET | /api/admin/seller-applications?status=pending&search=books | Search by business, applicant name or email. Both filters are optional |
| GET | /api/admin/seller-applications/:id | Review one application |
| PATCH | /api/admin/seller-applications/:id | Approve or reject a pending application |

## Submission

Send JSON with businessName (up to 120 characters) and businessDescription (up to 2000 characters).

A direct seller registration can return sellerStatus "pending" with application null. Show the application form in that case. After submission show the pending screen. Rejected applicants can submit a new application. The admin list contains application history, so a resubmission has a new ID.

## Review

Send JSON with status "approved" or "rejected". The optional reviewNote is internal. Use rejectionReason for text the applicant should see after rejection. Each accepts up to 1000 characters. A repeated decision or duplicate pending submission returns HTTP 409.

After review, use the current profile from GET /api/users/me for role-based navigation. Cached session fields may be stale.
