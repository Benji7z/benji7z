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

## 5. Deploy and test

After saving the binding and secrets, trigger a new deployment. Open `/files.html`, log in, upload a small test file, download it, and delete it.

Sessions use a signed, HTTP-only, secure cookie and expire after seven days. Files are only accessed through authenticated Pages Functions; the R2 bucket itself stays private. Uploads are limited to 100 MB each.

Do not put the password, password hash, or session secret in the Git repository.
