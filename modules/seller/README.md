# Seller applications

Send a Better Auth bearer token on each request. Use Node 22 or newer and a MongoDB deployment with transaction support. Start the server before testing so the pending-application index exists.

| Method | Path | Purpose |
| --- | --- | --- |
| POST | /api/seller-applications | Submit business details and a private verification file |
| GET | /api/seller-applications/me | Read the current account status and latest application |
| GET | /api/admin/seller-applications?status=pending&search=books | Search by business, applicant name or email. Both filters are optional |
| GET | /api/admin/seller-applications/:id | Review one application |
| GET | /api/admin/seller-applications/:id/document | Download the verification file with an authenticated request |
| PATCH | /api/admin/seller-applications/:id | Approve or reject a pending application |

## Submission

Send FormData with businessName (up to 120 characters), businessDescription (up to 2000 characters) and nidOrDocument (one JPEG, PNG or PDF up to 5 MiB). Let the browser set the multipart boundary. The server checks the MIME type and file signature. Store no document copies in public assets.

A direct seller registration can return sellerStatus "pending" with application null. Show the application form in that case. After submission show the pending screen. Rejected applicants can submit a new application. The admin list contains application history, so a resubmission has a new ID.

## Review

Send JSON with status "approved" or "rejected". The optional reviewNote is internal. Use rejectionReason for text the applicant should see after rejection. Each accepts up to 1000 characters. A repeated decision or duplicate pending submission returns HTTP 409.

After review, use the current profile from GET /api/users/me for role-based navigation. Cached session fields may be stale.
