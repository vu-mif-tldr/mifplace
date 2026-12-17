# Bruno collection

Requests to the VU/place API for [Bruno](https://www.usebruno.com): the administrator routes (cooldown, accounts, locks, restore, health) and the ones the page uses. What each route takes and answers is in [docs/api.md](../docs/api.md).

## Setup

1. In Bruno: **Open Collection** → this `bruno/` folder.
2. Pick an environment (top right): `prod` is https://vu.place, `local` the backend of `npm run dev` on `127.0.0.1:3000`.

## The token

Every `/api` route but `/api/auth/config` needs a Clerk session token in the environment variable `token`, the same one as for `curl` in the admin guide. The collection sends it as `Authorization: Bearer {{token}}`; the requests inherit it, the `Public` folder sends none.

1. Open the site (`https://vu.place`, or `http://127.0.0.1:5173` for `local`) and sign in, as an administrator for the `Admin` folder.
2. In the browser console (F12, Cmd+Option+I on a Mac):

   ```js
   copy(await Clerk.session.getToken());
   ```

3. Paste it into `token` of the environment and send the request.

The token lives 60 seconds: a `401` with `"code":"unauthenticated"` means take a new one. `token` is a secret variable: Bruno keeps its value on your machine, not in the files of the collection.

Do not add an `Origin` header. The server refuses changes from another site's page (`403 forbidden_origin`), and a request without `Origin` is not from a page.

## Careful in `prod`

The requests act on the live site: `Place pixel` places a pixel, `Block user` blocks an account, and every admin action is written to `admin_log`. `Restore area` starts as a dry run (`"dryRun": true`), which writes nothing. The `id` in the path of `Block user`, `Unblock user`, `End sessions` and `Unlock area` is `0`, which matches nothing, until you set it.
