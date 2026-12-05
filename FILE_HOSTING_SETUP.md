# Private file hosting setup

The file manager is served at `/files.html`. It uses a private Cloudflare R2 bucket and a shared password. The bucket must not have public access enabled.

## 1. Create the R2 bucket

In Cloudflare, open **R2 Object Storage** and create a bucket for these files. Do not enable public access or attach an R2.dev public URL.

## 2. Add the R2 binding

Open your **Pages** project, then **Settings → Bindings → Add → R2 bucket**.

- Variable name: `FILE_STORAGE`
- R2 bucket: select the bucket you just created

Save the binding and redeploy the project.

## 3. Generate the password hash

Run this in a terminal with Node.js installed. It prompts for the shared password without displaying it, then prints the hash to paste into Cloudflare:

```bash
read -r -s -p "File-hosting password: " FILE_PASSWORD
printf '\\n'
printf '%s' "$FILE_PASSWORD" | node -e '
const { randomBytes, pbkdf2Sync } = require("node:crypto");
let password = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", chunk => password += chunk);
process.stdin.on("end", () => {
  const salt = randomBytes(16);
  const hash = pbkdf2Sync(password, salt, 310000, 32, "sha256");
  console.log(`pbkdf2$310000$${salt.toString("base64url")}$${hash.toString("base64url")}`);
});
'
unset FILE_PASSWORD
```

## 4. Add Cloudflare secrets

In the Pages project, open **Settings → Variables and Secrets** and add these as encrypted secrets:

| Name | Value |
|---|---|
| `FILE_HOST_PASSWORD_HASH` | The hash printed in step 3 |
| `FILE_HOST_SESSION_SECRET` | Output of `openssl rand -base64 32` |

Add them to the **Production** environment. Add them to **Preview** too if you want to test the feature on branch preview deployments.

## 5. Upload behavior and limits

- Files up to 64 MiB use a regular single-request upload.
- Larger files are split in the browser into 64 MiB parts. The Pages Function sends each part to R2 using Cloudflare's R2 multipart API.
- The 64 MiB part size stays below Cloudflare's documented 100 MB incoming request-body limit on Free and Pro zones. R2 requires each non-final part to be at least 5 MiB and supports up to 10,000 parts. With this project's 64 MiB part size, the project-level maximum is 625 GiB per file.
- Failed parts are retried during the current upload. Unfinished R2 multipart uploads are automatically aborted by R2 after seven days.

No R2 public access, R2 API credentials, or additional Pages secrets are needed for multipart uploads. The bucket remains private and all upload actions require the existing authenticated session.

Official references:

- [Cloudflare Workers limits](https://developers.cloudflare.com/workers/platform/limits/)
- [R2 multipart uploads from Workers](https://developers.cloudflare.com/r2/api/workers/workers-multipart-usage/)
- [R2 upload limits and part sizes](https://developers.cloudflare.com/r2/objects/upload-objects/)

## 6. Deploy and test

After saving the binding and secrets, trigger a new deployment. Open `/files.html`, log in, upload a small test file, download it, and delete it. Then test a file larger than 64 MiB (for example, the 660 MB video) and verify that the downloaded file opens correctly.

Sessions use a signed, HTTP-only, secure cookie and expire after seven days. Files are only accessed through authenticated Pages Functions; the R2 bucket itself stays private.

Do not put the password, password hash, or session secret in the Git repository.
