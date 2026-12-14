# Instagram: recent posts (#286)

The server reads the newest posts from one Instagram account and serves them at
`GET /api/instagram/recent` (gateway key), for the website's Now grid. It holds
the access token, keeps it alive and stores it encrypted. The website only reads.

## How the token stays alive

Instagram's long-lived tokens expire **60 days** after they were issued or last
refreshed. An expired token can't be refreshed: it has to be issued again by hand.

1. On first use, the server checks the token in `INSTAGRAM_ACCESS_TOKEN` belongs to
   `INSTAGRAM_USER_ID` (`GET /me`). Then it stores the token in `IntegrationToken`,
   encrypted with `TOKEN_ENCRYPTION_KEY`. A token for another account is refused.
2. A day later (the earliest Instagram allows), the server refreshes it, then **weekly**.
   Each refresh starts a new 60 days, so the token never gets close to expiring.
3. Refreshes happen on reads (the website's, about hourly) and through
   `POST /api/admin/instagram/refresh`. The **Instagram token refresh** workflow calls that
   every Monday. The route refreshes only when a refresh is due, and answers 503 when the
   refresh fails.
4. If `INSTAGRAM_ACCESS_TOKEN` changes (a token issued again by hand), the server adopts
   the new one on its next use.

## One-time setup

1. **Make the account professional.** The Instagram API only serves professional
   accounts: Business or Creator. To show your own account, switch *that* account:
   Instagram → Settings → **Account type and tools** → **Switch to professional account**.
   For a person, choose **Creator**. It's the same account, with the same posts and
   followers.
   - ⚠️ **A professional account can't be private.** If the account is private, switching
     makes it public.
   - Switching back to personal later is possible, but it stops the API.
2. **Create a Meta app** (developers.facebook.com, under BAD Studio LLC or personal) with
   **Instagram API with Instagram Login**.
   - Request only `instagram_business_basic`: no comments, messages or publishing.
   - It's standard access, so no app review.
3. **Roles → Instagram Testers:** invite the account. Accept the invite in Instagram
   (Settings → **Apps and websites** → **Tester invites**).
4. **Generate a long-lived token** in the app dashboard: Instagram → API setup with
   Instagram login → Generate access tokens.
   - Check it and note the account's `user_id`. Read the token into a variable first,
     so it doesn't land in your shell history:
     ```sh
     read -rs IG_TOKEN
     curl -s "https://graph.instagram.com/v26.0/me?fields=user_id,username,account_type&access_token=$IG_TOKEN"
     ```
5. **Doppler `bad-mcp`, both `dev` and `prd`:**
   - `INSTAGRAM_ACCESS_TOKEN`: the token from step 4.
   - `INSTAGRAM_USER_ID`: its `user_id`. Always change the two together.
   - `TOKEN_ENCRYPTION_KEY`: from `openssl rand -base64 32`. Use one key per config.

   The app secret isn't needed at runtime (refreshing takes only the token), so it goes
   in the password manager, not Doppler.
6. **Deploy.** The migration that creates `IntegrationToken` applies on boot. The boot log
   shouldn't say `capability disabled: instagram`.
7. **Check:** `GET /api/instagram/recent` with the gateway key lists the posts.
8. **Turn on the schedule:** set the repository variable `INSTAGRAM_TOKEN_REFRESH` to
   `true` (Settings → Secrets and variables → Actions → **Variables**). Then run
   **Instagram token refresh** once by hand. A day after setup it should answer
   `refreshed: true`.

## When it fails

Any of these means the token needs attention:

- the **Instagram token refresh** workflow goes red (GitHub emails the failure);
- Sentry shows one of:
  - `instagram: token refresh failed`
  - `instagram: the access token expires soon`
  - `instagram: the access token was rejected`;
- `/api/instagram/recent` answers 503.

Reads keep working with the old token while it's still valid, so you have time. The usual
fix is a new token:

1. Generate one in the app dashboard (setup step 4).
2. Set `INSTAGRAM_ACCESS_TOKEN` in Doppler `prd`. If the account changed, set
   `INSTAGRAM_USER_ID` too.
3. Make sure Render picked it up (restart if needed). The next read adopts the new token.

| Message | Meaning |
|---|---|
| `belongs to another account` | The token and `INSTAGRAM_USER_ID` don't match. Swap them together. |
| `was rejected` (Graph error 190) | Expired, revoked, or the app was removed. Issue a new token. |
| `refresh failed` with a status but no 190 | Instagram was down or rate-limiting. The next read or Monday run tries again. |
| `can't be decrypted` | `TOKEN_ENCRYPTION_KEY` changed. The server adopts the configured token again, which works only if that token is still valid. |

## Rotating `TOKEN_ENCRYPTION_KEY`

The stored token can't be read with a new key, so rotate the key together with a newly
issued token: set both in Doppler at once.

## Backing out

1. Set `INSTAGRAM_TOKEN_REFRESH` to `false`, and remove the three variables from Doppler.
   The route answers 503, and the website hides the tile.
2. Delete the stored row (as the database owner):
   `DELETE FROM "IntegrationToken" WHERE provider = 'instagram';`
3. Cut off the app: Instagram → Settings → **Apps and websites** → remove it, or delete
   the Meta app.
4. Switch the account back to personal if you want it private again.
